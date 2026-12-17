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
  supplyField,
  toResolution,
} from './investigationState.js';
import { customerFromFacts, managementFromFacts, organizationsFromIssues, reportersFromIssues } from './customerReport.js';
import { customerServicePack, indexCatalog } from './domainPack.js';
import { INCIDENT_INDEX_ID, prepareIncidentIndex, projectIncidentView } from './incidentView.js';
import { createRetrievalIndex, documentsFromProblem, indexObjectKey, saveProblemIndexes } from './retrievalIndex.js';
import { bugJql, buildLiveTicket, confluenceCql, loadLiveWorkspace, loadQueueFacts, QUEUE_LIST_JQL, similarJql } from './queue.js';
import { hideCodeChanges } from './ticketView.js';
import {
  appendUpload,
  accessForLocators,
  compileCorpus,
  documentsFromProblems,
  documentsFromRecordedChanges,
  documentsFromRepositoryChanges,
  emptyKnowledge,
  expandLinks,
  graphHits,
  hybridSearch,
  inspectRaw,
  mergeScheduledSources,
  normalizeExternalDocument,
  normalizeUpload,
  projectKnowledge,
  readWikiPage,
  restrictCorpus,
  uploadFromFile,
  withStaleLiveDocuments,
} from './wikiCorpus.js';
import { acceptWriteBack, runQuery } from './wikiAgent.js';
import { buildDerivedIndex } from './wikiIndex.js';
import { knowledgeObjects } from './knowledgeFiles.js';

export const SERVICE_KEY = 'csi';

function unavailable(reason, body = {}) {
  return {
    found: false,
    reason,
    ...body,
    source: { kind: 'unavailable', reason },
  };
}

export function createReadHandlers({
  now = () => new Date().toISOString(),
  jira,
  problemStore,
  objectStore,
  actionWriter,
  model,
  embedder,
  vectorIndex,
  wikiIndex,
  bitbucket,
} = {}) {
  return {
    getServiceWorkspace: (request) =>
      readWorkspace(request?.context, { now, jira }),
    getTicketIntelligence: (request) =>
      readTicket(request?.context, request?.payload, { now, jira }),
    getProblemResolution: (request) =>
      readProblem(request?.context, request?.payload, { problemStore }),
    openProblem: (request) => changeProblem(request, 'open', { problemStore, objectStore }),
    linkProblemTicket: (request) => changeProblem(request, 'link', { problemStore, objectStore }),
    recordProblemDiagnostic: (request) => changeProblem(request, 'diagnostic', { problemStore, objectStore }),
    recordProblemReview: (request) => changeProblem(request, 'review', { problemStore, objectStore }),
    recordProblemEvidence: (request) => changeProblem(request, 'evidence', { problemStore, objectStore, now }),
    searchProblemGap: (request) =>
      searchProblemGap(request, { problemStore, objectStore, jira, bitbucket, model, embedder, vectorIndex, wikiIndex }),
    decideProblemGap: (request) => changeProblem(request, 'gap-decision', { problemStore, objectStore }),
    runAgent: (request) => runAgent(request, { problemStore, objectStore, jira, bitbucket, model, embedder, vectorIndex, wikiIndex }),
    decideAgentHit: (request) => changeProblem(request, 'agent-decision', { problemStore, objectStore }),
    confirmProblemHypothesis: (request) => changeProblem(request, 'confirm', { problemStore, objectStore }),
    proposeProblemHypothesis: (request) => changeProblem(request, 'hypothesis', { problemStore, objectStore }),
    proposeProblemSolution: (request) => changeProblem(request, 'solution', { problemStore, objectStore }),
    recordProblemValidation: (request) => changeProblem(request, 'validation', { problemStore, objectStore }),
    supplyProblemField: (request) => changeProblem(request, 'supply', { problemStore, objectStore }),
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
      readIncidents(request?.context, { jira, problemStore, objectStore }),
    getCustomer360: (request) =>
      readCustomer(request?.context, request?.payload, { jira, problemStore }),
    getManagementReport: (request) =>
      readReport(request?.context, { jira, problemStore }),
    getDomainPack: () => ({
      id: customerServicePack.id,
      evidenceSources: customerServicePack.evidenceSources,
      indexes: indexCatalog(),
    }),
    searchProblemEvidence: (request) => searchEvidence(request, { problemStore, objectStore }),
    getKnowledgeIntelligence: (request) =>
      readKnowledge(request?.context, { jira, problemStore, objectStore, model, embedder }),
    searchWiki: (request) => searchCompiledWiki(request, { jira, problemStore, objectStore, model, embedder, vectorIndex, wikiIndex }),
    writeBackKnowledge: (request) =>
      writeBackKnowledge(request, { jira, problemStore, objectStore, model, embedder }),
    compileKnowledge: (request) =>
      compileKnowledge(request, { jira, problemStore, objectStore, model, embedder, vectorIndex, wikiIndex, bitbucket, now }),
    submitKnowledgeSource: (request) =>
      submitKnowledgeSource(request, { jira, problemStore, objectStore, model, embedder, vectorIndex, wikiIndex, bitbucket, now }),
  };
}

const WIKI_CORPUS_KEY = 'csi-wiki-corpus';
const WIKI_UPLOADS_KEY = 'csi-wiki-uploads';

async function runAgent(request, dependencies) {
  const decision = authorize(request?.context, 'jsm.queue');
  if (!decision.allowed) {
    return { found: false, reason: decision.reason, source: { kind: 'unavailable', reason: decision.reason } };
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
  for (const gap of (existing.gaps || []).filter(
    (item) => item.status === 'Open' && item.kind !== 'human_confirmation' && item.kind !== 'request_information',
  )) {
    hitsByGap[gap.id] = await collectGapHits(existing, gap.id, request.context, dependencies);
  }
  return finishProblemWrite(problemStore, objectStore, startAgentRun(existing, { hitsByGap }));
}

async function searchProblemGap(request, dependencies) {
  const decision = authorize(request?.context, 'jsm.queue');
  if (!decision.allowed) {
    return { found: false, reason: decision.reason, source: { kind: 'unavailable', reason: decision.reason } };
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
  if (!gap || gap.status !== 'Open' || gap.kind === 'human_confirmation' || gap.kind === 'request_information') {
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
  if (gap.kind === 'check_change' || gap.kind === 'check_deployment') {
    return codeHits(dependencies.bitbucket, state.tickets?.[0], gap.kind);
  }
  const compiled = await loadCorpus(dependencies.objectStore);
  if (!compiled) {
    return [];
  }
  const visible = await filterCorpus(compiled, context, dependencies.jira);
  return (await hybridSearch(visible, queryText, {
    embedder: dependencies.embedder,
    vectorIndex: dependencies.vectorIndex,
    wikiIndex: dependencies.wikiIndex,
  }))
    .map((hit) => ({
      evidenceType: 'knowledge',
      sourceObjectId: (hit.sourceRefs || []).find((ref) => ref !== state.id) || '',
      summary: hit.title,
    }))
    .filter((hit) => hit.sourceObjectId);
}

async function codeHits(bitbucket, issueKey, kind) {
  if (!issueKey || typeof bitbucket?.changes !== 'function') {
    return [];
  }
  const found = await bitbucket.changes(issueKey);
  return kind === 'check_change'
    ? [...(found.pullRequests || []), ...(found.commits || [])]
    : found.deployments || [];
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
  const decision = authorize(context, 'jsm.queue');
  if (!decision.allowed) {
    return emptyKnowledge(decision.reason);
  }
  const corpus = await loadCorpus(dependencies.objectStore);
  if (!corpus) {
    return emptyKnowledge('not_compiled');
  }
  const visible = await filterCorpus(corpus, context, dependencies.jira);
  return projectKnowledge(visible);
}

async function searchCompiledWiki(request, dependencies) {
  const decision = authorize(request?.context, 'jsm.queue');
  if (!decision.allowed) {
    const empty = emptyKnowledge(decision.reason);
    return { compiled: false, hits: [], source: empty.source, engine: empty.engine };
  }
  const corpus = await loadCorpus(dependencies.objectStore);
  if (!corpus) {
    const empty = emptyKnowledge('not_compiled');
    return { compiled: false, hits: [], source: empty.source, engine: empty.engine };
  }
  const visible = await filterCorpus(corpus, request?.context, dependencies.jira);
  if (!visible.pages.length) {
    const empty = emptyKnowledge('no_corpus');
    return { compiled: false, hits: [], source: empty.source, engine: empty.engine };
  }
  const pageId = request?.payload?.pageId;
  const view = projectKnowledge(visible);
  const routed = await runQuery({
    corpus: visible,
    query: request?.payload?.query || '',
    embedder: dependencies.embedder,
    model: dependencies.model,
    search: hybridSearch,
    readPage: readWikiPage,
    expand: (corpus, center, hopCount) => expandIndexed(corpus, center, hopCount, dependencies.wikiIndex),
    inspect: inspectRaw,
    vectorIndex: dependencies.vectorIndex,
    wikiIndex: dependencies.wikiIndex,
  });
  return {
    compiled: true,
    hits: routed.hits,
    answer: routed.answer,
    page: pageId ? readWikiPage(visible, pageId) : null,
    expanded: pageId ? await expandIndexed(visible, pageId, 1, dependencies.wikiIndex) : [],
    engine: view.engine,
  };
}

async function writeBackKnowledge(request, dependencies) {
  const decision = authorize(request?.context, 'jsm.queue');
  if (!decision.allowed) {
    return emptyKnowledge(decision.reason);
  }
  const corpus = await loadCorpus(dependencies.objectStore);
  if (!corpus) {
    return emptyKnowledge('not_compiled');
  }
  const page = acceptWriteBack(corpus, request?.payload?.text);
  if (page && !(corpus.pages || []).some((item) => item.pageId === page.pageId)) {
    page.access = accessForLocators(corpus, page.sourceRefs);
    corpus.pages.push(page);
    corpus.log = [...(corpus.log || []), { action: 'write_back', pageId: page.pageId }];
    if (typeof dependencies.objectStore?.put === 'function') {
      await persistKnowledge(dependencies.objectStore, corpus);
    }
  }
  const visible = await filterCorpus(corpus, request?.context, dependencies.jira);
  return { ...projectKnowledge(visible), writeBackAccepted: Boolean(page) };
}

async function compileKnowledge(request, dependencies) {
  const compiled = await runCompile(request?.context, dependencies, { live: true, trigger: 'manual' });
  return compiled.view;
}

async function submitKnowledgeSource(request, dependencies) {
  const decision = authorize(request?.context, 'jsm.queue');
  if (!decision.allowed) {
    return emptyKnowledge(decision.reason);
  }
  if (typeof dependencies.objectStore?.put !== 'function') {
    throw new Error('object store is not configured');
  }
  const at = dependencies.now();
  const kind = request?.payload?.kind;
  const upload = request?.payload?.file
    ? uploadFromFile(request.payload.file, at, kind)
    : kind && kind !== 'upload'
      ? normalizeExternalDocument({ kind, title: request?.payload?.title, text: request?.payload?.text, at })
      : normalizeUpload({ title: request?.payload?.title, text: request?.payload?.text, at });
  const existing = await loadUploads(dependencies.objectStore);
  await dependencies.objectStore.put(WIKI_UPLOADS_KEY, JSON.stringify(appendUpload(existing, upload)));
  const compiled = await runCompile(request?.context, dependencies, { live: true, trigger: 'manual' });
  return compiled.view;
}

export async function compileScheduledKnowledge({
  context,
  problemStore,
  objectStore,
  embedder,
  vectorIndex,
  wikiIndex,
  model,
  now = () => new Date().toISOString(),
}) {
  const compiled = await runCompile(
    context,
    { problemStore, objectStore, embedder, vectorIndex, wikiIndex, model, now },
    { live: false, trigger: 'schedule' },
  );
  return compiled.view;
}

async function runCompile(context, dependencies, { live, trigger }) {
  const decision = authorize(context, 'jsm.queue');
  if (!decision.allowed) {
    return { corpus: null, view: emptyKnowledge(decision.reason) };
  }
  const documents = await gatherWikiDocuments(context, dependencies, { live });
  if (documents.length === 0) {
    return { corpus: null, view: emptyKnowledge('no_corpus') };
  }
  const previous = await loadCorpus(dependencies.objectStore);
  const merged = live
    ? withStaleLiveDocuments(previous?.raw || [], documents)
    : mergeScheduledSources(previous?.raw || [], documents);
  const corpus = await compileCorpus(merged, {
    model: dependencies.model,
    embedder: dependencies.embedder,
    vectorIndex: dependencies.vectorIndex,
    previous,
    at: dependencies.now(),
  });
  corpus.compiledAt = dependencies.now();
  corpus.trigger = trigger;
  if (dependencies.wikiIndex) {
    await dependencies.wikiIndex.replace(buildDerivedIndex(corpus.pages));
    corpus.indexes = { ...corpus.indexes, lexical: 'postings', linkTable: 'wiki_links' };
  }
  if (typeof dependencies.objectStore?.put === 'function') {
    await persistKnowledge(dependencies.objectStore, corpus, previous);
  }
  const visible = await filterCorpus(corpus, context, dependencies.jira);
  return { corpus, view: projectKnowledge(visible) };
}

async function persistKnowledge(objectStore, corpus, previous) {
  const files = knowledgeObjects(corpus);
  const nextKeys = new Set(files.map((file) => file.key));
  const previousKeys = previous?.objectKeys || [];
  if (typeof objectStore.delete === 'function') {
    for (const key of previousKeys) {
      if (!nextKeys.has(key)) {
        await objectStore.delete(key);
      }
    }
  }
  for (const file of files) {
    await objectStore.put(file.key, file.body, 'text/markdown');
  }
  corpus.objectKeys = [...nextKeys];
  await objectStore.put(WIKI_CORPUS_KEY, JSON.stringify(corpus));
}

async function expandIndexed(corpus, pageId, hops, wikiIndex) {
  if (!wikiIndex) {
    return expandLinks(corpus, pageId, hops);
  }
  const rows = await wikiIndex.neighborhood(pageId, { direction: 'both', hops });
  return graphHits(corpus, rows.map((row) => row.pageId));
}

async function gatherWikiDocuments(context, { jira, problemStore, objectStore, bitbucket }, { live }) {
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
  const documents = [
    ...documentsFromProblems(problems),
    ...documentsFromRecordedChanges(problems),
    ...(await loadUploads(objectStore)),
  ];
  if (!live) {
    return documents;
  }
  documents.push(...(await jiraDocuments(jira)));
  const confluenceDecision = authorize(context, 'confluence.search');
  if (confluenceDecision.allowed) {
    documents.push(...(await confluenceDocuments(jira)));
  }
  documents.push(...(await repositoryDocuments(bitbucket, documents)));
  return documents;
}

async function repositoryDocuments(bitbucket, documents) {
  if (typeof bitbucket?.changes !== 'function') {
    return [];
  }
  const keys = [];
  for (const document of documents) {
    if (document.source === 'jira' && /^[A-Z][A-Z0-9]+-\d+$/i.test(document.id)) {
      keys.push(document.id);
    }
    for (const key of String(document.text || '').match(/\b[A-Z][A-Z0-9]+-\d+\b/g) || []) {
      keys.push(key);
    }
  }
  const found = [];
  for (const key of [...new Set(keys)].slice(0, 3)) {
    try {
      found.push(...documentsFromRepositoryChanges(key, await bitbucket.changes(key)));
    } catch {
      continue;
    }
  }
  return found;
}

async function jiraDocuments(jira) {
  if (typeof jira?.issueDocuments !== 'function') {
    return [];
  }
  try {
    const issues = await jira.issueDocuments(QUEUE_LIST_JQL, 25);
    return (issues || [])
      .filter((issue) => issue?.key)
      .map((issue) => ({
        id: issue.key,
        source: 'jira',
        title: issue.summary || issue.key,
        text: [issue.key, issue.summary, issue.description].filter(Boolean).join('\n'),
        locator: issue.key,
        typedEntities: [
          ...(issue.organization?.id
            ? [{ type: 'customer', id: String(issue.organization.id), title: issue.organization.name || String(issue.organization.id) }]
            : []),
          ...(issue.project ? [{ type: 'project', id: issue.project, title: issue.project }] : []),
        ],
      }));
  } catch {
    return [];
  }
}

async function confluenceDocuments(jira) {
  if (typeof jira?.confluence !== 'function') {
    return [];
  }
  let pages = [];
  try {
    pages = await jira.confluence('type = page order by lastmodified desc', 25);
  } catch {
    return [];
  }
  const documents = [];
  for (const [index, page] of (pages || []).entries()) {
    if (!page?.title) {
      continue;
    }
    let text = page.excerpt || page.title;
    if (page.id && typeof jira.confluencePage === 'function') {
      try {
        const full = await jira.confluencePage(page.id);
        if (full?.text) {
          text = full.text;
        }
      } catch {
        text = page.excerpt || page.title;
      }
    }
    documents.push({
      id: page.id ? `confluence-${page.id}` : `confluence-${index + 1}`,
      source: 'confluence',
      title: page.title,
      text,
      locator: page.url || (page.id ? `confluence:${page.id}` : page.title),
      ...(page.id ? { confluenceId: String(page.id) } : {}),
    });
  }
  return documents;
}

async function loadCorpus(objectStore) {
  return readJsonObject(objectStore, WIKI_CORPUS_KEY);
}

async function loadUploads(objectStore) {
  const stored = await readJsonObject(objectStore, WIKI_UPLOADS_KEY);
  return Array.isArray(stored) ? stored : [];
}

async function readJsonObject(objectStore, key) {
  if (typeof objectStore?.get !== 'function') {
    return null;
  }
  const raw = await objectStore.get(key);
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function filterCorpus(corpus, context, jira) {
  const hidden = new Set();
  const jiraDocs = (corpus.raw || []).filter((document) => document.source === 'jira');
  if (jiraDocs.length > 0 && typeof jira?.search === 'function') {
    const keys = jiraDocs.map((document) => document.id).filter((key) => /^[A-Z][A-Z0-9]+-\d+$/i.test(key));
    try {
      const visible = keys.length ? await jira.search(`key in (${keys.join(',')})`, keys.length) : [];
      const visibleKeys = new Set((visible || []).map((issue) => issue?.key).filter(Boolean));
      for (const document of jiraDocs) {
        if (!visibleKeys.has(document.id)) {
          hidden.add(document.id);
        }
      }
    } catch {
      for (const document of jiraDocs) {
        hidden.add(document.id);
      }
    }
  }
  const confluenceDocs = (corpus.raw || []).filter((document) => document.source === 'confluence');
  const confluenceDecision = authorize(context, 'confluence.search');
  if (!confluenceDecision.allowed) {
    for (const document of confluenceDocs) {
      hidden.add(document.id);
    }
  } else if (confluenceDocs.some((document) => document.confluenceId) && typeof jira?.confluence === 'function') {
    const checked = confluenceDocs.filter((document) => document.confluenceId);
    try {
      const visible = await jira.confluence(
        `type = page AND id in (${checked.map((document) => document.confluenceId).join(',')})`,
        checked.length,
      );
      const visibleIds = new Set((visible || []).filter((page) => page?.id).map((page) => String(page.id)));
      for (const document of checked) {
        if (!visibleIds.has(String(document.confluenceId))) {
          hidden.add(document.id);
        }
      }
    } catch {
      for (const document of checked) {
        hidden.add(document.id);
      }
    }
  }
  const hiddenAccess = new Set();
  for (const document of (corpus.raw || []).filter((item) => hidden.has(item.id))) {
    for (const entry of document.access?.length ? document.access : [{ system: document.source, id: document.confluenceId || document.id }]) {
      if (entry.scope !== 'installation') {
        hiddenAccess.add(`${entry.system}:${entry.id}`);
      }
    }
  }
  if (!authorize(context, 'bitbucket.read').allowed) {
    for (const document of corpus.raw || []) {
      for (const entry of document.access || []) {
        if (entry.system === 'bitbucket' && entry.scope !== 'installation') {
          hiddenAccess.add(`bitbucket:${entry.id}`);
        }
      }
    }
  }
  return restrictCorpus(corpus, hiddenAccess);
}

function stamped(body, source, audit) {
  return { ...body, source, audit };
}

function emptyWorkspace(reason, at, decision) {
  return {
    found: false,
    reason,
    metrics: [],
    tickets: [],
    insight: null,
    source: { kind: 'unavailable', reason },
    audit: [auditRecord({ action: 'read_workspace', decision, at })],
  };
}

async function readWorkspace(context, { now, jira }) {
  const at = now();
  const decision = authorize(context, 'jsm.queue');
  if (!decision.allowed) {
    return emptyWorkspace(decision.reason, at, decision);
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
    return emptyWorkspace('permission_denied', at, { allowed: false, reason: 'permission_denied' });
  }
}

async function readTicket(context, payload, { now, jira }) {
  const ticketKey = payload?.ticketKey || '';
  const at = now();
  const issueDecision = authorize(context, 'jsm.queue');
  const similarDecision = authorize(context, 'jsm.similarTickets');
  const confluenceDecision = authorize(context, 'confluence.search');
  if (!ticketKey) {
    return {
      found: false,
      reason: 'ticket_key_required',
      source: { kind: 'unavailable', reason: 'ticket_key_required' },
      audit: [auditRecord({ action: 'read_ticket', decision: { allowed: false, reason: 'ticket_key_required' }, at })],
    };
  }
  if (!issueDecision.allowed) {
    return {
      found: false,
      ticketKey,
      reason: issueDecision.reason,
      source: { kind: 'unavailable', reason: issueDecision.reason },
      audit: [auditRecord({ action: 'read_ticket', decision: issueDecision, at })],
    };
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
      source: { kind: 'unavailable', reason: decision.reason },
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

function emptyIncident(reason) {
  return {
    found: false,
    reason,
    source: { kind: 'unavailable', reason },
    metrics: [],
    clusters: [],
    links: [],
    duplicates: [],
    timeline: [],
    components: [],
    records: [],
    indexes: [],
  };
}

async function readIncidents(context, { jira, problemStore, objectStore }) {
  const decision = authorize(context, 'jsm.queue');
  if (!decision.allowed) {
    return emptyIncident(decision.reason);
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
    return emptyIncident('permission_denied');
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

async function readCustomer(context, payload, { jira, problemStore }) {
  const customerId = payload?.customerId || '';
  const decision = authorize(context, 'jsm.queue');
  if (!decision.allowed) {
    return unavailable(decision.reason, { customerId, customers: [] });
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

async function readReport(context, { jira, problemStore }) {
  const decision = authorize(context, 'jsm.queue');
  if (!decision.allowed) {
    return {
      found: false,
      reason: decision.reason,
      source: { kind: 'unavailable', reason: decision.reason },
      metrics: [],
      findings: [],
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

async function readProblem(context, payload, { problemStore }) {
  const problemId = payload?.problemId || '';
  const decision = authorize(context, 'jsm.queue');
  if (!problemId) {
    return unavailable('problem_id_required', { problemId });
  }
  if (!decision.allowed) {
    return unavailable(decision.reason, { problemId });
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
    return { found: false, reason: decision.reason, source: { kind: 'unavailable', reason: decision.reason } };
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
      description: request.payload.description || '',
      context: Array.isArray(request.payload.context) ? request.payload.context : [],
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
  if (kind === 'supply') {
    return supplyField(existing, payload);
  }
  return submitReview(existing);
}

async function changeAction(request, problemStore, objectStore, stage, actionWriter, jira) {
  const decision = authorize(request?.context, 'jsm.queue');
  if (!decision.allowed) {
    return { found: false, reason: decision.reason, source: { kind: 'unavailable', reason: decision.reason } };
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
  if (action.actionType === 'customer_reply') {
    return writer.replyCustomer({ issueKey: action.target, body: action.summary });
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

