import { auditRecord, authorize } from './access.js';
import { permissionDenied } from './jiraClient.js';
import {
  decideAction,
  finishAction,
  linkTicket,
  openProblem,
  proposeHypothesis,
  proposeSolution,
  recordDiagnostic,
  recordEvidence,
  recordValidation,
  stageAction,
  submitKnowledgeReview,
  submitReview,
  toResolution,
} from './investigationState.js';
import { customerFromFacts, managementFromFacts } from './customerReport.js';
import { customerServicePack, indexCatalog } from './domainPack.js';
import { createRetrievalIndex, documentsFromProblem } from './retrievalIndex.js';
import { buildLiveTicket, confluenceCql, loadLiveWorkspace, loadQueueFacts, similarJql } from './queue.js';

export const SERVICE_KEY = 'csi';

const CONTAINER_UNAVAILABLE = new Set([
  'INVALID_CONTAINER_SERVICE_ERR',
  'API_NOT_READY_ERR',
]);

function containerUnavailable(error) {
  if (CONTAINER_UNAVAILABLE.has(error?.name)) {
    return true;
  }
  return String(error?.message ?? '').includes('__forge_fetch__');
}

export function createReadHandlers({
  invokeService,
  sampleData,
  now = () => new Date().toISOString(),
  jira,
  problemStore,
  objectStore,
  actionWriter,
} = {}) {
  return {
    getServiceWorkspace: (request) =>
      readWorkspace(request?.context, { invokeService, sampleData, now, jira }),
    getTicketIntelligence: (request) =>
      readTicket(request?.context, request?.payload, { invokeService, sampleData, now, jira }),
    getProblemResolution: (request) =>
      readProblem(request?.context, request?.payload, { invokeService, sampleData, problemStore }),
    openProblem: (request) => changeProblem(request, 'open', { problemStore }),
    linkProblemTicket: (request) => changeProblem(request, 'link', { problemStore }),
    recordProblemDiagnostic: (request) => changeProblem(request, 'diagnostic', { problemStore }),
    recordProblemReview: (request) => changeProblem(request, 'review', { problemStore }),
    recordProblemEvidence: (request) => changeProblem(request, 'evidence', { problemStore }),
    proposeProblemHypothesis: (request) => changeProblem(request, 'hypothesis', { problemStore }),
    proposeProblemSolution: (request) => changeProblem(request, 'solution', { problemStore }),
    recordProblemValidation: (request) => changeProblem(request, 'validation', { problemStore }),
    requestProblemAction: (request) =>
      changeAction(request, problemStore, (state, payload) => stageAction(state, payload), actionWriter),
    decideProblemAction: (request) =>
      changeAction(request, problemStore, (state, payload) => decideAction(state, payload), actionWriter),
    submitProblemKnowledge: (request) =>
      changeProblem(request, 'knowledge', { problemStore }),
    getCustomer360: (request) =>
      readCustomer(request?.context, request?.payload, { invokeService, sampleData, jira, problemStore }),
    getManagementReport: (request) =>
      readReport(request?.context, { invokeService, sampleData, jira, problemStore }),
    getDomainPack: () => ({
      id: customerServicePack.id,
      evidenceSources: customerServicePack.evidenceSources,
      indexes: indexCatalog(),
    }),
    searchProblemEvidence: (request) => searchEvidence(request, { problemStore, objectStore }),
    getKnowledgeIntelligence: () =>
      read('/v1/knowledge', invokeService, () => sampleData.getKnowledgeIntelligence()),
  };
}

function stamped(body, source, audit) {
  return { ...body, source, audit };
}

async function sampleWorkspace(invokeService, sampleData) {
  return read('/v1/workspace', invokeService, () => sampleData.getServiceWorkspace());
}

async function sampleTicket(ticketKey, invokeService, sampleData) {
  return read(
    `/v1/tickets/${encodeURIComponent(ticketKey || 'JSM-1024')}`,
    invokeService,
    () => sampleData.getTicketIntelligence(ticketKey),
  );
}

async function readWorkspace(context, { invokeService, sampleData, now, jira }) {
  const at = now();
  const decision = authorize(context, 'jsm.queue');
  if (!decision.allowed) {
    const body = await sampleWorkspace(invokeService, sampleData);
    return stamped(body, { kind: 'sample', reason: decision.reason }, [
      auditRecord({ action: 'read_workspace', decision, at }),
    ]);
  }
  if (typeof jira?.count !== 'function' || typeof jira?.search !== 'function') {
    throw new Error('jira reader is not configured');
  }
  try {
    const body = await loadLiveWorkspace(jira);
    return stamped(body, { kind: 'jsm' }, [
      auditRecord({ action: 'read_workspace', decision: { allowed: true }, at }),
    ]);
  } catch (error) {
    if (!permissionDenied(error)) {
      throw error;
    }
    const body = await sampleWorkspace(invokeService, sampleData);
    return stamped(body, { kind: 'sample', reason: 'permission_denied' }, [
      auditRecord({
        action: 'read_workspace',
        decision: { allowed: false, reason: 'permission_denied' },
        at,
      }),
    ]);
  }
}

async function readTicket(context, payload, { invokeService, sampleData, now, jira }) {
  const ticketKey = payload?.ticketKey || 'JSM-1024';
  const at = now();
  const issueDecision = authorize(context, 'jsm.queue');
  const similarDecision = authorize(context, 'jsm.similarTickets');
  const confluenceDecision = authorize(context, 'confluence.search');
  if (!issueDecision.allowed) {
    const body = await sampleTicket(ticketKey, invokeService, sampleData);
    return stamped(body, { kind: 'sample', reason: issueDecision.reason }, [
      auditRecord({ action: 'read_ticket', decision: issueDecision, at }),
    ]);
  }
  if (typeof jira?.issue !== 'function') {
    throw new Error('jira reader is not configured');
  }

  let issue;
  try {
    issue = await jira.issue(ticketKey);
  } catch (error) {
    if (!permissionDenied(error)) {
      throw error;
    }
    return {
      found: false,
      ticketKey,
      reason: 'permission_denied',
      source: { kind: 'jsm', reason: 'permission_denied' },
      audit: [
        auditRecord({
          action: 'read_ticket',
          decision: { allowed: false, reason: 'permission_denied' },
          at,
        }),
      ],
    };
  }
  if (!issue) {
    return {
      found: false,
      ticketKey,
      source: { kind: 'jsm' },
      audit: [auditRecord({ action: 'read_ticket', decision: { allowed: true }, at })],
    };
  }

  const similar = await collectedSearch({
    allowed: similarDecision.allowed,
    reason: similarDecision.reason,
    query: similarJql(issue.key, issue.summary),
    read: (query) => jira.search(query, 5),
    action: 'read_similar_tickets',
    at,
  });
  const pages = await collectedSearch({
    allowed: confluenceDecision.allowed,
    reason: confluenceDecision.reason,
    query: confluenceCql(issue.summary),
    read: (query) => jira.confluence(query, 5),
    action: 'read_confluence',
    at,
  });
  return stamped(buildLiveTicket({ issue, similar: similar.items, pages: pages.items }), { kind: 'jsm' }, [
    auditRecord({ action: 'read_ticket', decision: { allowed: true }, at }),
    similar.audit,
    pages.audit,
  ]);
}

async function collectedSearch({ allowed, reason, query, read, action, at }) {
  if (!allowed) {
    return {
      items: [],
      audit: auditRecord({ action, decision: { allowed: false, reason }, at }),
    };
  }
  if (!query) {
    return {
      items: [],
      audit: auditRecord({ action, decision: { allowed: true, reason: 'no_search_terms' }, at }),
    };
  }
  try {
    return {
      items: await read(query),
      audit: auditRecord({ action, decision: { allowed: true }, at }),
    };
  } catch (error) {
    if (permissionDenied(error) || error?.status === 400) {
      return {
        items: [],
        audit: auditRecord({
          action,
          decision: {
            allowed: false,
            reason: permissionDenied(error) ? 'permission_denied' : 'query_rejected',
          },
          at,
        }),
      };
    }
    throw error;
  }
}

function mergeHits(groups) {
  const hits = [];
  const seen = new Set();
  for (const group of groups) {
    for (const hit of group) {
      if (seen.has(hit.id)) {
        continue;
      }
      seen.add(hit.id);
      hits.push(hit);
    }
  }
  return hits;
}

async function searchEvidence(request, { problemStore, objectStore }) {
  const problemId = request?.payload?.problemId;
  const decision = authorize(request?.context, 'jsm.queue');
  const indexes = indexCatalog();
  if (!decision.allowed) {
    return { found: false, problemId, source: { kind: 'sample', reason: decision.reason }, hits: [], indexes };
  }
  if (!problemStore) {
    throw new Error('problem store is not configured');
  }
  if (!problemId) {
    throw new Error('problem id is required');
  }
  const state = await problemStore.read(problemId);
  if (!state) {
    return { found: false, problemId, source: { kind: 'keyword' }, hits: [], indexes };
  }
  if (!objectStore) {
    throw new Error('object store is not configured');
  }
  const documents = documentsFromProblem(state);
  const options = { objectStore, problemId };
  const vector = createRetrievalIndex('vector', documents, customerServicePack, options);
  const graph = createRetrievalIndex('graph', documents, customerServicePack, options);
  await vector.save();
  await graph.save();
  const keyword = createRetrievalIndex('keyword', documents);
  return {
    found: true,
    problemId,
    source: { kind: 'object-store' },
    hits: mergeHits([
      keyword.search(request.payload.query),
      await vector.search(request.payload.query),
      await graph.search(request.payload.query),
    ]),
    indexes,
  };
}

async function readCustomer(context, payload, { invokeService, sampleData, jira, problemStore }) {
  const customerId = payload?.customerId || 'acme';
  const decision = authorize(context, 'jsm.queue');
  if (!decision.allowed) {
    const body = await read(
      `/v1/customers/${encodeURIComponent(customerId)}`,
      invokeService,
      () => sampleData.getCustomer360(customerId),
    );
    return { ...body, source: { kind: 'sample', reason: decision.reason } };
  }
  const facts = await requireQueue(jira);
  const problems = await requireProblems(problemStore);
  return customerFromFacts({ customerId, ...facts, problems });
}

async function readReport(context, { invokeService, sampleData, jira, problemStore }) {
  const decision = authorize(context, 'jsm.queue');
  if (!decision.allowed) {
    const body = await read('/v1/customers/acme', invokeService, () => sampleData.getCustomer360('acme'));
    const customer = body.customer;
    return {
      source: { kind: 'sample', reason: decision.reason },
      metrics: customer?.metrics || [],
      findings: customer?.risk ? [{ label: customer.risk.label, basis: customer.risk.text, tone: 'warning' }] : [],
      problemStatuses: [],
      knowledgeStatuses: [],
    };
  }
  const facts = await requireQueue(jira);
  const problems = await requireProblems(problemStore);
  return managementFromFacts({ ...facts, problems });
}

async function requireQueue(jira) {
  if (typeof jira?.count !== 'function' || typeof jira?.search !== 'function') {
    throw new Error('jira reader is not configured');
  }
  return loadQueueFacts(jira);
}

async function requireProblems(problemStore) {
  if (typeof problemStore?.list !== 'function') {
    throw new Error('problem store is not configured');
  }
  return problemStore.list();
}

async function readProblem(context, payload, { invokeService, sampleData, problemStore }) {
  const problemId = payload?.problemId || 'PRB-00128';
  const decision = authorize(context, 'jsm.queue');
  if (!decision.allowed) {
    const body = await read(
      `/v1/problems/${encodeURIComponent(problemId)}`,
      invokeService,
      () => sampleData.getProblemResolution(problemId),
    );
    return { ...body, source: { kind: 'sample', reason: decision.reason } };
  }
  if (!problemStore) {
    throw new Error('problem store is not configured');
  }
  const state = await problemStore.read(problemId);
  if (!state) {
    return { found: false, problemId, source: { kind: 'sql' } };
  }
  return toResolution(state);
}

async function changeProblem(request, kind, { problemStore }) {
  const decision = authorize(request?.context, 'jsm.queue');
  if (!decision.allowed) {
    return { found: false, reason: decision.reason, source: { kind: 'sample', reason: decision.reason } };
  }
  if (!problemStore) {
    throw new Error('problem store is not configured');
  }
  const problemId = request?.payload?.problemId;
  if (!problemId) {
    throw new Error('problem id is required');
  }
  const existing = await problemStore.read(problemId);
  if (kind === 'open') {
    const next = openProblem(existing, {
      problemId,
      summary: request.payload.summary || existing?.summary || '',
      ticketKey: request.payload.ticketKey,
    });
    return toResolution(await problemStore.save(next));
  }
  if (!existing) {
    return { found: false, problemId, source: { kind: 'sql' } };
  }
  const payload = request.payload;
  const next = transition(kind, existing, payload);
  return toResolution(await problemStore.save(next));
}

function transition(kind, existing, payload) {
  if (kind === 'link') {
    return linkTicket(existing, requiredTicket(payload.ticketKey));
  }
  if (kind === 'diagnostic') {
    return recordDiagnostic(existing);
  }
  if (kind === 'evidence') {
    return recordEvidence(existing, payload);
  }
  if (kind === 'hypothesis') {
    return proposeHypothesis(existing, payload);
  }
  if (kind === 'solution') {
    return proposeSolution(existing, payload);
  }
  if (kind === 'validation') {
    return recordValidation(existing, payload);
  }
  if (kind === 'knowledge') {
    return submitKnowledgeReview(existing, payload);
  }
  return submitReview(existing);
}

async function changeAction(request, problemStore, stage, actionWriter) {
  const decision = authorize(request?.context, 'jsm.queue');
  if (!decision.allowed) {
    return { found: false, reason: decision.reason, source: { kind: 'sample', reason: decision.reason } };
  }
  if (!problemStore) {
    throw new Error('problem store is not configured');
  }
  const problemId = request?.payload?.problemId;
  if (!problemId) {
    throw new Error('problem id is required');
  }
  const existing = await problemStore.read(problemId);
  if (!existing) {
    return { found: false, problemId, source: { kind: 'sql' } };
  }
  const staged = stage(existing, request.payload);
  const next = staged.execute ? await performAction(staged, actionWriter) : staged.state;
  return toResolution(await problemStore.save(next));
}

async function performAction(staged, writer) {
  const action = staged.action;
  if (action.actionType === 'customer_reply') {
    return finishAction(staged.state, { actionId: action.id, ok: true, resultRef: 'held' });
  }
  if (action.actionType === 'publish_knowledge') {
    return finishAction(staged.state, { actionId: action.id, ok: true, resultRef: action.target });
  }
  if (!writer) {
    throw new Error('action writer is not configured');
  }
  try {
    const result = await dispatchAction(action, writer);
    return finishAction(staged.state, { actionId: action.id, ok: true, resultRef: result?.id || action.target });
  } catch (error) {
    return finishAction(staged.state, {
      actionId: action.id,
      ok: false,
      resultRef: permissionDenied(error) ? 'permission_denied' : 'execution_failed',
    });
  }
}

function dispatchAction(action, writer) {
  if (action.actionType === 'link_bug') {
    const [outwardKey, inwardKey] = action.target.split('|');
    return writer.linkBug({ outwardKey, inwardKey });
  }
  if (action.actionType === 'jsm_note') {
    return writer.addNote({ issueKey: action.target, body: action.summary });
  }
  if (action.actionType === 'change_status') {
    const [issueKey, status] = action.target.split('|');
    return writer.changeStatus({ issueKey, status });
  }
  if (action.actionType === 'confluence_draft') {
    return writer.createDraft({ spaceKey: action.target, title: action.summary });
  }
  throw new Error('action is not allowed');
}

function requiredTicket(ticketKey) {
  if (!ticketKey) {
    throw new Error('ticket key is required');
  }
  return ticketKey;
}

async function read(path, invokeService, fallback) {
  let response;
  try {
    response = await invokeService(SERVICE_KEY, { method: 'GET', path });
  } catch (error) {
    if (containerUnavailable(error)) {
      return fallback();
    }
    throw error;
  }

  if (!response?.ok) {
    throw new Error(`csi service ${path} returned ${response?.status ?? 'unknown status'}`);
  }
  return response.json();
}
