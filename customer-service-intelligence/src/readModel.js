import { auditRecord, authorize } from './access.js';
import { permissionDenied } from './jiraClient.js';
import {
  confirmHypothesis,
  decideAction,
  finishAction,
  linkTicket,
  openProblem,
  proposeHypothesis,
  proposeSolution,
  recordDiagnostic,
  decideGapHit,
  recordEvidence,
  recordValidation,
  decideAgentHit,
  stageGapHits,
  startAgentRun,
  stageAction,
  submitKnowledgeReview,
  submitReview,
  toResolution,
} from './investigationState.js';
import { customerFromFacts, managementFromFacts, organizationsFromIssues, reportersFromIssues } from './customerReport.js';
import { customerServicePack, indexCatalog } from './domainPack.js';
import { INCIDENT_INDEX_ID, prepareIncidentIndex, projectIncidentView } from './incidentView.js';
import { createRetrievalIndex, documentsFromProblem, indexObjectKey, saveProblemIndexes } from './retrievalIndex.js';
import { bugJql, buildLiveTicket, confluenceCql, loadLiveWorkspace, loadQueueFacts, similarJql } from './queue.js';
import { hideCodeChanges } from './ticketView.js';
import {
  compileCorpus,
  documentsFromProblems,
  emptyKnowledge,
  expandLinks,
  hybridSearch,
  projectKnowledge,
  readWikiPage,
} from './wikiCorpus.js';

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
  model,
  embedder,
} = {}) {
  return {
    getServiceWorkspace: (request) =>
      readWorkspace(request?.context, { invokeService, sampleData, now, jira }),
    getTicketIntelligence: (request) =>
      readTicket(request?.context, request?.payload, { invokeService, sampleData, now, jira }),
    getProblemResolution: (request) =>
      readProblem(request?.context, request?.payload, { invokeService, sampleData, problemStore }),
    openProblem: (request) => changeProblem(request, 'open', { problemStore, objectStore }),
    linkProblemTicket: (request) => changeProblem(request, 'link', { problemStore, objectStore }),
    recordProblemDiagnostic: (request) => changeProblem(request, 'diagnostic', { problemStore, objectStore }),
    recordProblemReview: (request) => changeProblem(request, 'review', { problemStore, objectStore }),
    recordProblemEvidence: (request) => changeProblem(request, 'evidence', { problemStore, objectStore, now }),
    searchProblemGap: (request) =>
      searchProblemGap(request, { problemStore, objectStore, jira, model, embedder }),
    decideProblemGap: (request) => changeProblem(request, 'gap-decision', { problemStore, objectStore }),
    runAgent: (request) => runAgent(request, { problemStore, objectStore, jira, model, embedder }),
    decideAgentHit: (request) => changeProblem(request, 'agent-decision', { problemStore, objectStore }),
    confirmProblemHypothesis: (request) => changeProblem(request, 'confirm', { problemStore, objectStore }),
    proposeProblemHypothesis: (request) => changeProblem(request, 'hypothesis', { problemStore, objectStore }),
    proposeProblemSolution: (request) => changeProblem(request, 'solution', { problemStore, objectStore }),
    recordProblemValidation: (request) => changeProblem(request, 'validation', { problemStore, objectStore }),
    requestProblemAction: (request) =>
      changeAction(
        request,
        problemStore,
        objectStore,
        (state, payload) => stageAction(state, payload),
        actionWriter,
        jira,
      ),
    decideProblemAction: (request) =>
      changeAction(
        request,
        problemStore,
        objectStore,
        (state, payload) => decideAction(state, payload),
        actionWriter,
        jira,
      ),
    submitProblemKnowledge: (request) =>
      changeProblem(request, 'knowledge', { problemStore, objectStore }),
    getIncidentIntelligence: (request) =>
      readIncidents(request?.context, { sampleData, jira, problemStore, objectStore }),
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
    getKnowledgeIntelligence: (request) =>
      readKnowledge(request?.context, { jira, problemStore, objectStore, model, embedder }),
    searchWiki: (request) => searchCompiledWiki(request, { jira, problemStore, objectStore, model, embedder }),
  };
}

const WIKI_CORPUS_KEY = 'csi-wiki-corpus';

async function runAgent(request, dependencies) {
  const decision = authorize(request?.context, 'jsm.queue');
  if (!decision.allowed) {
    return { found: false, reason: decision.reason, source: { kind: 'sample', reason: decision.reason } };
  }
  const { problemStore, objectStore } = dependencies;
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
  if ((existing.agentRuns || []).some((run) => run.status === 'awaiting_approval')) {
    return toResolution(existing);
  }
  const hitsByGap = {};
  for (const gap of (existing.gaps || []).filter((item) => item.status === 'Open' && item.kind !== 'human_confirmation')) {
    hitsByGap[gap.id] = await collectGapHits(existing, gap.id, request.context, dependencies);
  }
  return finishProblemWrite(problemStore, objectStore, startAgentRun(existing, { hitsByGap }));
}

async function searchProblemGap(request, dependencies) {
  const decision = authorize(request?.context, 'jsm.queue');
  if (!decision.allowed) {
    return { found: false, reason: decision.reason, source: { kind: 'sample', reason: decision.reason } };
  }
  const { problemStore, objectStore } = dependencies;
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
  const hits = await collectGapHits(existing, request.payload?.gapId, request.context, dependencies);
  return finishProblemWrite(problemStore, objectStore, stageGapHits(existing, { gapId: request.payload.gapId, hits }));
}

async function collectGapHits(state, gapId, context, dependencies) {
  const gap = (state.gaps || []).find((item) => item.id === gapId);
  if (!gap || gap.status !== 'Open' || gap.kind === 'human_confirmation') {
    throw new Error('open gap was not found');
  }
  const queryText =
    gap.kind === 'seek_contradiction'
      ? state.hypotheses.find((item) => item.id === gap.hypothesisId)?.title || state.summary || state.id
      : state.summary || state.id;
  if (gap.kind === 'check_known_bug') {
    return jiraHits(dependencies.jira, bugJql(queryText), 'bug');
  }
  if (gap.kind === 'link_ticket') {
    const key = state.tickets?.[0];
    return jiraHits(dependencies.jira, key ? similarJql(key, queryText) : null, 'ticket');
  }
  const compiled = await compileInstalledWiki(context, dependencies);
  if (!compiled.corpus) {
    return [];
  }
  return hybridSearch(compiled.corpus, queryText, { embedder: dependencies.embedder })
    .map((hit) => ({
      evidenceType: 'knowledge',
      sourceObjectId: (hit.sourceRefs || []).find((ref) => ref !== state.id) || '',
      summary: hit.title,
    }))
    .filter((hit) => hit.sourceObjectId);
}

async function jiraHits(jira, jql, evidenceType) {
  if (!jql || typeof jira?.search !== 'function') {
    return [];
  }
  const found = await jira.search(jql, 5);
  return (found || [])
    .filter((issue) => issue?.key)
    .map((issue) => ({
      evidenceType,
      sourceObjectId: issue.key,
      summary: issue.summary || issue.key,
    }));
}

async function readKnowledge(context, dependencies) {
  const compiled = await compileInstalledWiki(context, { ...dependencies, model: dependencies.model });
  return compiled.view;
}

async function searchCompiledWiki(request, dependencies) {
  const compiled = await compileInstalledWiki(request?.context, { ...dependencies, model: dependencies.model });
  if (!compiled.corpus) {
    return {
      compiled: false,
      hits: [],
      source: compiled.view.source,
      engine: compiled.view.engine,
    };
  }
  const pageId = request?.payload?.pageId;
  return {
    compiled: true,
    hits: hybridSearch(compiled.corpus, request?.payload?.query || '', { embedder: dependencies.embedder }),
    page: pageId ? readWikiPage(compiled.corpus, pageId) : null,
    expanded: pageId ? expandLinks(compiled.corpus, pageId, 1) : [],
    engine: compiled.view.engine,
  };
}

async function compileInstalledWiki(context, { jira, problemStore, objectStore, model, embedder }) {
  const decision = authorize(context, 'jsm.queue');
  if (!decision.allowed) {
    return { corpus: null, view: emptyKnowledge(decision.reason) };
  }
  const documents = await gatherWikiDocuments(context, { jira, problemStore });
  if (documents.length === 0) {
    return { corpus: null, view: emptyKnowledge('no_corpus') };
  }
  const corpus = compileCorpus(documents, { model, embedder });
  if (typeof objectStore?.put === 'function') {
    await objectStore.put(WIKI_CORPUS_KEY, JSON.stringify(corpus));
  }
  return { corpus, view: projectKnowledge(corpus) };
}

async function gatherWikiDocuments(context, { jira, problemStore }) {
  const problems = [];
  if (typeof problemStore?.list === 'function') {
    const listed = await problemStore.list();
    for (const item of listed) {
      const state = typeof problemStore.read === 'function' ? await problemStore.read(item.id) : item;
      if (state) {
        problems.push(state);
      }
    }
  }
  const documents = documentsFromProblems(problems);
  const confluenceDecision = authorize(context, 'confluence.search');
  if (!confluenceDecision.allowed || typeof jira?.confluence !== 'function') {
    return documents;
  }
  try {
    const pages = await jira.confluence('type = page', 25);
    (pages || []).forEach((page, index) => {
      if (!page?.title) {
        return;
      }
      documents.push({
        id: page.id ? `confluence-${page.id}` : `confluence-${index + 1}`,
        source: 'confluence',
        title: page.title,
        text: page.title,
        locator: page.url || page.id || page.title,
      });
    });
  } catch {
    return documents;
  }
  return documents;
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
    return stamped(hideCodeChanges(body), { kind: 'sample', reason: issueDecision.reason }, [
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
  return stamped(hideCodeChanges(buildLiveTicket({ issue, similar: similar.items, pages: pages.items })), { kind: 'jsm' }, [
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

const EMPTY_GROUPS = { keyword: [], vector: [], graph: [] };

function disconnectedIndexes() {
  return [
    { kind: 'keyword', storage: 'adapter', connected: true },
    { kind: 'vector', storage: 'object-store', connected: false, documents: 0 },
    { kind: 'graph', storage: 'object-store', connected: false, edges: 0 },
  ];
}

function tagHits(via, hits) {
  return hits.map((hit) => ({ ...hit, via }));
}

async function readStoredIndex(objectStore, kind, problemId) {
  const raw = await objectStore.get(indexObjectKey(kind, problemId));
  if (raw == null) {
    const error = new Error('index object is not stored');
    error.code = 'index_not_stored';
    throw error;
  }
  return JSON.parse(raw);
}

async function searchEvidence(request, { problemStore, objectStore }) {
  const problemId = request?.payload?.problemId;
  const decision = authorize(request?.context, 'jsm.queue');
  if (!decision.allowed) {
    return {
      found: false,
      problemId,
      source: { kind: 'sample', reason: decision.reason },
      hits: [],
      byIndex: EMPTY_GROUPS,
      indexes: disconnectedIndexes(),
    };
  }
  if (!problemStore) {
    throw new Error('problem store is not configured');
  }
  if (!problemId) {
    throw new Error('problem id is required');
  }
  const state = await problemStore.read(problemId);
  if (!state) {
    return {
      found: false,
      problemId,
      source: { kind: 'keyword' },
      hits: [],
      byIndex: EMPTY_GROUPS,
      indexes: disconnectedIndexes(),
    };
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
  const vectorPayload = await readStoredIndex(objectStore, 'vector', problemId);
  const graphPayload = await readStoredIndex(objectStore, 'graph', problemId);
  const keyword = createRetrievalIndex('keyword', documents);
  const byIndex = {
    keyword: tagHits('keyword', keyword.search(request.payload.query)),
    vector: tagHits('vector', await vector.search(request.payload.query)),
    graph: tagHits('graph', await graph.search(request.payload.query)),
  };
  return {
    found: true,
    problemId,
    source: { kind: 'object-store' },
    hits: mergeHits([byIndex.keyword, byIndex.vector, byIndex.graph]),
    byIndex,
    indexes: [
      { kind: 'keyword', storage: 'adapter', connected: true },
      {
        kind: 'vector',
        storage: 'object-store',
        connected: true,
        documents: vectorPayload.entries?.length || 0,
      },
      {
        kind: 'graph',
        storage: 'object-store',
        connected: true,
        edges: graphPayload.edges?.length || 0,
      },
    ],
  };
}

async function readIncidents(context, { sampleData, jira, problemStore, objectStore }) {
  const decision = authorize(context, 'jsm.queue');
  if (!decision.allowed) {
    return sampleIncident(sampleData, decision.reason);
  }
  if (!problemStore) {
    throw new Error('problem store is not configured');
  }
  if (typeof jira?.search !== 'function' || typeof jira?.count !== 'function') {
    throw new Error('jira reader is not configured');
  }
  let facts;
  try {
    facts = await loadQueueFacts(jira);
  } catch (error) {
    if (!permissionDenied(error)) {
      throw error;
    }
    return sampleIncident(sampleData, 'permission_denied');
  }
  const problems = await problemStore.list();
  const prepared = prepareIncidentIndex(problems, facts.issues || []);
  let { vectorPayload, graphPayload } = prepared;
  let connected = false;
  if (objectStore) {
    const options = { objectStore, problemId: INCIDENT_INDEX_ID };
    await createRetrievalIndex('vector', prepared.documents, customerServicePack, options).save();
    await createRetrievalIndex('graph', prepared.documents, customerServicePack, options).save();
    vectorPayload = await readStoredIndex(objectStore, 'vector', INCIDENT_INDEX_ID);
    graphPayload = await readStoredIndex(objectStore, 'graph', INCIDENT_INDEX_ID);
    connected = true;
  }
  return {
    source: { kind: 'jsm' },
    ...projectIncidentView({ vectorPayload, graphPayload, problems }),
    indexes: [
      {
        kind: 'vector',
        storage: 'object-store',
        connected,
        documents: vectorPayload.entries?.length || 0,
      },
      {
        kind: 'graph',
        storage: 'object-store',
        connected,
        edges: graphPayload.edges?.length || 0,
      },
    ],
  };
}

function sampleIncident(sampleData, reason) {
  return {
    ...sampleData.getIncidentIntelligence(),
    source: { kind: 'sample', reason },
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
  const organizations = organizationsFromIssues(facts.issues);
  if (organizations.length > 0) {
    return customerGroup(organizations, customerId, problems, 'customer.segmentOrganization');
  }
  const reporters = reportersFromIssues(facts.issues);
  if (reporters.length > 0) {
    return customerGroup(reporters, customerId, problems, 'customer.segmentReporter');
  }
  return {
    found: false,
    reason: 'no_organization',
    customerId,
    customers: [],
    source: { kind: 'jsm' },
  };
}

function customerGroup(groups, customerId, problems, segment) {
  const match = groups.find((item) => item.id === customerId);
  if (!match) {
    return {
      found: false,
      customerId,
      customers: groups.map((item) => ({ id: item.id, name: item.name, open: item.issues.length })),
      source: { kind: 'jsm' },
    };
  }
  const keys = new Set(match.issues.map((item) => item.key));
  const high = match.issues.filter((item) => item.priority === 'High' || item.priority === 'Highest').length;
  return customerFromFacts({
    customerId: match.id,
    name: match.name,
    segment,
    open: match.issues.length,
    high,
    unassigned: null,
    sla: null,
    issues: match.issues,
    problems: problems.filter((item) => (item.tickets || []).some((key) => keys.has(key))),
  });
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

async function changeProblem(request, kind, { problemStore, objectStore, now = () => new Date().toISOString() }) {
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
    return finishProblemWrite(problemStore, objectStore, next);
  }
  if (!existing) {
    return { found: false, problemId, source: { kind: 'sql' } };
  }
  const payload = request.payload;
  const next = transition(kind, existing, payload, now);
  return finishProblemWrite(problemStore, objectStore, next);
}

async function finishProblemWrite(problemStore, objectStore, next) {
  const saved = await problemStore.save(next);
  await saveProblemIndexes(objectStore, saved);
  return toResolution(saved);
}

function transition(kind, existing, payload, now) {
  if (kind === 'link') {
    return linkTicket(existing, requiredTicket(payload.ticketKey));
  }
  if (kind === 'diagnostic') {
    return recordDiagnostic(existing);
  }
  if (kind === 'agent-decision') {
    return decideAgentHit(existing, {
      runId: payload.runId,
      hitId: payload.hitId,
      accept: payload.accept === true,
    });
  }
  if (kind === 'gap-decision') {
    return decideGapHit(existing, { hitId: payload.hitId, accept: payload.accept === true });
  }
  if (kind === 'evidence') {
    return recordEvidence(existing, {
      evidenceType: payload.evidenceType,
      sourceObjectId: payload.sourceObjectId,
      summary: payload.summary,
      sourceLocator: payload.sourceLocator,
      collectedAt: now(),
      permissionBasis: 'acting_user',
    });
  }
  if (kind === 'confirm') {
    return confirmHypothesis(existing, payload);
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

async function changeAction(request, problemStore, objectStore, stage, actionWriter, jira) {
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
  if (request.payload?.actionType === 'create_bug') {
    const refusal = await refuseDuplicateBug(jira, request.payload, problemId);
    if (refusal) {
      return refusal;
    }
  }
  const staged = stage(existing, request.payload);
  const next = staged.execute ? await performAction(staged, actionWriter) : staged.state;
  return finishProblemWrite(problemStore, objectStore, next);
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
  if (action.actionType === 'create_bug') {
    return writer.createBug({ projectKey: action.target, summary: action.summary });
  }
  throw new Error('action is not allowed');
}

async function refuseDuplicateBug(jira, payload, problemId) {
  if (typeof jira?.search !== 'function') {
    throw new Error('jira reader is not configured');
  }
  const jql = bugJql(payload.summary);
  if (!jql) {
    return { found: true, accepted: false, problemId, reason: 'bug_summary_not_searchable' };
  }
  const found = await jira.search(jql, 5);
  if (found.length === 0) {
    return null;
  }
  return {
    found: true,
    accepted: false,
    problemId,
    reason: 'duplicate_bug',
    duplicates: found.map((item) => ({ key: item.key, summary: item.summary || '' })),
  };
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
