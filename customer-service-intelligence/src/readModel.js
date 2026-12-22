import { randomUUID } from 'node:crypto';

import { auditRecord, authorize } from './access.js';
import { permissionDenied } from './jiraClient.js';
import {
  closeProblem,
  confirmCause,
  confirmHypothesis,
  cancelInvestigation,
  cancelInvestigationTask,
  chargeSearch,
  finishInvestigationTask,
  markSearchBlocked,
  mergeProblems,
  pauseInvestigation,
  planInvestigation,
  prepareInvestigationRun,
  replanInvestigation,
  decideAction,
  finishAction,
  linkTicket,
  openProblem,
  proposeHypothesis,
  proposeSolution,
  recordDiagnostic,
  decideGapHit,
  recordEvidence,
  recordRelationship,
  recordValidation,
  rejectHypothesis,
  decideAgentHit,
  stageGapHits,
  resumeInvestigation,
  searchBudgetOpen,
  searchableGapIds,
  refreshGaps,
  startAgentRun,
  revertPublication,
  splitProblem,
  stampTrace,
  stageAction,
  submitKnowledgeReview,
  submitReview,
  supplyField,
  toResolution,
} from './investigationState.js';
import { customerFromFacts, managementFromFacts, organizationsFromIssues, reportersFromIssues } from './customerReport.js';
import { customerServicePack, governanceDefaults, indexCatalog } from './domainPack.js';
import { GOVERNANCE_KEY, derivedReportExpired, governanceFrom } from './governance.js';
import { INCIDENT_INDEX_ID, prepareIncidentIndex, projectIncidentView } from './incidentView.js';
import { createRetrievalIndex, documentsFromProblem, indexObjectKey, saveProblemIndexes } from './retrievalIndex.js';
import {
  JIRA_SEARCH_MAX_RESULTS,
  bugJql,
  buildLiveTicket,
  confluenceCql,
  incidentJql,
  loadLiveWorkspace,
  loadQueueFacts,
  slaJql,
  similarJql,
  isHighPriority,
} from './queue.js';
import { matchingOpenProblem } from './issueIntake.js';
import { hideCodeChanges } from './ticketView.js';
import {
  appendUpload,
  accessForLocators,
  auditWiki,
  compileCorpus,
  documentsFromProblems,
  documentsFromPublishedKnowledge,
  documentsFromRecordedChanges,
  emptyKnowledge,
  expandLinks,
  graphHits,
  hybridSearch,
  inspectRaw,
  mergeScheduledSources,
  normalizeConfluenceDocument,
  normalizeExternalDocument,
  normalizeTextDocument,
  normalizeUpload,
  projectKnowledge,
  readWikiPage,
  restrictCorpus,
  uploadFromFile,
  withStaleLiveDocuments,
} from './wikiCorpus.js';
import { acceptWriteBack, runQuery } from './wikiAgent.js';
import { buildDerivedIndex } from './wikiIndex.js';
import { FRONTEND_INVOKE_PAYLOAD_LIMIT, OBJECT_STORE_LIMIT, jsonByteLength, utf8ByteLength } from './uploadBudget.js';
import { LINT_REPORT_KEY, SCHEMA_KEY, knowledgeObjects, libraryFiles, lintReport, rawFile, rawObjectKey } from './knowledgeFiles.js';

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
  enqueueIngest,
} = {}) {
  return {
    getServiceWorkspace: (request) =>
      readWorkspace(request?.context, { now, jira, objectStore }),
    getTicketIntelligence: (request) =>
      readTicket(request?.context, request?.payload, { now, jira, problemStore, objectStore }),
    getProblemResolution: (request) =>
      readProblem(request?.context, request?.payload, { problemStore }),
    getProblemTimeline: (request) =>
      readTimeline(request?.context, request?.payload, { problemStore }),
    openProblem: (request) => changeProblem(request, 'open', { problemStore, objectStore }),
    linkProblemTicket: (request) => changeProblem(request, 'link', { problemStore, objectStore }),
    recordProblemDiagnostic: (request) => changeProblem(request, 'diagnostic', { problemStore, objectStore }),
    recordProblemReview: (request) => changeProblem(request, 'review', { problemStore, objectStore }),
    recordProblemEvidence: (request) => changeProblem(request, 'evidence', { problemStore, objectStore, now }),
    searchProblemGap: (request) =>
      searchProblemGap(request, { problemStore, objectStore, jira, bitbucket, model, embedder, vectorIndex, wikiIndex }),
    searchOpenGaps: (request) =>
      searchOpenGaps(request, { problemStore, objectStore, jira, bitbucket, model, embedder, vectorIndex, wikiIndex }),
    advanceInvestigation: (request) =>
      advanceInvestigation(request, { now, problemStore, objectStore, jira, bitbucket, model, embedder, vectorIndex, wikiIndex }),
    cancelInvestigationTask: (request) => changeProblem(request, 'cancel-task', { problemStore, objectStore }),
    pauseInvestigation: (request) => changeProblem(request, 'pause', { problemStore, objectStore }),
    resumeInvestigation: (request) => changeProblem(request, 'resume', { problemStore, objectStore }),
    cancelInvestigation: (request) => changeProblem(request, 'cancel-investigation', { problemStore, objectStore }),
    replanInvestigation: (request) => changeProblem(request, 'replan', { problemStore, objectStore }),
    mergeProblems: (request) => mergeProblemRecords(request, { problemStore, objectStore }),
    splitProblem: (request) => splitProblemRecord(request, { problemStore, objectStore }),
    rejectProblemHypothesis: (request) => changeProblem(request, 'reject', { problemStore, objectStore }),
    confirmProblemCause: (request) => changeProblem(request, 'cause', { problemStore, objectStore }),
    recordProblemRelationship: (request) => changeProblem(request, 'relationship', { problemStore, objectStore }),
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
        { jira, problemStore, objectStore, model, embedder, vectorIndex, wikiIndex, bitbucket, now },
      ),
    decideProblemAction: (request) =>
      changeAction(
        request,
        problemStore,
        objectStore,
        (state, payload) => decideAction(state, payload),
        actionWriter,
        jira,
        { jira, problemStore, objectStore, model, embedder, vectorIndex, wikiIndex, bitbucket, now },
      ),
    submitProblemKnowledge: (request) =>
      changeProblem(request, 'knowledge', { problemStore, objectStore }),
    closeProblem: (request) => changeProblem(request, 'close', { problemStore, objectStore }),
    deleteProblem: (request) => deleteProblem(request, { problemStore, objectStore, enqueueIngest }),
    getIncidentIntelligence: (request) =>
      readIncidents(request?.context, { jira, problemStore, objectStore }),
    getCustomer360: (request) =>
      readCustomer(request?.context, request?.payload, { jira, problemStore, objectStore }),
    getManagementReport: (request) =>
      readReport(request?.context, { jira, problemStore, objectStore }),
    getAdminConsole: (request) =>
      readAdmin(request?.context, { model, embedder, vectorIndex, objectStore, jira }),
    setGovernance: (request) => saveGovernance(request, { objectStore }),
    purgeDerivedReports: (request) => purgeDerivedReports(request, { objectStore, now }),
    getDomainPack: () => ({
      id: customerServicePack.id,
      evidenceSources: customerServicePack.evidenceSources,
      indexes: indexCatalog(),
    }),
    searchProblemEvidence: (request) => searchEvidence(request, { problemStore, objectStore }),
    getKnowledgeIntelligence: (request) =>
      readKnowledge(request?.context, { jira, problemStore, objectStore, model, embedder }),
    readKnowledgeFile: (request) =>
      readKnowledgeFile(request, { jira, objectStore }),
    searchWiki: (request) => searchCompiledWiki(request, { jira, problemStore, objectStore, model, embedder, vectorIndex, wikiIndex }),
    writeBackKnowledge: (request) =>
      writeBackKnowledge(request, { jira, problemStore, objectStore, model, embedder, vectorIndex, wikiIndex }),
    compileKnowledge: (request) =>
      compileKnowledge(request, { jira, problemStore, objectStore, model, embedder, vectorIndex, wikiIndex, bitbucket, now }),
    lintKnowledge: (request) =>
      lintKnowledge(request, { jira, problemStore, objectStore, model, now }),
    setKnowledgeLintHour: (request) =>
      setKnowledgeLintHour(request, { jira, problemStore, objectStore, model, now }),
    submitKnowledgeSource: (request) =>
      submitKnowledgeSource(request, { jira, problemStore, objectStore, model, embedder, vectorIndex, wikiIndex, bitbucket, now, enqueueIngest }),
    addSavedKnowledge: (request) =>
      addSavedKnowledge(request, { jira, problemStore, objectStore, model, embedder, now, enqueueIngest }),
    previewConfluence: (request) =>
      previewConfluence(request, { jira, problemStore, objectStore, model, embedder, now }),
    fetchConfluencePage: (request) =>
      fetchConfluencePage(request, { jira, problemStore, objectStore, model, embedder, now, enqueueIngest }),
    deleteKnowledgeSource: (request) =>
      deleteKnowledgeSource(request, { jira, problemStore, objectStore, model, embedder, vectorIndex, wikiIndex, bitbucket, now, enqueueIngest }),
  };
}

const WIKI_CORPUS_KEY = 'csi-wiki-corpus';
const WIKI_UPLOADS_KEY = 'csi-wiki-uploads';
const WIKI_CONFLUENCE_RESTORE_KEY = 'csi-wiki-confluence-restore';
const WIKI_OMIT_KEY = 'csi-wiki-omit';
const WIKI_LINT_KEY = 'csi-wiki-lint';
const UPLOAD_ATTEMPTS = 8;
const DEFAULT_LINT_HOUR = 2;
const CONFLUENCE_LIST_LIMIT = 25;
const DELETABLE_SOURCES = new Set(['upload', 'text', 'confluence', 'monitor', 'log', 'external']);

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

async function advanceInvestigation(request, dependencies) {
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
  const governance = await loadGovernance(objectStore);
  if (existing.investigation?.hold === 'paused' || existing.investigation?.hold === 'cancelled') {
    return toResolution(existing);
  }
  if (!searchBudgetOpen(existing, governance.maxSearches)) {
    return finishProblemWrite(problemStore, objectStore, markSearchBlocked(existing));
  }
  const clock = Date.parse(typeof dependencies.now === 'function' ? dependencies.now() : dependencies.now);
  let state = stampTrace(existing, `TRC-${problemId}-${Number.isNaN(clock) ? 0 : clock}`);
  state = prepareInvestigationRun(planInvestigation(state), { now: Number.isNaN(clock) ? 0 : clock });
  const running = state.investigation.tasks.filter((task) => task.status === 'Running').map((task) => task.id);
  for (const taskId of running) {
    if (!searchBudgetOpen(state, governance.maxSearches)) {
      state = markSearchBlocked(state);
      break;
    }
    const task = state.investigation.tasks.find((item) => item.id === taskId);
    try {
      const hits = await collectGapHits(state, task.gapId, request.context, dependencies);
      state = chargeSearch(finishInvestigationTask(state, { taskId, hits }), governance.maxSearches);
    } catch {
      state = chargeSearch(finishInvestigationTask(state, { taskId, failed: true }), governance.maxSearches);
    }
  }
  return finishProblemWrite(problemStore, objectStore, state);
}

async function searchOpenGaps(request, dependencies) {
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
  const governance = await loadGovernance(objectStore);
  if (existing.investigation?.hold === 'paused' || existing.investigation?.hold === 'cancelled') {
    return toResolution(existing);
  }
  if (!searchBudgetOpen(existing, governance.maxSearches)) {
    return finishProblemWrite(problemStore, objectStore, markSearchBlocked(existing));
  }
  let state = refreshGaps(existing);
  for (const gapId of searchableGapIds(state)) {
    if (!searchBudgetOpen(state, governance.maxSearches)) {
      state = markSearchBlocked(state);
      break;
    }
    let hits = [];
    try {
      hits = await collectGapHits(state, gapId, request.context, dependencies);
    } catch {
      hits = [];
    }
    state = chargeSearch(stageGapHits(state, { gapId, hits }), governance.maxSearches);
  }
  return finishProblemWrite(problemStore, objectStore, state);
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
  const governance = await loadGovernance(objectStore);
  if (existing.investigation?.hold === 'paused' || existing.investigation?.hold === 'cancelled') {
    return toResolution(existing);
  }
  if (!searchBudgetOpen(existing, governance.maxSearches)) {
    return finishProblemWrite(problemStore, objectStore, markSearchBlocked(existing));
  }
  let hits = [];
  try {
    hits = await collectGapHits(existing, request.payload?.gapId, request.context, dependencies);
  } catch (error) {
    if (error?.message === 'open gap was not found') {
      throw error;
    }
    hits = [];
  }
  return finishProblemWrite(
    problemStore,
    objectStore,
    chargeSearch(stageGapHits(existing, { gapId: request.payload.gapId, hits }), governance.maxSearches),
  );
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
    return jiraHits(dependencies.jira, bugJql(queryText, state.description), 'bug');
  }
  if (gap.kind === 'check_incident') {
    const projectKeys = (await loadGovernance(dependencies.objectStore)).projectKeys;
    return jiraHits(dependencies.jira, incidentJql(queryText, state.description, projectKeys), 'incident');
  }
  if (gap.kind === 'link_ticket' || gap.kind === 'similar_ticket') {
    const key = state.tickets?.[0];
    const projectKeys = (await loadGovernance(dependencies.objectStore)).projectKeys;
    return jiraHits(
      dependencies.jira,
      key ? similarJql(key, queryText, state.description, projectKeys) : null,
      'ticket',
    );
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
  try {
    const found = await bitbucket.changes(issueKey);
    return kind === 'check_change'
      ? [...(found.pullRequests || []), ...(found.commits || [])]
      : found.deployments || [];
  } catch {
    return [];
  }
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
    return { ...(await withLintSchedule(emptyKnowledge(decision.reason), dependencies, null)), libraryFiles: [] };
  }
  const corpus = await loadCorpus(dependencies.objectStore);
  if (!corpus) {
    return {
      ...(await withPendingUploads(await withLintSchedule(emptyKnowledge('not_compiled'), dependencies, null), dependencies.objectStore)),
      libraryFiles: [],
    };
  }
  const visible = await filterCorpus(corpus, context, dependencies.jira);
  return {
    ...(await withPendingUploads(await withLintSchedule(projectKnowledge(visible), dependencies, corpus), dependencies.objectStore)),
    libraryFiles: libraryFiles(visible),
  };
}

async function readKnowledgeFile(request, dependencies) {
  const decision = authorize(request?.context, 'jsm.queue');
  if (!decision.allowed) {
    return { found: false, reason: decision.reason };
  }
  const path = String(request?.payload?.path || '').trim();
  if (!path.startsWith('knowledge-base/')) {
    return { found: false };
  }
  const corpus = await loadCorpus(dependencies.objectStore);
  if (!corpus) {
    return { found: false };
  }
  const visible = await filterCorpus(corpus, request?.context, dependencies.jira);
  const listed = libraryFiles(visible).find((item) => item.path === path);
  if (!listed) {
    return { found: false };
  }
  const generated = knowledgeObjects(visible).find((item) => item.key === path);
  const catalog =
    path === SCHEMA_KEY ||
    path === LINT_REPORT_KEY ||
    path === 'knowledge-base/wiki/index.md' ||
    path === 'knowledge-base/wiki/log.md';
  const stored = catalog ? undefined : await dependencies.objectStore.get(path);
  return {
    found: true,
    path,
    title: listed.title,
    body: stored || generated?.body || '',
  };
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
    await storeCorpus(corpus, dependencies);
  }
  const visible = await filterCorpus(corpus, request?.context, dependencies.jira);
  return { ...(await withLintSchedule(projectKnowledge(visible), dependencies, corpus)), writeBackAccepted: Boolean(page) };
}

async function compileKnowledge(request, dependencies) {
  const compiled = await runCompile(request?.context, dependencies, { live: false, trigger: 'manual' });
  return compiled.view;
}

async function lintKnowledge(request, dependencies) {
  const current = await readKnowledge(request?.context, dependencies);
  if (!current.compiled) {
    return { ...current, lintSkipped: 'not_compiled' };
  }
  const corpus = await loadCorpus(dependencies.objectStore);
  await storeLintRun({
    objectStore: dependencies.objectStore,
    model: dependencies.model,
    corpus,
    now: dependencies.now,
    trigger: 'manual',
  });
  return readKnowledge(request?.context, dependencies);
}

async function setKnowledgeLintHour(request, dependencies) {
  const current = await readKnowledge(request?.context, dependencies);
  if (current.source?.reason === 'jsm_not_connected' || current.source?.reason === 'permission_denied') {
    return current;
  }
  const hour = lintHour(request?.payload?.hour);
  if (hour == null) {
    return { ...current, lintHourRejected: true };
  }
  const record = await loadLintRecord(dependencies.objectStore);
  await saveLintRecord(dependencies.objectStore, { ...record, hour });
  return readKnowledge(request?.context, dependencies);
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
  if (jsonByteLength(request?.payload) > FRONTEND_INVOKE_PAYLOAD_LIMIT) {
    const current = await readKnowledge(request?.context, dependencies);
    return { ...current, uploadRejected: 'payload_too_large' };
  }
  let upload;
  try {
    upload = request?.payload?.file
      ? await uploadFromFile(request.payload.file, at, 'upload')
      : kind === 'text'
        ? normalizeTextDocument({ title: request?.payload?.title, text: request?.payload?.text, at })
        : kind && kind !== 'upload'
          ? normalizeExternalDocument({ kind, title: request?.payload?.title, text: request?.payload?.text, at })
          : normalizeUpload({ title: request?.payload?.title, text: request?.payload?.text, at });
  } catch (error) {
    if (error?.code !== 'pdf_unreadable') {
      throw error;
    }
    const current = await readKnowledge(request?.context, dependencies);
    return { ...current, uploadRejected: 'pdf_unreadable' };
  }
  const committed = await commitUpload(dependencies.objectStore, upload);
  if (committed.rejected) {
    const current = await readKnowledge(request?.context, dependencies);
    return { ...current, uploadRejected: committed.rejected };
  }
  await markUploadStatus(dependencies.objectStore, [upload.id], 'saved');
  const file = rawFile(upload);
  await dependencies.objectStore.put(file.key, file.body, 'text/markdown');
  const current = await readKnowledge(request?.context, dependencies);
  return { ...current, uploadAccepted: true };
}

async function previewConfluence(request, dependencies) {
  const current = await readKnowledge(request?.context, dependencies);
  if (current.source?.reason === 'jsm_not_connected' || current.source?.reason === 'permission_denied') {
    return current;
  }
  const confluenceDecision = authorize(request?.context, 'confluence.search');
  if (!confluenceDecision.allowed) {
    return { ...current, confluenceRejected: 'permission', confluenceCandidates: [] };
  }
  const query = confluenceListCql(request?.payload?.query);
  const start = Math.max(0, Math.floor(Number(request?.payload?.start) || 0));
  let found;
  try {
    found = await listConfluencePages(dependencies.jira, query, start);
  } catch {
    return { ...current, confluenceRejected: 'unavailable', confluenceCandidates: [] };
  }
  const confluenceCandidates = (found.pages || [])
    .filter((page) => page?.id && page?.title)
    .slice(0, CONFLUENCE_LIST_LIMIT)
    .map((page) => ({
      id: String(page.id),
      title: page.title,
      ...(page.url ? { url: page.url } : {}),
      ...(page.excerpt ? { excerpt: page.excerpt } : {}),
    }));
  return {
    ...current,
    confluenceCandidates,
    confluenceQuery: String(request?.payload?.query || ''),
    confluenceList: {
      start: found.start,
      limit: CONFLUENCE_LIST_LIMIT,
      total: found.total,
      hasMore: found.hasMore,
    },
  };
}

async function listConfluencePages(jira, query, start) {
  if (typeof jira?.confluenceSearch === 'function') {
    return jira.confluenceSearch(query, { limit: CONFLUENCE_LIST_LIMIT, start });
  }
  const pages = typeof jira?.confluence === 'function' ? await jira.confluence(query, CONFLUENCE_LIST_LIMIT) : [];
  return { pages, start: 0, total: (pages || []).length, hasMore: false };
}

async function fetchConfluencePage(request, dependencies) {
  const current = await readKnowledge(request?.context, dependencies);
  if (current.source?.reason === 'jsm_not_connected' || current.source?.reason === 'permission_denied') {
    return current;
  }
  const confluenceDecision = authorize(request?.context, 'confluence.search');
  if (!confluenceDecision.allowed) {
    return { ...current, confluenceRejected: 'permission' };
  }
  const id = String(request?.payload?.id || '').trim();
  if (!id || typeof dependencies.jira?.confluencePage !== 'function') {
    return { ...current, confluenceRejected: 'unavailable' };
  }
  let page = null;
  try {
    page = await dependencies.jira.confluencePage(id);
  } catch {
    return { ...current, confluenceRejected: 'unavailable' };
  }
  if (!page) {
    return { ...current, confluenceRejected: 'unavailable' };
  }
  let upload;
  try {
    upload = normalizeConfluenceDocument({
      id,
      title: page?.title,
      text: page?.text,
      url: page?.url,
      at: dependencies.now(),
    });
  } catch {
    return { ...current, confluenceRejected: 'empty' };
  }
  const committed = await saveKnownDocument(dependencies.objectStore, upload);
  if (committed.rejected) {
    return { ...current, uploadRejected: committed.rejected };
  }
  await markUploadStatus(dependencies.objectStore, [upload.id], 'saved');
  const file = rawFile(upload);
  await dependencies.objectStore.put(file.key, file.body, 'text/markdown');
  const corpus = await loadCorpus(dependencies.objectStore);
  const existing = (corpus?.raw || []).find((document) => document.id === upload.id);
  if (existing && savedDocumentChanged(upload, existing)) {
    await markUploadStatus(dependencies.objectStore, [upload.id], 'processing');
    let queued = false;
    try {
      if (typeof dependencies.enqueueIngest !== 'function') {
        throw new Error('queue unavailable');
      }
      await dependencies.enqueueIngest('confluence');
      queued = true;
    } catch {
      await markUploadStatus(dependencies.objectStore, [upload.id], 'failed');
    }
    const saved = await readKnowledge(request?.context, dependencies);
    return { ...saved, confluenceFetched: upload.id, confluenceAlreadyInLibrary: false, ingestQueued: queued };
  }
  const saved = await readKnowledge(request?.context, dependencies);
  const waiting = (saved.savedDocuments || []).some((document) => document.id === upload.id);
  return { ...saved, confluenceFetched: upload.id, confluenceAlreadyInLibrary: !waiting };
}

async function deleteKnowledgeSource(request, dependencies) {
  const current = await readKnowledge(request?.context, dependencies);
  if (current.source?.reason === 'jsm_not_connected' || current.source?.reason === 'permission_denied') {
    return current;
  }
  const id = String(request?.payload?.id || '').trim();
  if (!id) {
    return current;
  }
  const uploads = await loadUploads(dependencies.objectStore);
  const corpus = await loadCorpus(dependencies.objectStore);
  const upload = uploads.find((document) => document.id === id);
  const raw = (corpus?.raw || []).find((document) => document.id === id);
  if (!upload && !raw) {
    return current;
  }
  if (upload?.status === 'processing') {
    return { ...current, deleteRejected: 'processing' };
  }
  const source = upload?.source || raw?.source;
  if (!DELETABLE_SOURCES.has(source)) {
    return { ...current, deleteRejected: 'kept' };
  }
  await removeUpload(dependencies.objectStore, id);
  const fileKey = rawObjectKey(upload || raw);
  if (typeof dependencies.objectStore?.delete === 'function') {
    await dependencies.objectStore.delete(fileKey);
  }
  if (!raw) {
    const saved = await readKnowledge(request?.context, dependencies);
    return { ...saved, sourceDeleted: id };
  }
  if (typeof dependencies.enqueueIngest === 'function') {
    await rememberOmitIds(dependencies.objectStore, [id]);
    const queued = await enqueueSource(dependencies);
    const saved = await readKnowledge(request?.context, dependencies);
    return { ...saved, sourceDeleted: id, ingestQueued: queued };
  }
  const compiled = await runCompile(request?.context, dependencies, { live: false, trigger: 'delete', omitIds: [id] });
  return { ...compiled.view, sourceDeleted: id };
}

async function rememberOmitIds(objectStore, ids) {
  if (!objectStore || ids.length === 0) {
    return;
  }
  const current = await readJsonObject(objectStore, WIKI_OMIT_KEY);
  const previous = Array.isArray(current) ? current : [];
  await objectStore.put(WIKI_OMIT_KEY, JSON.stringify([...new Set([...previous, ...ids.filter(Boolean)])]));
}

async function loadOmitIds(objectStore) {
  const current = await readJsonObject(objectStore, WIKI_OMIT_KEY);
  return Array.isArray(current) ? current.filter(Boolean) : [];
}

function confluenceListCql(query) {
  const term = String(query || '')
    .replace(/["\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  if (!term) {
    return 'type = page order by lastmodified desc';
  }
  return `type = page AND title ~ "${term}" order by lastmodified desc`;
}

async function addSavedKnowledge(request, dependencies) {
  const current = await readKnowledge(request?.context, dependencies);
  if (current.source?.reason === 'jsm_not_connected' || current.source?.reason === 'permission_denied') {
    return current;
  }
  const corpus = await loadCorpus(dependencies.objectStore);
  const present = new Map((corpus?.raw || []).filter((document) => document?.id).map((document) => [document.id, document]));
  const uploads = await loadUploads(dependencies.objectStore);
  const wanted = String(request?.payload?.id || '').trim();
  const ids = uploads
    .filter(
      (document) =>
        document?.id &&
        document.status !== 'processing' &&
        savedDocumentChanged(document, present.get(document.id)) &&
        (!wanted || document.id === wanted),
    )
    .map((document) => document.id);
  if (ids.length === 0) {
    return { ...current, nothingToAdd: true };
  }
  const queued = await enqueueSource(dependencies);
  await markUploadStatus(dependencies.objectStore, ids, queued ? 'processing' : 'failed');
  const view = await readKnowledge(request?.context, dependencies);
  return { ...view, ingestQueued: queued };
}

async function retryKnowledgeSource(request, dependencies) {
  const current = await readKnowledge(request?.context, dependencies);
  if (current.source?.reason === 'jsm_not_connected' || current.source?.reason === 'permission_denied') {
    return current;
  }
  const id = request?.payload?.id;
  const uploads = await loadUploads(dependencies.objectStore);
  if (!uploads.some((document) => document.id === id)) {
    return current;
  }
  const queued = await enqueueSource(dependencies);
  await markUploadStatus(dependencies.objectStore, [id], queued ? 'processing' : 'failed');
  return readKnowledge(request?.context, dependencies);
}

async function enqueueSource(dependencies) {
  if (typeof dependencies.enqueueIngest !== 'function') {
    return false;
  }
  try {
    await dependencies.enqueueIngest();
    return true;
  } catch {
    return false;
  }
}

export async function handleConfluencePageEvent({
  event,
  context,
  objectStore,
  problemStore,
  jira,
  enqueueIngest,
  now = () => new Date().toISOString(),
} = {}) {
  const pageId = String(event?.content?.id || '').trim();
  const documentId = pageId ? `confluence-${pageId}` : '';
  const corpus = await loadCorpus(objectStore);
  const uploads = await loadUploads(objectStore);
  const restoreIds = await loadConfluenceRestore(objectStore);
  const known =
    Boolean(documentId) &&
    ((corpus?.raw || []).some((document) => document.id === documentId) ||
      uploads.some((document) => document.id === documentId) ||
      restoreIds.includes(pageId));
  if (!known) {
    return { ignored: true };
  }
  if (event?.eventType === 'avi:confluence:trashed:page' || event?.eventType === 'avi:confluence:deleted:page') {
    return removeConfluencePageFromLibrary({
      pageId,
      documentId,
      context,
      objectStore,
      problemStore,
      corpus,
      uploads,
      now,
    });
  }
  if (event?.eventType === 'avi:confluence:updated:page') {
    let page = null;
    try {
      page = typeof jira?.confluencePage === 'function' ? await jira.confluencePage(pageId) : null;
    } catch {
      return { ignored: false, kept: true };
    }
    if (!page) {
      return { ignored: false, kept: true };
    }
    let upload;
    try {
      upload = normalizeConfluenceDocument({
        id: pageId,
        title: page?.title,
        text: page?.text,
        url: page?.url,
        at: now(),
      });
    } catch {
      return { ignored: false, kept: true };
    }
    const existing = (corpus?.raw || []).find((document) => document.id === documentId);
    if (existing && !savedDocumentChanged(upload, existing)) {
      return { ignored: false, unchanged: true };
    }
    if (existing && savedDocumentChanged(upload, existing)) {
      const committed = await saveKnownDocument(objectStore, upload);
      if (committed.rejected) {
        return { ignored: false, kept: true };
      }
      await markUploadStatus(objectStore, [documentId], 'processing');
      try {
        if (typeof enqueueIngest !== 'function') {
          throw new Error('queue unavailable');
        }
        await enqueueIngest('confluence');
      } catch {
        await markUploadStatus(objectStore, [documentId], 'failed');
        return { queued: false };
      }
      return { queued: true };
    }
  }
  if (event?.eventType === 'avi:confluence:restored:page') {
    if (!restoreIds.includes(pageId)) {
      return { ignored: true };
    }
    let page = null;
    try {
      page = typeof jira?.confluencePage === 'function' ? await jira.confluencePage(pageId) : null;
    } catch {
      return { ignored: false, kept: true };
    }
    if (!page) {
      return { ignored: false, kept: true };
    }
    let upload;
    try {
      upload = normalizeConfluenceDocument({
        id: pageId,
        title: page?.title,
        text: page?.text,
        url: page?.url,
        at: now(),
      });
    } catch {
      return { ignored: false, kept: true };
    }
    const committed = await saveKnownDocument(objectStore, upload);
    if (committed.rejected) {
      return { ignored: false, kept: true };
    }
    await markUploadStatus(objectStore, [documentId], 'processing');
    try {
      if (typeof enqueueIngest !== 'function') {
        throw new Error('queue unavailable');
      }
      await enqueueIngest('confluence');
    } catch {
      await markUploadStatus(objectStore, [documentId], 'failed');
      return { queued: false };
    }
    return { queued: true };
  }
  return { ignored: false, documentId };
}

async function removeConfluencePageFromLibrary({
  pageId,
  documentId,
  context,
  objectStore,
  problemStore,
  corpus,
  uploads,
  now,
}) {
  const upload = uploads.find((document) => document.id === documentId);
  if (upload?.status === 'processing') {
    return { removed: false };
  }
  try {
    await removeUpload(objectStore, documentId);
    const raw = (corpus?.raw || []).find((document) => document.id === documentId);
    const fileKey = rawObjectKey(upload || raw || { id: documentId });
    if (typeof objectStore?.delete === 'function') {
      await objectStore.delete(fileKey);
    }
    if (raw) {
      await runCompile(context, { problemStore, objectStore, now }, { live: false, trigger: 'delete', omitIds: [documentId] });
    }
    const stored = await loadCorpus(objectStore);
    if ((stored?.raw || []).some((document) => document.id === documentId)) {
      return { removed: false };
    }
    await rememberConfluenceRestore(objectStore, pageId);
    return { removed: true };
  } catch {
    return { removed: false };
  }
}

async function loadConfluenceRestore(objectStore) {
  const stored = await readJsonObject(objectStore, WIKI_CONFLUENCE_RESTORE_KEY);
  return Array.isArray(stored?.pageIds) ? stored.pageIds.map((id) => String(id)) : [];
}

async function rememberConfluenceRestore(objectStore, pageId) {
  const pageIds = await loadConfluenceRestore(objectStore);
  if (!pageIds.includes(pageId)) {
    pageIds.push(pageId);
  }
  await objectStore.put(WIKI_CONFLUENCE_RESTORE_KEY, JSON.stringify({ pageIds }));
}

export async function ingestQueuedKnowledge({
  context,
  problemStore,
  objectStore,
  embedder,
  vectorIndex,
  wikiIndex,
  model,
  bitbucket,
  enqueueIngest,
  trigger = 'upload',
  now = () => new Date().toISOString(),
}) {
  const waiting = (await loadUploads(objectStore))
    .filter((document) => document?.id && document.status === 'processing')
    .map((document) => document.id);
  try {
    const omitIds = await loadOmitIds(objectStore);
    const compiled = await runCompile(
      context,
      { problemStore, objectStore, embedder, vectorIndex, wikiIndex, model, bitbucket, now },
      { live: false, trigger, omitIds },
    );
    if (omitIds.length > 0 && typeof objectStore?.delete === 'function') {
      await objectStore.delete(WIKI_OMIT_KEY);
    }
    const stored = await loadCorpus(objectStore);
    const present = new Set((stored?.raw || []).map((document) => document.id));
    await markUploadStatus(
      objectStore,
      waiting.filter((id) => present.has(id)),
      'compiled',
    );
    await failUploadsStillWaiting(objectStore, waiting);
    await dropRestoredConfluencePages(objectStore, stored);
    await requeueChangedConfluenceSnapshots(objectStore, enqueueIngest);
    return compiled.view;
  } catch (error) {
    await failUploadsStillWaiting(objectStore, waiting);
    throw error;
  }
}

async function requeueChangedConfluenceSnapshots(objectStore, enqueueIngest) {
  const corpus = await loadCorpus(objectStore);
  const rawById = new Map((corpus?.raw || []).filter((document) => document?.id).map((document) => [document.id, document]));
  const changed = (await loadUploads(objectStore)).filter(
    (document) =>
      String(document?.id || '').startsWith('confluence-') &&
      document.status !== 'processing' &&
      savedDocumentChanged(document, rawById.get(document.id)),
  );
  if (changed.length === 0) {
    return;
  }
  await markUploadStatus(
    objectStore,
    changed.map((document) => document.id),
    'processing',
  );
  if (typeof enqueueIngest === 'function') {
    await enqueueIngest('confluence');
  }
}

async function dropRestoredConfluencePages(objectStore, corpus) {
  const pageIds = await loadConfluenceRestore(objectStore);
  if (pageIds.length === 0) {
    return;
  }
  const present = new Set((corpus?.raw || []).map((document) => document.id));
  const remaining = pageIds.filter((pageId) => !present.has(`confluence-${pageId}`));
  if (remaining.length !== pageIds.length) {
    await objectStore.put(WIKI_CONFLUENCE_RESTORE_KEY, JSON.stringify({ pageIds: remaining }));
  }
}

export async function runScheduledLint({
  context,
  objectStore,
  model,
  now = () => new Date().toISOString(),
}) {
  if (!authorize(context, 'jsm.queue').allowed) {
    return { ran: false, reason: 'jsm_not_connected' };
  }
  const record = await loadLintRecord(objectStore);
  const clock = utcClock(now());
  if (clock.hour !== record.hour) {
    return { ran: false, reason: 'hour' };
  }
  if (record.lastScheduledDate === clock.date) {
    return { ran: false, reason: 'already' };
  }
  const corpus = await loadCorpus(objectStore);
  if (!corpus) {
    return { ran: false, reason: 'not_compiled' };
  }
  await storeLintRun({ objectStore, model, corpus, now, trigger: 'schedule', scheduledDate: clock.date });
  return { ran: true };
}

async function runCompile(context, dependencies, { live, trigger, omitIds = [] }) {
  const decision = authorize(context, 'jsm.queue');
  if (!decision.allowed) {
    return { corpus: null, view: await withPendingUploads(await withLintSchedule(emptyKnowledge(decision.reason), dependencies, null), dependencies.objectStore) };
  }
  const omitted = new Set(omitIds.filter(Boolean));
  const previous = await loadCorpus(dependencies.objectStore);
  const previousRaw = (previous?.raw || []).filter((document) => !omitted.has(document.id));
  const documents = sourcesReadyToCompile(await gatherWikiDocuments(context, dependencies), previousRaw).filter(
    (document) => !omitted.has(document.id),
  );
  if (documents.length === 0 && omitted.size === 0) {
    return { corpus: null, view: await withPendingUploads(await withLintSchedule(emptyKnowledge('no_corpus'), dependencies, null), dependencies.objectStore) };
  }
  const merged = live
    ? withStaleLiveDocuments(previousRaw, documents)
    : mergeScheduledSources(previousRaw, documents);
  const corpus = await compileCorpus(merged, {
    model: dependencies.model,
    embedder: dependencies.embedder,
    vectorIndex: dependencies.vectorIndex,
    previous,
    at: dependencies.now(),
  });
  corpus.compiledAt = dependencies.now();
  corpus.trigger = trigger;
  const published = await publishCorpus(corpus, merged, dependencies, previous, trigger);
  await settleCompiledUploads(dependencies.objectStore, published);
  const visible = await filterCorpus(published, context, dependencies.jira);
  return {
    corpus: published,
    view: await withPendingUploads(await withLintSchedule(projectKnowledge(visible), dependencies, published), dependencies.objectStore),
  };
}

async function settleCompiledUploads(objectStore, corpus) {
  const present = new Set((corpus?.raw || []).map((document) => document.id).filter(Boolean));
  const uploads = await loadUploads(objectStore);
  await markUploadStatus(
    objectStore,
    uploads.filter((document) => document?.id && present.has(document.id)).map((document) => document.id),
    'compiled',
  );
  await markUploadStatus(
    objectStore,
    uploads
      .filter((document) => document?.id && document.status === 'processing' && !present.has(document.id))
      .map((document) => document.id),
    'failed',
  );
}

async function publishCorpus(corpus, documents, dependencies, previous, trigger) {
  const absorbed = await absorbUploads(documents, corpus, dependencies, trigger);
  await storeCorpus(absorbed.corpus, dependencies, previous);
  const caughtUp = await absorbUploads(absorbed.documents, absorbed.corpus, dependencies, trigger);
  if (caughtUp.absorbed) {
    await storeCorpus(caughtUp.corpus, dependencies, absorbed.corpus);
    return caughtUp.corpus;
  }
  return absorbed.corpus;
}

async function absorbUploads(documents, corpus, dependencies, trigger) {
  let nextDocuments = documents;
  let nextCorpus = corpus;
  let absorbed = false;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const uploads = await loadUploads(dependencies.objectStore);
    const known = new Set(nextDocuments.map((document) => document.id));
    const missing = uploads.filter(
      (document) => document?.id && !known.has(document.id) && document.status === 'processing',
    );
    if (missing.length === 0) {
      return { documents: nextDocuments, corpus: nextCorpus, absorbed };
    }
    absorbed = true;
    nextDocuments = [...nextDocuments, ...missing];
    nextCorpus = await compileCorpus(nextDocuments, {
      model: dependencies.model,
      embedder: dependencies.embedder,
      vectorIndex: dependencies.vectorIndex,
      previous: nextCorpus,
      at: dependencies.now(),
    });
    nextCorpus.compiledAt = dependencies.now();
    nextCorpus.trigger = trigger;
  }
  return { documents: nextDocuments, corpus: nextCorpus, absorbed };
}

async function storeCorpus(corpus, dependencies, previous) {
  corpus.revision = randomUUID();
  const record = await loadLintRecord(dependencies.objectStore);
  corpus.lint = { ...(corpus.lint || {}), findings: record.findings || [] };
  if (dependencies.wikiIndex) {
    corpus.indexes = { ...corpus.indexes, lexical: 'postings', linkTable: 'wiki_links' };
  }
  const persisted = typeof dependencies.objectStore?.put === 'function';
  if (persisted) {
    await persistKnowledge(dependencies.objectStore, corpus, previous);
  }
  if (!dependencies.wikiIndex) {
    return;
  }
  if (persisted) {
    const stored = await loadCorpus(dependencies.objectStore);
    if (stored?.revision !== corpus.revision) {
      return;
    }
  }
  try {
    await dependencies.wikiIndex.replace(buildDerivedIndex(corpus.pages));
  } catch {
    // The corpus is already stored, so the page can still show the raw documents.
  }
}

async function saveKnownDocument(objectStore, upload) {
  for (let attempt = 0; attempt < UPLOAD_ATTEMPTS; attempt += 1) {
    const current = await loadUploadRecord(objectStore);
    const documents = current.documents.some((document) => document.id === upload.id)
      ? current.documents.map((document) => (document.id === upload.id ? upload : document))
      : appendUpload(current.documents, upload);
    const record = { generation: randomUUID(), documents };
    const stored = JSON.stringify(record);
    if (utf8ByteLength(stored) > OBJECT_STORE_LIMIT) {
      return { rejected: 'object_too_large' };
    }
    await objectStore.put(WIKI_UPLOADS_KEY, stored);
    const seen = await loadUploadRecord(objectStore);
    const saved = seen.documents.find((document) => document.id === upload.id);
    if (sameDocumentIds(seen.documents, documents) && saved?.text === upload.text) {
      return { documents: seen.documents };
    }
  }
  throw new Error('upload conflict');
}

async function commitUpload(objectStore, upload) {
  for (let attempt = 0; attempt < UPLOAD_ATTEMPTS; attempt += 1) {
    const current = await loadUploadRecord(objectStore);
    if (current.documents.some((document) => document.id === upload.id)) {
      return { documents: current.documents };
    }
    const documents = appendUpload(current.documents, upload);
    const record = { generation: randomUUID(), documents };
    const stored = JSON.stringify(record);
    if (utf8ByteLength(stored) > OBJECT_STORE_LIMIT) {
      return { rejected: 'object_too_large' };
    }
    await objectStore.put(WIKI_UPLOADS_KEY, stored);
    const seen = await loadUploadRecord(objectStore);
    if (sameDocumentIds(seen.documents, documents)) {
      return { documents: seen.documents };
    }
  }
  throw new Error('upload conflict');
}

async function removeUpload(objectStore, id) {
  for (let attempt = 0; attempt < UPLOAD_ATTEMPTS; attempt += 1) {
    const current = await loadUploadRecord(objectStore);
    if (!current.documents.some((document) => document.id === id)) {
      return;
    }
    const documents = current.documents.filter((document) => document.id !== id);
    const record = { generation: randomUUID(), documents };
    await objectStore.put(WIKI_UPLOADS_KEY, JSON.stringify(record));
    const seen = await loadUploadRecord(objectStore);
    if (!seen.documents.some((document) => document.id === id) && sameDocumentIds(seen.documents, documents)) {
      return;
    }
  }
  throw new Error('upload conflict');
}

function sameDocumentIds(documents, expected) {
  const present = new Set(documents.map((document) => document.id));
  return expected.every((document) => present.has(document.id));
}

async function markUploadStatus(objectStore, ids, status) {
  const wanted = new Set(ids.filter(Boolean));
  if (wanted.size === 0 || typeof objectStore?.put !== 'function') {
    return;
  }
  for (let attempt = 0; attempt < UPLOAD_ATTEMPTS; attempt += 1) {
    const current = await loadUploadRecord(objectStore);
    const documents = current.documents.map((document) =>
      wanted.has(document.id) ? { ...document, status } : document,
    );
    const record = { generation: randomUUID(), documents };
    await objectStore.put(WIKI_UPLOADS_KEY, JSON.stringify(record));
    const seen = await loadUploadRecord(objectStore);
    const covered = sameDocumentIds(seen.documents, documents);
    const updated = [...wanted].every((id) => {
      const document = seen.documents.find((item) => item.id === id);
      return !document || document.status === status;
    });
    if (covered && updated) {
      return;
    }
  }
}

async function failUploadsStillWaiting(objectStore, ids) {
  const corpus = await loadCorpus(objectStore);
  const present = new Set((corpus?.raw || []).map((document) => document.id));
  await markUploadStatus(
    objectStore,
    ids.filter((id) => !present.has(id)),
    'failed',
  );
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

async function gatherWikiDocuments(context, { problemStore, objectStore }) {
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
  return [
    ...documentsFromProblems(problems),
    ...documentsFromPublishedKnowledge(problems),
    ...documentsFromRecordedChanges(problems),
    ...(await loadUploads(objectStore)),
  ];
}

function sourcesReadyToCompile(documents, previousRaw = []) {
  const previousById = new Map((previousRaw || []).filter((item) => item?.id).map((item) => [item.id, item]));
  return documents.flatMap((document) => {
    if (!isQueuedUpload(document)) {
      return [document];
    }
    if (document.status === 'processing') {
      return [document];
    }
    const previous = previousById.get(document.id);
    return previous ? [previous] : [];
  });
}

function isQueuedUpload(document) {
  return DELETABLE_SOURCES.has(document?.source) || Boolean(document?.status);
}

function savedDocumentChanged(upload, existing) {
  if (!existing) {
    return true;
  }
  return String(existing.text || '') !== String(upload.text || '') || String(existing.title || '') !== String(upload.title || '');
}

async function withPendingUploads(view, objectStore) {
  const uploads = await loadUploads(objectStore);
  const corpus = await loadCorpus(objectStore);
  const rawById = new Map((corpus?.raw || []).filter((item) => item?.id).map((item) => [item.id, item]));
  const pending = uploads
    .filter((document) => document?.id && savedDocumentChanged(document, rawById.get(document.id)))
    .map((document) => ({
      id: document.id,
      title: document.title || document.id,
      source: document.source || '',
      locator: document.locator || document.id,
      excerpt: String(document.text || '').replace(/\s+/g, ' ').slice(0, 240),
      objectKey: rawObjectKey(document),
      pending: true,
      status: document.status === 'failed' || document.status === 'processing' ? document.status : 'saved',
    }));
  if (pending.length === 0) {
    return { ...view, savedDocuments: [] };
  }
  return {
    ...view,
    savedDocuments: pending,
    ingestPending: pending.some((document) => document.status === 'processing'),
  };
}

async function withLintSchedule(view, dependencies, corpus) {
  const record = await loadLintRecord(dependencies?.objectStore);
  const stale = Boolean(record.lastAt && corpus?.revision && record.corpusRevision !== corpus.revision);
  return {
    ...view,
    engine: {
      ...(view.engine || {}),
      lint: {
        broken: view.engine?.lint?.broken ?? 0,
        orphans: view.engine?.lint?.orphans ?? 0,
        dangling: view.engine?.lint?.dangling ?? 0,
        findings: visibleFindings(view, record.findings).slice(0, 5),
      },
    },
    lintSchedule: {
      hour: record.hour,
      lastAt: record.lastAt,
      lastTrigger: record.lastTrigger,
      stale,
    },
  };
}

function visibleFindings(view, findings) {
  const ids = new Set((view?.updates || []).map((item) => item.pageId).filter(Boolean));
  if (ids.size === 0) {
    return [];
  }
  return (findings || [])
    .map((finding) => ({
      ...finding,
      pageIds: (finding.pageIds || []).filter((pageId) => ids.has(pageId)),
    }))
    .filter((finding) => finding.pageIds.length > 0 && finding.note);
}

async function storeLintRun({ objectStore, model, corpus, now, trigger, scheduledDate }) {
  const at = now();
  const report = await auditWiki(corpus, model);
  const latest = await loadLintRecord(objectStore);
  await saveLintRecord(objectStore, {
    ...latest,
    lastAt: at,
    lastDate: utcClock(at).date,
    lastTrigger: trigger,
    ...(scheduledDate ? { lastScheduledDate: scheduledDate } : {}),
    corpusRevision: corpus?.revision || null,
    findings: report.findings,
  });
  if (typeof objectStore?.put === 'function') {
    await objectStore.put(
      LINT_REPORT_KEY,
      lintReport({ ...corpus, lint: { ...(corpus.lint || {}), findings: report.findings } }),
      'text/markdown',
    );
  }
}

function emptyLintRecord() {
  return {
    hour: DEFAULT_LINT_HOUR,
    lastAt: null,
    lastDate: null,
    lastScheduledDate: null,
    lastTrigger: null,
    corpusRevision: null,
    findings: [],
  };
}

function lintHour(value) {
  const hour = Number(value);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    return null;
  }
  return hour;
}

export function utcClock(iso) {
  const date = new Date(iso);
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return {
    hour: date.getUTCHours(),
    date: `${date.getUTCFullYear()}-${month}-${day}`,
  };
}

async function loadLintRecord(objectStore) {
  const stored = await readJsonObject(objectStore, WIKI_LINT_KEY);
  const hour = lintHour(stored?.hour);
  return {
    ...emptyLintRecord(),
    ...(stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}),
    hour: hour == null ? DEFAULT_LINT_HOUR : hour,
    findings: Array.isArray(stored?.findings) ? stored.findings : [],
  };
}

async function saveLintRecord(objectStore, record) {
  if (typeof objectStore?.put !== 'function') {
    return;
  }
  await objectStore.put(WIKI_LINT_KEY, JSON.stringify(record));
}

async function loadCorpus(objectStore) {
  return readJsonObject(objectStore, WIKI_CORPUS_KEY);
}

async function loadUploads(objectStore) {
  return (await loadUploadRecord(objectStore)).documents;
}

async function loadUploadRecord(objectStore) {
  const stored = await readJsonObject(objectStore, WIKI_UPLOADS_KEY);
  if (Array.isArray(stored)) {
    return { generation: '', documents: stored };
  }
  if (stored && Array.isArray(stored.documents)) {
    return { generation: String(stored.generation || ''), documents: stored.documents };
  }
  return { generation: '', documents: [] };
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

async function readWorkspace(context, { now, jira, objectStore }) {
  const at = now();
  const decision = authorize(context, 'jsm.queue');
  if (!decision.allowed) {
    return emptyWorkspace(decision.reason, at, decision);
  }
  if (typeof jira?.count !== 'function' || (typeof jira?.search !== 'function' && typeof jira?.searchPage !== 'function')) {
    throw new Error('jira reader is not configured');
  }
  try {
    const projectKeys = (await loadGovernance(objectStore)).projectKeys;
    if (projectKeys.length === 0) {
      return emptyWorkspace('projects_not_configured', at, {
        allowed: false,
        reason: 'projects_not_configured',
      });
    }
    const body = await loadLiveWorkspace(jira, projectKeys);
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

async function readTicket(context, payload, { now, jira, problemStore, objectStore }) {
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

  const projectKeys = (await loadGovernance(objectStore)).projectKeys;
  const similar = await collectedSearch({
    allowed: similarDecision.allowed,
    reason: similarDecision.reason,
    query: similarJql(issue.key, issue.summary, issue.description, projectKeys),
    read: (query) => jira.search(query, 5),
    action: 'read_similar_tickets',
    at,
  });
  const bugs = await collectedSearch({
    allowed: similarDecision.allowed,
    reason: similarDecision.reason,
    query: bugJql(issue.summary, issue.description),
    read: (query) => jira.search(query, 5),
    action: 'read_bugs',
    at,
  });
  const incidents = await collectedSearch({
    allowed: similarDecision.allowed,
    reason: similarDecision.reason,
    query: incidentJql(issue.summary, issue.description, projectKeys),
    read: (query) => jira.search(query, 5),
    action: 'read_incidents',
    at,
  });
  const pages = await collectedSearch({
    allowed: confluenceDecision.allowed,
    reason: confluenceDecision.reason,
    query: confluenceCql(issue.summary, issue.description),
    read: (query) => jira.confluence(query, 5),
    action: 'read_confluence',
    at,
  });
  const comments = typeof jira.comments === 'function' ? await jira.comments(issue.key).catch(() => []) : [];
  const sla = typeof jira.sla === 'function' ? await jira.sla(issue.key).catch(() => null) : null;
  const ticket = buildLiveTicket({
    issue,
    similar: similar.items,
    bugs: bugs.items,
    incidents: incidents.items,
    pages: pages.items,
    comments,
    sla,
  });
  const problemId = await linkedProblemId(problemStore, issue.key);
  if (problemId) {
    ticket.ticket.problemId = problemId;
  } else {
    const candidateProblemId = await matchingOpenProblem(problemStore, issue);
    if (candidateProblemId) {
      ticket.ticket.candidateProblemId = candidateProblemId;
    }
  }
  return stamped(hideCodeChanges(ticket), { kind: 'jsm' }, [
    auditRecord({ action: 'read_ticket', decision: { allowed: true }, at }),
    similar.audit,
    bugs.audit,
    incidents.audit,
    pages.audit,
  ]);
}

async function linkedProblemId(problemStore, ticketKey) {
  if (typeof problemStore?.list !== 'function') {
    return null;
  }
  const problems = await problemStore.list();
  const matches = problems.filter((item) => (item.tickets || []).includes(ticketKey));
  const linked = matches.find((item) => item.id !== `PRB-${ticketKey}`);
  return (linked || matches[0])?.id || null;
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
  const projectKeys = (await loadGovernance(objectStore)).projectKeys;
  if (projectKeys.length === 0) {
    return emptyIncident('projects_not_configured');
  }
  let facts;
  try {
    facts = await loadQueueFacts(jira, projectKeys);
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

async function readCustomer(context, payload, { jira, problemStore, objectStore }) {
  const customerId = payload?.customerId || '';
  const decision = authorize(context, 'jsm.queue');
  if (!decision.allowed) {
    return unavailable(decision.reason, { customerId, customers: [] });
  }
  const projectKeys = (await loadGovernance(objectStore)).projectKeys;
  if (projectKeys.length === 0) {
    return unavailable('projects_not_configured', { customerId, customers: [] });
  }
  const facts = await requireQueue(jira, projectKeys);
  const problems = await requireProblems(problemStore);
  const breachedKeys = await breachedTicketKeys(jira, projectKeys);
  const organizations = organizationsFromIssues(facts.issues);
  if (organizations.length > 0) {
    return customerGroup(organizations, customerId, problems, 'customer.segmentOrganization', breachedKeys);
  }
  const reporters = reportersFromIssues(facts.issues);
  if (reporters.length > 0) {
    return customerGroup(reporters, customerId, problems, 'customer.segmentReporter', breachedKeys);
  }
  return {
    found: false,
    reason: 'no_organization',
    customerId,
    customers: [],
    source: { kind: 'jsm' },
  };
}

async function breachedTicketKeys(jira, projectKeys) {
  const jql = slaJql(projectKeys);
  if (!jql) {
    return new Set();
  }
  try {
    const issues = await jira.search(jql, JIRA_SEARCH_MAX_RESULTS);
    return new Set((issues || []).map((item) => item.key).filter(Boolean));
  } catch (error) {
    if (error?.status === 400) {
      return null;
    }
    throw error;
  }
}

function customerGroup(groups, customerId, problems, segment, breachedKeys) {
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
  const high = match.issues.filter((item) => isHighPriority(item.priority)).length;
  return customerFromFacts({
    customerId: match.id,
    name: match.name,
    segment,
    open: match.issues.length,
    high,
    unassigned: null,
    sla: breachedKeys ? match.issues.filter((item) => breachedKeys.has(item.key)).length : null,
    issues: match.issues,
    problems: problems.filter((item) => (item.tickets || []).some((key) => keys.has(key))),
  });
}

async function loadGovernance(objectStore) {
  return governanceFrom(await readJsonObject(objectStore, GOVERNANCE_KEY), governanceDefaults);
}

async function saveGovernance(request, { objectStore }) {
  const decision = authorize(request?.context, 'jsm.queue');
  if (!decision.allowed) {
    return { found: false, reason: decision.reason, source: { kind: 'unavailable', reason: decision.reason } };
  }
  if (typeof objectStore?.put !== 'function') {
    throw new Error('object store is not configured');
  }
  const current = await loadGovernance(objectStore);
  const governance = governanceFrom({ ...current, ...(request?.payload || {}) }, governanceDefaults);
  await objectStore.put(GOVERNANCE_KEY, JSON.stringify(governance));
  return { found: true, governance };
}

async function purgeDerivedReports(request, { objectStore, now }) {
  const decision = authorize(request?.context, 'jsm.queue');
  if (!decision.allowed) {
    return { found: false, reason: decision.reason, source: { kind: 'unavailable', reason: decision.reason } };
  }
  const governance = await loadGovernance(objectStore);
  const record = await loadLintRecord(objectStore);
  const clock = typeof now === 'function' ? now() : now;
  if (!derivedReportExpired(record.lastAt, governance.retentionDays, clock)) {
    return { found: true, deleted: 0, governance };
  }
  if (typeof objectStore?.delete === 'function') {
    await objectStore.delete(LINT_REPORT_KEY);
  }
  await saveLintRecord(objectStore, { ...record, lastAt: null, findings: [] });
  return { found: true, deleted: 1, governance };
}

async function mergeProblemRecords(request, { problemStore, objectStore }) {
  const decision = authorize(request?.context, 'jsm.queue');
  if (!decision.allowed) {
    return { found: false, reason: decision.reason, source: { kind: 'unavailable', reason: decision.reason } };
  }
  if (!problemStore) {
    throw new Error('problem store is not configured');
  }
  const problemId = request?.payload?.problemId;
  const sourceId = request?.payload?.sourceProblemId;
  const target = problemId ? await problemStore.read(problemId) : null;
  const source = sourceId ? await problemStore.read(sourceId) : null;
  if (!target || !source) {
    return { found: false, problemId: problemId || sourceId, source: { kind: 'sql' } };
  }
  const merged = mergeProblems(target, source, { reason: request.payload.reason });
  await finishProblemWrite(problemStore, objectStore, merged.target);
  await finishProblemWrite(problemStore, objectStore, merged.source);
  return toResolution(merged.target);
}

async function splitProblemRecord(request, { problemStore, objectStore }) {
  const decision = authorize(request?.context, 'jsm.queue');
  if (!decision.allowed) {
    return { found: false, reason: decision.reason, source: { kind: 'unavailable', reason: decision.reason } };
  }
  if (!problemStore) {
    throw new Error('problem store is not configured');
  }
  const existing = request?.payload?.problemId ? await problemStore.read(request.payload.problemId) : null;
  if (!existing) {
    return { found: false, problemId: request?.payload?.problemId, source: { kind: 'sql' } };
  }
  const split = splitProblem(existing, {
    problemId: request.payload?.newProblemId,
    ticketKeys: request.payload?.ticketKeys,
    summary: request.payload?.summary,
  });
  await finishProblemWrite(problemStore, objectStore, split.created);
  await finishProblemWrite(problemStore, objectStore, split.remaining);
  return toResolution(split.remaining);
}

async function readAdmin(context, { model, embedder, vectorIndex, objectStore, jira } = {}) {
  const installed = Boolean(context?.installContext || context?.installation || context?.cloudId);
  const governance = await loadGovernance(objectStore);
  let projects = [];
  if (installed && typeof jira?.projects === 'function') {
    try {
      projects = await jira.projects();
    } catch (error) {
      if (!permissionDenied(error)) {
        throw error;
      }
    }
  }
  return {
    installed,
    compiler: typeof model?.complete === 'function' || typeof model?.ingest === 'function',
    embedder: typeof embedder?.embedMany === 'function',
    vectorIndex: Boolean(vectorIndex),
    governance,
    projects,
    connectors: [
      { id: 'jira', label: 'admin.jira', detail: installed ? 'admin.jiraReady' : 'admin.jiraMissing' },
      { id: 'confluence', label: 'admin.confluence', detail: 'admin.confluenceReady' },
      { id: 'bitbucket', label: 'admin.bitbucket', detail: 'admin.bitbucketBlocked' },
    ],
  };
}

async function readReport(context, { jira, problemStore, objectStore }) {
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
  const projectKeys = (await loadGovernance(objectStore)).projectKeys;
  if (projectKeys.length === 0) {
    return {
      found: false,
      reason: 'projects_not_configured',
      source: { kind: 'unavailable', reason: 'projects_not_configured' },
      metrics: [],
      findings: [],
      problemStatuses: [],
      knowledgeStatuses: [],
    };
  }
  const facts = await requireQueue(jira, projectKeys);
  const problems = await requireProblems(problemStore);
  return managementFromFacts({ ...facts, problems });
}

async function requireQueue(jira, projectKeys) {
  if (typeof jira?.count !== 'function' || typeof jira?.search !== 'function') {
    throw new Error('jira reader is not configured');
  }
  return loadQueueFacts(jira, projectKeys);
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
    if (!decision.allowed) {
      return unavailable(decision.reason, { problemId });
    }
    const problems = await requireProblems(problemStore);
    return {
      found: false,
      reason: 'problem_id_required',
      source: { kind: 'sql' },
      problems: problems
        .map((item) => ({
          id: item.id,
          summary: item.summary || item.id,
          status: item.status || '',
        }))
        .sort((left, right) => String(left.id).localeCompare(String(right.id))),
    };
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

async function readTimeline(context, payload, { problemStore }) {
  const resolution = await readProblem(context, payload, { problemStore });
  if (!resolution.found) {
    return { ...resolution, timeline: [] };
  }
  const tasks = resolution.problem.tasks || [];
  const audit = resolution.problem.audit || [];
  return {
    found: true,
    problemId: resolution.problem.id,
    source: resolution.source,
    timeline: audit.map((item) => ({
      id: item.id,
      action: item.action,
      summary: item.summary,
      taskId: item.taskId,
      task: tasks.find((task) => task.id === item.taskId) || null,
    })),
  };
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

async function deleteProblem(request, { problemStore, objectStore, enqueueIngest }) {
  const decision = authorize(request?.context, 'jsm.queue');
  if (!decision.allowed) {
    return { found: false, reason: decision.reason, source: { kind: 'unavailable', reason: decision.reason } };
  }
  const problemId = String(request?.payload?.problemId || '').trim();
  if (!problemId) {
    throw new Error('problem id is required');
  }
  if (typeof problemStore?.delete !== 'function') {
    throw new Error('problem store is not configured');
  }
  const existing = await problemStore.read(problemId);
  if (!existing) {
    return { found: false, problemId, deleted: false, source: { kind: 'sql' } };
  }
  await problemStore.delete(problemId);
  if (typeof objectStore?.delete === 'function') {
    await objectStore.delete(indexObjectKey('vector', problemId));
    await objectStore.delete(indexObjectKey('graph', problemId));
  }
  if (typeof enqueueIngest === 'function') {
    await enqueueIngest('delete');
  }
  return { found: true, problemId, deleted: true, source: { kind: 'sql' } };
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
    return confirmHypothesis(existing, { ...payload, confirmedAt: payload.confirmedAt || now() });
  }
  if (kind === 'reject') {
    return rejectHypothesis(existing, payload);
  }
  if (kind === 'cause') {
    return confirmCause(existing, payload);
  }
  if (kind === 'relationship') {
    return recordRelationship(existing, payload);
  }
  if (kind === 'cancel-task') {
    return cancelInvestigationTask(existing, payload);
  }
  if (kind === 'pause') {
    return pauseInvestigation(existing);
  }
  if (kind === 'resume') {
    return resumeInvestigation(existing);
  }
  if (kind === 'cancel-investigation') {
    return cancelInvestigation(existing);
  }
  if (kind === 'replan') {
    return replanInvestigation(existing);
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
  if (kind === 'close') {
    return closeProblem(existing);
  }
  return submitReview(existing);
}

async function changeAction(request, problemStore, objectStore, stage, actionWriter, jira, dependencies = {}) {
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
  const publishedBefore = new Set(
    (existing.knowledge || []).filter((item) => item.status === 'Published').map((item) => item.id),
  );
  const staged = stage(existing, request.payload);
  const next = staged.execute ? await performAction(staged, actionWriter) : staged.state;
  const saved = await finishProblemWrite(problemStore, objectStore, next);
  const publishedNow = (saved.problem.knowledge || []).filter(
    (item) => item.status === 'Published' && !publishedBefore.has(item.id),
  );
  if (publishedNow.length === 0 || typeof objectStore?.put !== 'function') {
    return saved;
  }
  try {
    const compiled = await runCompile(request.context, dependencies, { live: false, trigger: 'publish' });
    if (!compiled.corpus) {
      throw new Error('published knowledge was not indexed');
    }
    return saved;
  } catch {
    let reverted = next;
    for (const item of publishedNow) {
      reverted = revertPublication(reverted, item.id);
    }
    return finishProblemWrite(problemStore, objectStore, reverted);
  }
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

