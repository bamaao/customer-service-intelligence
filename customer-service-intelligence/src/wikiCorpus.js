import { createHash } from 'node:crypto';
import { getDocumentProxy } from 'unpdf';
import { OPS } from 'unpdf/pdfjs';
import { acceptFindings, applyIngest, ingestDocument, structuralLint } from './wikiAgent.js';
import { rawObjectKey } from './knowledgeFiles.js';
import { vectorPointId } from './vectorize.js';
import { indexedText, indexTokens } from './wikiIndex.js';

const K1 = 1.2;
const B = 0.75;
const RRF_K = 60;
const RELATION_TYPES = new Set(['reported_as', 'correlation', 'references']);
const EVIDENCE_ENTITY = {
  bug: 'bug',
  incident: 'incident',
  pull_request: 'pull_request',
  knowledge: 'knowledge',
};
const ONTOLOGY_TYPES = [
  'customer',
  'product',
  'version',
  'service',
  'component',
  'problem',
  'symptom',
  'ticket',
  'incident',
  'bug',
  'change',
  'pull_request',
  'commit',
  'runbook',
  'resolution',
  'evidence',
  'error_code',
  'project',
  'knowledge',
];
const RETIRED = new Set(['knowledge.pageStale', 'knowledge.pageSuperseded', 'knowledge.pageArchived']);
const EXTERNAL_KINDS = new Set(['monitor', 'log', 'external']);
const LIVE_SOURCES = new Set(['jira', 'confluence', 'bitbucket']);
const CONCEPT_PATTERNS = [
  ['product', /(?:产品|Product)\s*[:：]\s*([^\s，。,;；]+)/giu],
  ['service', /(?:服务|Service)\s*[:：]\s*([^\s，。,;；]+)/giu],
  ['component', /(?:组件|Component)\s*[:：]\s*([^\s，。,;；]+)/giu],
  ['symptom', /(?:症状|Symptom)\s*[:：]\s*([^\s，。,;；]+)/giu],
  ['runbook', /(?:手册|Runbook)\s*[:：]\s*([^\s，。,;；]+)/giu],
  ['resolution', /(?:解决方案|Resolution)\s*[:：]\s*([^\s，。,;；]+)/giu],
  ['change', /(?:变更|Change)\s*[:：]\s*([^\s，。,;；]+)/giu],
  ['commit', /(?:提交|Commit)\s*[:：]\s*([0-9a-f]{7,40})/giu],
];

export function documentsFromPublishedKnowledge(problems = []) {
  const documents = [];
  for (const problem of problems || []) {
    for (const item of problem?.knowledge || []) {
      const body = String(item?.body || '').trim();
      if (item?.status !== 'Published' || !item?.id || !body) {
        continue;
      }
      documents.push({
        id: `${problem.id}-${item.id}`,
        source: 'published_knowledge',
        title: item.title || item.id,
        text: body,
        locator: `${problem.id}:${item.id}`,
      });
    }
  }
  return documents;
}

export function documentsFromProblems(problems = []) {
  return problems
    .filter((problem) => problem?.id)
    .map((problem) => ({
      id: problem.id,
      source: 'problem',
      title: problem.summary || problem.id,
      text: [
        problem.summary || '',
        ...(problem.tickets || []),
        ...(problem.evidence || []).map((item) => `${item.sourceObjectId || item.id || ''} ${item.summary || ''}`),
        ...(problem.hypotheses || []).map(
          (item) => `${item.status || 'unconfirmed'} ${item.title || ''} ${item.confirmer || ''} ${item.confirmationBasis || ''}`,
        ),
        ...(problem.knowledge || []).map((item) => `${item.title || ''} ${item.status || ''}`),
      ]
        .join('\n')
        .trim(),
      locator: problem.id,
      evidence: problem.evidence || [],
      hypotheses: problem.hypotheses || [],
      relationships: problem.relationships || [],
      typedEntities: organizationEntity(problem),
    }));
}

const RECORDED_CHANGES = new Set(['pull_request', 'commit', 'deployment']);

export function documentsFromRecordedChanges(problems = []) {
  const seen = new Set();
  const documents = [];
  for (const problem of problems) {
    for (const item of problem?.evidence || []) {
      if (!RECORDED_CHANGES.has(item?.evidenceType) || !item.sourceObjectId || seen.has(item.sourceObjectId)) {
        continue;
      }
      seen.add(item.sourceObjectId);
      const prefix = item.evidenceType === 'pull_request' ? 'pr' : item.evidenceType;
      const safe = String(item.sourceObjectId).replace(/[^A-Za-z0-9._-]+/g, '-');
      documents.push({
        id: `${prefix}-${safe}`,
        source: 'bitbucket',
        changeKind: item.evidenceType,
        title: item.sourceObjectId,
        text: `${item.sourceObjectId}\n${item.summary || ''}`,
        locator: `bitbucket:${item.sourceObjectId}`,
        origin: 'recorded_evidence',
      });
    }
  }
  return documents;
}

export function withStaleLiveDocuments(previousRaw = [], fresh = []) {
  const ids = new Set(fresh.map((document) => document.id));
  const stale = previousRaw
    .filter((document) => LIVE_SOURCES.has(document.source) && !ids.has(document.id))
    .map((document) => ({ ...document, stale: true }));
  return [...fresh, ...stale];
}

export function mergeScheduledSources(previousRaw = [], fresh = []) {
  const ids = new Set(fresh.map((document) => document.id));
  const kept = previousRaw.filter((document) => LIVE_SOURCES.has(document.source) && !ids.has(document.id));
  return [...fresh, ...kept];
}

export function normalizeUpload({ title, text, at }) {
  return normalizeSourceDocument({ kind: 'upload', title, text, at });
}

export function normalizeTextDocument({ title, text, at }) {
  return normalizeSourceDocument({ kind: 'text', title, text, at });
}

export function normalizeConfluenceDocument({ id, title, text, url, at }) {
  const pageId = String(id ?? '').trim();
  const titleText = String(title ?? '').trim();
  const body = String(text ?? '').trim();
  if (!pageId || !titleText || !body) {
    throw uploadError('confluence page requires an id, title, and text', 'confluence_required');
  }
  return {
    id: `confluence-${pageId}`,
    source: 'confluence',
    title: titleText,
    text: body,
    locator: String(url || '').trim() || `confluence:${pageId}`,
    confluenceId: pageId,
    uploadedAt: String(at ?? ''),
    status: 'saved',
  };
}

export function normalizeExternalDocument({ kind, title, text, at }) {
  if (!EXTERNAL_KINDS.has(kind)) {
    throw uploadError('external source kind is not supported', 'upload_kind');
  }
  return normalizeSourceDocument({ kind, title, text, at });
}

export function documentsFromRepositoryChanges(issueKey, changes = {}) {
  const documents = [];
  const add = (kind, item) => {
    if (!item?.sourceObjectId) {
      return;
    }
    documents.push({
      id: `bb-${kind}-${slug(item.sourceObjectId)}`,
      source: 'bitbucket',
      changeKind: kind,
      origin: 'repository',
      repositoryId: item.sourceObjectId,
      title: item.summary || item.sourceObjectId,
      text: [issueKey, item.sourceObjectId, item.summary || ''].filter(Boolean).join('\n'),
      locator: `bitbucket:${item.sourceObjectId}`,
    });
  };
  for (const item of changes.pullRequests || []) {
    add('pull_request', item);
  }
  for (const item of changes.commits || []) {
    add('commit', item);
  }
  for (const item of changes.deployments || []) {
    add('deployment', item);
  }
  return documents;
}

export async function uploadFromFile(file, at, kind = 'upload') {
  const name = String(file?.name ?? '');
  const type = String(file?.type ?? '');
  const pdf = type === 'application/pdf' || /\.pdf$/i.test(name);
  const body = pdf ? await pdfText(fileBytes(file?.data)) : decodeFileData(file?.data).trim();
  if (!pdf && !(type.startsWith('text/') || /\.(txt|md|csv|log)$/i.test(name))) {
    throw uploadError('upload file must be text', 'upload_file_type');
  }
  if (!body) {
    throw uploadError(pdf ? 'pdf_unreadable' : 'upload requires a title and text', pdf ? 'pdf_unreadable' : 'upload_required');
  }
  const title = name.replace(/\.[^.]+$/, '') || name;
  return uploadDocument(title, body, at, kind);
}

export function appendUpload(existing, upload) {
  const list = Array.isArray(existing) ? existing : [];
  if (list.some((item) => item.id === upload.id)) {
    return list;
  }
  return [...list, upload];
}

export async function compileCorpus(documents = [], { model, embedder, vectorIndex, previous, at = '' } = {}) {
  const useIngest = typeof model?.ingest === 'function';
  const hashes = Object.fromEntries(documents.map((document) => [document.id, documentHash(document)]));
  const changedIds = new Set(
    documents.filter((document) => previous?.hashes?.[document.id] !== hashes[document.id]).map((document) => document.id),
  );
  const raw = documents.map((document) => ({
    id: document.id,
    source: document.source,
    title: document.title,
    text: document.text || '',
    locator: document.locator || document.id,
    access: documentAccess(document),
    ...(document.confluenceId ? { confluenceId: String(document.confluenceId) } : {}),
    ...(document.origin ? { origin: document.origin } : {}),
    ...(document.repositoryId ? { repositoryId: document.repositoryId } : {}),
    ...(document.uploadedAt ? { uploadedAt: document.uploadedAt } : {}),
    ...(document.stale ? { stale: true } : {}),
  }));
  const pages = new Map();
  for (const document of documents) {
    const sourceId = `sources/${document.id}`;
    const locator = document.locator || document.id;
    const access = documentAccess(document);
    const tags = sourceTags(document);
    if (document.stale) {
      pages.set(sourceId, {
        pageId: sourceId,
        title: document.title || document.id,
        status: 'knowledge.pageStale',
        sourceRefs: [locator],
        sourceDocumentId: document.id,
        access,
        tags,
        links: [],
        relations: [],
        body: document.text || document.title || '',
      });
      continue;
    }
    const evidenceTypes = new Map(
      (document.evidence || [])
        .filter((item) => item.sourceObjectId && item.evidenceType)
        .map((item) => [item.sourceObjectId, item.evidenceType]),
    );
    const refs = dedupeRefs([
      ...extractRefs(`${document.title || ''}\n${document.text || ''}`, document.id, evidenceTypes),
      ...conceptRefs(`${document.title || ''}\n${document.text || ''}`),
      ...typedRefs(document.typedEntities || []),
      ...relationshipRefs(document.relationships || []),
    ]);
    const links = refs.map((ref) => ref.pageId);
    const relations = [...refs.map((ref) => ({ type: ref.relation || 'mentions', target: ref.pageId }))];
    pages.set(sourceId, {
      pageId: sourceId,
      title: document.title || document.id,
      status: 'knowledge.pageActive',
      sourceRefs: [locator],
      sourceDocumentId: document.id,
      access,
      tags,
      links,
      relations,
      body: [`${document.text || document.title || ''}`, '', linkLine(links)].filter(Boolean).join('\n'),
    });
    for (const ref of refs) {
      rememberEntity(pages, ref, sourceId, locator, access);
    }
    for (const claim of claimPages(document, sourceId, links, locator, access)) {
      pages.set(claim.pageId, claim);
    }
    if (document.source === 'problem') {
      const synthesisId = `syntheses/${document.id}`;
      const distilled =
        useIngest || !changedIds.has(document.id) ? null : await distillSynthesis(model, document);
      pages.set(synthesisId, {
        pageId: synthesisId,
        title: document.title || document.id,
        status: 'knowledge.pageActive',
        sourceRefs: [locator],
        sourceDocumentId: document.id,
        access,
        tags: ['synthesis', 'problem'],
        links: [sourceId, ...links],
        relations: [{ type: 'evidenced_by', target: sourceId }],
        distillation: distilled ? 'model' : 'rules',
        body: distilled
          ? `${distilled}\n\n${linkLine([sourceId, ...links])}`
          : synthesisBody(document, sourceId, links),
      });
    }
  }
  let ingestLog = [];
  if (useIngest) {
    for (const document of documents) {
      if (!changedIds.has(document.id) || document.stale) {
        continue;
      }
      try {
        const proposal = await model.ingest({
          document: ingestDocument(document),
          related: await relatedWikiPages(document, pages),
        });
        ingestLog.push(...applyIngest(pages, [document], proposal));
      } catch {
        continue;
      }
    }
  }
  restoreUnchangedModelPages(pages, documents, previous, hashes);
  const lifecycleLog = applyLifecycle(pages, previous?.pages, at);
  const pageList = [...pages.values()];
  await embedPages(pageList, embedder, previous?.pages);
  const useVectorStore = Boolean(vectorIndex && embedder?.model && vectorIndex.model === embedder.model);
  if (useVectorStore) {
    await syncVectorIndex(pageList, previous?.pages, vectorIndex);
  }
  const contentPages = pageList.filter((page) => !isCatalog(page.pageId));
  const compileLog = documents
    .filter((document) => changedIds.has(document.id) && !document.stale)
    .map((document) => ({ at, action: 'compile', documentId: document.id, pageId: `sources/${document.id}` }));
  const log = [...(previous?.log || []), ...compileLog, ...ingestLog, ...lifecycleLog];
  const listed = catalogPages(contentPages);
  const compiledPages = [...contentPages, indexPage(listed), logPage(log)];
  const dense = compiledPages.some((page) => page.vectorKind === 'dense');
  const structural = structuralLint({ raw, pages: compiledPages });
  return {
    raw,
    pages: compiledPages,
    hashes,
    log,
    compiler: {
      model: model?.id || null,
      ingest: compiledPages.some((page) => page.distillation === 'model') ? 'model' : 'rules',
    },
    lint: { structural, findings: [] },
    indexes: {
      bm25: true,
      tfidf: true,
      rerank: listed.length > 0,
      linkGraph: compiledPages.some((page) => page.links.length > 0),
      denseEmbedder: dense,
      ...(dense && embedder.model ? { denseModel: embedder.model } : {}),
      ...(useVectorStore && compiledPages.some((page) => page.vectorId) ? { vectorStore: 'vectorize' } : {}),
    },
  };
}

export async function auditWiki(corpus, model) {
  const pages = corpus?.pages || [];
  const structural = structuralLint({ raw: corpus?.raw || [], pages });
  if (typeof model?.audit !== 'function') {
    return { structural, findings: [] };
  }
  try {
    const proposal = await model.audit({
      pages: pages
        .filter((page) => page.status !== 'knowledge.pageStale' && !isCatalog(page.pageId))
        .slice(0, 6)
        .map((page) => ({
          pageId: page.pageId,
          title: page.title,
          status: page.status,
          body: String(page.body || '').slice(0, 800),
        })),
    });
    return { structural, findings: acceptFindings(pages, proposal) };
  } catch {
    return { structural, findings: [] };
  }
}

export function restrictCorpus(corpus, hiddenAccess = new Set()) {
  const accessHidden = (access = []) =>
    access.some((entry) => entry.scope !== 'installation' && hiddenAccess.has(`${entry.system}:${entry.id}`));
  const hiddenRaw = (corpus?.raw || []).filter((document) => accessHidden(document.access));
  const hiddenLocators = new Set(hiddenRaw.flatMap((document) => [document.locator, document.id].filter(Boolean)));
  const raw = (corpus?.raw || []).filter((document) => !accessHidden(document.access));
  const pages = (corpus?.pages || []).filter((page) => {
    if (isCatalog(page.pageId)) {
      return false;
    }
    if (accessHidden(page.access)) {
      return false;
    }
    if (!page.access?.length) {
      const refs = page.sourceRefs || [];
      if (refs.length > 0 && refs.every((ref) => hiddenLocators.has(ref))) {
        return false;
      }
    }
    return true;
  });
  const hiddenPageIds = new Set(
    (corpus?.pages || []).filter((page) => !isCatalog(page.pageId) && !pages.some((item) => item.pageId === page.pageId)).map((page) => page.pageId),
  );
  const hiddenRawIds = new Set(hiddenRaw.map((document) => document.id));
  const log = (corpus?.log || []).filter((entry) => !hiddenPageIds.has(entry.pageId) && !hiddenRawIds.has(entry.documentId));
  return {
    ...corpus,
    raw,
    log,
    pages: [...pages, indexPage(catalogPages(pages)), logPage(log)],
  };
}

export function accessForLocators(corpus, locators = []) {
  const byLocator = new Map();
  for (const document of corpus?.raw || []) {
    if (document?.locator) {
      byLocator.set(document.locator, document.access || []);
    }
    if (document?.id) {
      byLocator.set(document.id, document.access || []);
    }
  }
  return mergeAccess(locators.flatMap((locator) => byLocator.get(locator) || []));
}

export function rerankHits(query, hits = []) {
  const terms = indexTokens(query);
  return hits
    .map((hit, index) => ({ hit, index, bonus: rerankBonus(hit, terms) }))
    .sort(
      (left, right) =>
        right.bonus - left.bonus || (Number(right.hit.score) || 0) - (Number(left.hit.score) || 0) || left.index - right.index,
    )
    .map((item) => item.hit);
}

async function relatedWikiPages(document, pages) {
  const compiled = [...pages.values()].filter(
    (page) => page.sourceDocumentId !== document.id && !isCatalog(page.pageId) && !RETIRED.has(page.status),
  );
  const hits = await hybridSearch({ pages: compiled }, document.title || document.id, 5);
  return hits.flatMap((hit) => {
    const page = compiled.find((item) => item.pageId === hit.pageId);
    return page ? [{ pageId: page.pageId, title: page.title, body: page.body || '' }] : [];
  });
}

export async function hybridSearch(corpus, query, limitOrOptions = 5) {
  const options = typeof limitOrOptions === 'number' ? { limit: limitOrOptions } : { limit: 5, ...limitOrOptions };
  const terms = indexTokens(query);
  const pages = (corpus?.pages || []).filter((page) => !RETIRED.has(page.status) && !isCatalog(page.pageId));
  if (!pages.length || terms.length === 0) {
    return [];
  }
  let bm25;
  let linkRanking = null;
  if (options.wikiIndex) {
    const byId = new Map(pages.map((page) => [page.pageId, page]));
    const ranked = await options.wikiIndex.bm25(terms);
    bm25 = ranked
      .filter((item) => byId.has(item.pageId) && item.score > 0)
      .map((item) => ({ page: byId.get(item.pageId), score: item.score }));
    const edges = await options.wikiIndex.outgoing(bm25.map((item) => item.page.pageId));
    linkRanking = rankEdges(byId, bm25, edges);
  } else {
    bm25 = rankBm25(pages, terms);
    if (pages.some((page) => (page.links || []).length > 0)) {
      linkRanking = rankLinks(pages, bm25);
    }
  }
  const rankings = options.wikiIndex ? [bm25] : [bm25, rankTfidf(pages, terms)];
  if (linkRanking?.length) {
    rankings.push(linkRanking);
  }
  if (corpus?.indexes?.vectorStore === 'vectorize' && options.vectorIndex && denseCompatible(corpus, options.embedder)) {
    const queryVector = asVector((await denseVectors(options.embedder, [{ role: 'query', text: query }]))[0]);
    if (queryVector) {
      const matches = await options.vectorIndex.query(queryVector, {
        topK: Math.min(50, Math.max(options.limit || 5, 20)),
      });
      rankings.push(rankVectorMatches(pages, matches));
    }
  } else if (denseCompatible(corpus, options.embedder)) {
    const queryVector = asVector((await denseVectors(options.embedder, [{ role: 'query', text: query }]))[0]);
    if (queryVector) {
      rankings.push(rankDense(pages, queryVector));
    }
  }
  const fused = fuseRanks(rankings);
  return rerankHits(
    query,
    fused.slice(0, options.limit).map((item) => toHit(item.page, item.score, item.section)),
  );
}

export function graphHits(corpus, pageIds = []) {
  const byId = new Map((corpus?.pages || []).map((page) => [page.pageId, page]));
  return pageIds.map((pageId) => byId.get(pageId)).filter(Boolean).map((page) => toHit(page, null));
}

export function expandLinks(corpus, pageId, hops = 1) {
  const maxHops = Math.min(Math.max(Number(hops) || 1, 1), 2);
  const byId = new Map((corpus?.pages || []).map((page) => [page.pageId, page]));
  const seen = new Set([pageId]);
  let frontier = [pageId];
  const found = [];
  for (let hop = 0; hop < maxHops; hop += 1) {
    const next = [];
    for (const id of frontier) {
      for (const link of byId.get(id)?.links || []) {
        if (seen.has(link)) {
          continue;
        }
        seen.add(link);
        next.push(link);
        if (byId.has(link)) {
          found.push(byId.get(link));
        }
      }
    }
    frontier = next;
  }
  return found.map((page) => toHit(page, null));
}

export function readWikiPage(corpus, pageId, sections) {
  const page = (corpus?.pages || []).find((item) => item.pageId === pageId) || null;
  if (!page || !Array.isArray(sections) || sections.length === 0) {
    return page;
  }
  return { ...page, body: sectionText(page.body, sections) };
}

export function inspectRaw(corpus, locator) {
  const rawLocator = String(locator || '');
  const lineMatch = rawLocator.match(/^(.*)#L(\d+)$/);
  const key = lineMatch ? lineMatch[1] : rawLocator;
  const found = (corpus?.raw || []).find((item) => item.id === key || item.locator === key) || null;
  if (!found || !lineMatch) {
    return found;
  }
  const line = String(found.text || '').split(/\r?\n/)[Number(lineMatch[2]) - 1];
  return line == null ? null : { ...found, locator: rawLocator, text: line };
}

function sectionText(body, sections) {
  const wanted = new Set(sections.map((item) => String(item).replace(/^##\s*/, '').trim()).filter(Boolean));
  const chunks = String(body || '').split(/^## /m);
  const kept = chunks.filter((chunk, index) => {
    if (index === 0) {
      return false;
    }
    const title = chunk.split('\n')[0].trim();
    return wanted.has(title);
  });
  return kept.map((chunk) => `## ${chunk}`.trim()).join('\n\n');
}

export function emptyKnowledge(reason) {
  return {
    compiled: false,
    source: { kind: 'wiki', reason },
    metrics: [
      { key: 'raw', label: 'knowledge.metricRaw', value: 0 },
      { key: 'pages', label: 'knowledge.metricPages', value: 0 },
      { key: 'links', label: 'knowledge.metricLinks', value: 0 },
      { key: 'claims', label: 'knowledge.metricClaims', value: 0 },
    ],
    pipeline: pipelineSteps(0, 0, 0, false),
    rawDocuments: [],
    updates: [],
    libraryFiles: [],
    engine: {
      denseEmbedder: false,
      synthesis: 'rules',
      compiler: 'not_configured',
      lint: { broken: 0, orphans: 0, dangling: 0, findings: [] },
      indexes: [],
    },
  };
}

export function projectKnowledge(corpus) {
  const pages = (corpus?.pages || []).filter((page) => !isCatalog(page.pageId));
  const linkCount = pages.reduce((sum, page) => sum + page.links.length, 0);
  const claimCount = pages.filter((page) => (page.tags || []).includes('claim')).length;
  const dense = Boolean(corpus?.indexes?.denseEmbedder);
  return {
    compiled: pages.length > 0,
    source: { kind: 'wiki' },
    ...(corpus?.compiledAt ? { compiledAt: corpus.compiledAt } : {}),
    ...(corpus?.trigger ? { trigger: corpus.trigger } : {}),
    metrics: [
      { key: 'raw', label: 'knowledge.metricRaw', value: corpus?.raw?.length || 0 },
      { key: 'pages', label: 'knowledge.metricPages', value: pages.length },
      { key: 'links', label: 'knowledge.metricLinks', value: linkCount },
      { key: 'claims', label: 'knowledge.metricClaims', value: claimCount },
    ],
    pipeline: pipelineSteps(corpus?.raw?.length || 0, pages.length, linkCount, pages.length > 0, dense, claimCount),
    rawDocuments: (corpus?.raw || []).filter((document) => !document.stale).map((document) => ({
      id: document.id,
      title: document.title || document.id,
      source: document.source || '',
      locator: document.locator || document.id,
      objectKey: rawObjectKey(document),
      excerpt: String(document.text || '').replace(/\s+/g, ' ').slice(0, 240),
    })),
    updates: pages.map((page) => ({
      title: page.title,
      source: page.sourceRefs[0] || page.pageId,
      sourceKind: (page.tags || []).includes('problem') ? 'problem' : 'text',
      status: page.status,
      tone: pageTone(page.status),
      pageId: page.pageId,
    })),
    engine: {
      denseEmbedder: dense,
      synthesis: synthesisMode(pages),
      indexes: ['bm25', 'tfidf', 'link_graph', 'dense', 'rerank'].filter(
        (name) =>
          (name !== 'link_graph' || corpus?.indexes?.linkGraph) &&
          (name !== 'dense' || corpus?.indexes?.denseEmbedder) &&
          (name !== 'rerank' || corpus?.indexes?.rerank),
      ),
      ontology: observedOntology(pages),
      bitbucket: bitbucketMode(corpus?.raw),
      vector: dense ? vectorName(corpus?.indexes?.denseModel, corpus?.indexes?.vectorStore) : 'not_configured',
      lexical: corpus?.indexes?.lexical === 'postings' ? 'postings' : 'memory',
      compiler: compilerName(corpus?.compiler?.model),
      lint: {
        broken: corpus?.lint?.structural?.brokenLinks?.length || 0,
        orphans: corpus?.lint?.structural?.orphans?.length || 0,
        dangling: corpus?.lint?.structural?.danglingRaw?.length || 0,
        findings: (corpus?.lint?.findings || []).slice(0, 5),
      },
    },
  };
}

function pipelineSteps(raw, pages, links, indexed, dense = false, claims = 0) {
  return [
    { name: 'knowledge.stepRaw', detail: 'knowledge.stepCount', count: raw, done: raw > 0 },
    { name: 'knowledge.stepCompile', detail: 'knowledge.stepCount', count: pages, done: pages > 0 },
    { name: 'knowledge.stepClaims', detail: 'knowledge.stepCount', count: claims, done: claims > 0 },
    { name: 'knowledge.stepLinks', detail: 'knowledge.stepCount', count: links, done: links > 0 },
    {
      name: 'knowledge.stepIndex',
      detail: indexed ? (dense ? 'knowledge.stepIndexDense' : 'knowledge.stepIndexLive') : 'knowledge.stepNotRun',
      count: indexed ? (dense ? 4 : 3) : 0,
      done: indexed,
    },
  ];
}

function isDenseEmbedder(embedder) {
  return embedder?.kind === 'dense' && (typeof embedder.embed === 'function' || typeof embedder.embedMany === 'function');
}

function denseCompatible(corpus, embedder) {
  if (!corpus?.indexes?.denseEmbedder || !isDenseEmbedder(embedder)) {
    return false;
  }
  if (embedder.model && corpus.indexes.denseModel && embedder.model !== corpus.indexes.denseModel) {
    return false;
  }
  return true;
}

async function denseVectors(embedder, entries) {
  try {
    const vectors =
      typeof embedder.embedMany === 'function'
        ? await embedder.embedMany(entries)
        : await Promise.all(entries.map((entry) => embedder.embed(`${entry.title || ''}\n${entry.text || ''}`)));
    return Array.isArray(vectors) ? vectors : [];
  } catch {
    return [];
  }
}

function asVector(value) {
  if (!Array.isArray(value) || value.length === 0 || value.some((item) => typeof item !== 'number' || Number.isNaN(item))) {
    return null;
  }
  return value;
}

function compilerName(model) {
  if (!model) {
    return 'not_configured';
  }
  if (String(model).includes('llama-3.3-70b')) {
    return 'llama-3.3-70b';
  }
  return 'model';
}

function vectorName(model, store) {
  if (model === 'cloudflare:@cf/baai/bge-m3' && store === 'vectorize') {
    return 'bge-m3-vectorize';
  }
  if (model === 'cloudflare:@cf/baai/bge-m3') {
    return 'bge-m3';
  }
  if (model === 'google:gemini-embedding-2') {
    return 'gemini-embedding-2';
  }
  return 'dense';
}

function rankVectorMatches(pages, matches) {
  const byId = new Map(pages.map((page) => [page.pageId, page]));
  const best = new Map();
  for (const match of matches || []) {
    const page = byId.get(match?.metadata?.pageId);
    const score = Number(match?.score);
    if (!page || !(score > 0)) {
      continue;
    }
    const heading = String(match?.metadata?.heading || '').trim();
    const current = best.get(page.pageId);
    if (!current || score > current.score) {
      best.set(page.pageId, { page, score, section: heading || null });
    }
  }
  return [...best.values()].sort((left, right) => right.score - left.score);
}

function rankDense(pages, queryVector) {
  return pages
    .map((page) => {
      let score = page.vectorKind === 'dense' && Array.isArray(page.vector) ? cosine(queryVector, page.vector) : 0;
      let section = null;
      for (const part of page.sections || []) {
        if (!Array.isArray(part.vector) || !part.heading) {
          continue;
        }
        const partScore = cosine(queryVector, part.vector);
        if (partScore >= score && partScore > 0) {
          score = partScore;
          section = part.heading;
        }
      }
      return { page, score, section };
    })
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score);
}

function rankEdges(byId, lexical, edges) {
  const scores = new Map();
  lexical.forEach((item, index) => {
    const weight = 1 / (index + 1);
    for (const edge of edges || []) {
      if (edge.sourceId !== item.page.pageId) {
        continue;
      }
      const page = byId.get(edge.targetId);
      if (!page) {
        continue;
      }
      const current = scores.get(page.pageId) || { page, score: 0 };
      current.score += weight;
      scores.set(page.pageId, current);
    }
  });
  return [...scores.values()].sort((left, right) => right.score - left.score);
}

function rankLinks(pages, lexical) {
  const byId = new Map(pages.map((page) => [page.pageId, page]));
  const scores = new Map();
  lexical.forEach((item, index) => {
    const weight = 1 / (index + 1);
    for (const link of item.page.links || []) {
      const page = byId.get(link);
      if (!page) {
        continue;
      }
      const current = scores.get(page.pageId) || { page, score: 0 };
      current.score += weight;
      scores.set(page.pageId, current);
    }
  });
  return [...scores.values()].sort((left, right) => right.score - left.score);
}

function cosine(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length === 0 || left.length !== right.length) {
    return 0;
  }
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index];
    leftNorm += left[index] * left[index];
    rightNorm += right[index] * right[index];
  }
  const norm = Math.sqrt(leftNorm) * Math.sqrt(rightNorm);
  return norm === 0 ? 0 : dot / norm;
}

function isCatalog(pageId) {
  return pageId === 'wiki/index' || pageId === 'wiki/log';
}

function catalogPages(pages) {
  return pages.filter((page) => !isCatalog(page.pageId) && !String(page.pageId).startsWith('archive/'));
}

function indexPage(pages) {
  const lines = pages.map((page) => `- [[${page.pageId}]] ${page.title}`);
  return {
    pageId: 'wiki/index',
    title: 'index.md',
    status: 'knowledge.pageActive',
    sourceRefs: [],
    access: [{ system: 'wiki', id: 'index', scope: 'installation' }],
    tags: ['index'],
    links: pages.map((page) => page.pageId),
    relations: [],
    body: ['# index.md', '', ...lines].join('\n'),
  };
}

function logPage(entries) {
  const lines = entries.map((entry) => `- ${[entry.at, entry.action, entry.pageId || entry.documentId].filter(Boolean).join(' ')}`);
  return {
    pageId: 'wiki/log',
    title: 'log.md',
    status: 'knowledge.pageActive',
    sourceRefs: [],
    access: [{ system: 'wiki', id: 'log', scope: 'installation' }],
    tags: ['log'],
    links: ['wiki/index'],
    relations: [],
    body: ['# log.md', '', ...lines].join('\n'),
  };
}

function documentAccess(document) {
  if (document.source === 'jira') {
    return [{ system: 'jira', id: document.id }];
  }
  if (document.source === 'confluence') {
    return [{ system: 'confluence', id: String(document.confluenceId || document.id) }];
  }
  if (document.source === 'bitbucket' && document.origin === 'repository') {
    return [{ system: 'bitbucket', id: document.repositoryId || document.locator || document.id, scope: 'repository' }];
  }
  if (document.source === 'bitbucket') {
    return [{ system: 'bitbucket', id: document.locator || document.id, scope: 'installation' }];
  }
  return [{ system: document.source || 'upload', id: document.id, scope: 'installation' }];
}

function mergeAccess(entries = []) {
  const seen = new Set();
  const merged = [];
  for (const entry of entries) {
    if (!entry?.system || !entry?.id) {
      continue;
    }
    const key = `${entry.system}:${entry.id}:${entry.scope || ''}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push({ system: entry.system, id: String(entry.id), ...(entry.scope ? { scope: entry.scope } : {}) });
  }
  return merged;
}

function documentHash(document) {
  return shortHash(
    JSON.stringify({
      id: document.id,
      source: document.source,
      title: document.title || '',
      text: document.text || '',
      locator: document.locator || document.id,
      stale: Boolean(document.stale),
      confluenceId: document.confluenceId || '',
      origin: document.origin || '',
      evidence: (document.evidence || []).map((item) => [
        item.id || '',
        item.sourceObjectId || '',
        item.summary || '',
        item.status || '',
      ]),
      hypotheses: (document.hypotheses || []).map((item) => [
        item.id || '',
        item.title || '',
        item.status || '',
        item.confirmer || '',
        item.confirmationBasis || '',
      ]),
      typedEntities: document.typedEntities || [],
      relationships: document.relationships || [],
    }),
  );
}

function shortHash(value) {
  return createHash('sha256').update(String(value)).digest('hex').slice(0, 16);
}

function conceptRefs(text) {
  const refs = [];
  for (const [type, pattern] of CONCEPT_PATTERNS) {
    for (const match of String(text).matchAll(pattern)) {
      const title = String(match[1] || '').trim();
      if (!title) {
        continue;
      }
      refs.push({
        pageId: `concepts/${type}-${slug(title)}`,
        title,
        entityType: type,
        kind: 'concept',
      });
    }
  }
  return refs;
}

function restoreUnchangedModelPages(pages, documents, previous, hashes) {
  if (!previous?.pages || !previous.hashes) {
    return;
  }
  const locators = new Set(
    documents
      .filter((document) => previous.hashes[document.id] === hashes[document.id] && !document.stale)
      .map((document) => document.locator || document.id),
  );
  if (locators.size === 0) {
    return;
  }
  for (const page of previous.pages) {
    if (page.distillation !== 'model' || isCatalog(page.pageId) || String(page.pageId).startsWith('archive/')) {
      continue;
    }
    const refs = page.sourceRefs || [];
    if (refs.length > 0 && refs.every((ref) => locators.has(ref))) {
      pages.set(page.pageId, {
        ...page,
        links: [...(page.links || [])],
        sourceRefs: [...refs],
        access: page.access ? page.access.map((entry) => ({ ...entry })) : page.access,
        sections: page.sections ? page.sections.map((section) => ({ ...section, vector: section.vector ? [...section.vector] : section.vector })) : page.sections,
        vector: page.vector ? [...page.vector] : page.vector,
      });
    }
  }
}

function applyLifecycle(pages, previousPages = [], at = '') {
  const previous = new Map((previousPages || []).filter((page) => !isCatalog(page.pageId)).map((page) => [page.pageId, page]));
  const entries = [];
  const supersededNow = new Set();
  for (const [pageId, page] of pages) {
    if (isCatalog(pageId) || String(pageId).startsWith('archive/')) {
      continue;
    }
    const old = previous.get(pageId);
    if (!old) {
      continue;
    }
    if (page.status === 'knowledge.pageStale') {
      if (old.status !== 'knowledge.pageStale') {
        entries.push({ at, action: 'stale', pageId });
      }
      continue;
    }
    if (old.status === 'knowledge.pageStale' && page.status === 'knowledge.pageActive') {
      page.status = 'knowledge.pageRevalidated';
      entries.push({ at, action: 'revalidate', pageId });
    }
    const living =
      old.status === 'knowledge.pageActive' ||
      old.status === 'knowledge.pageRevalidated' ||
      String(old.status || '').startsWith('knowledge.claim');
    const nextLiving = page.status === 'knowledge.pageActive' || page.status === 'knowledge.pageRevalidated' || String(page.status || '').startsWith('knowledge.claim');
    if (living && nextLiving && old.body !== page.body) {
      const archiveId = `archive/${shortHash(old.body)}/${pageId}`;
      pages.set(archiveId, {
        ...old,
        pageId: archiveId,
        status: 'knowledge.pageSuperseded',
        supersededBy: pageId,
        links: [pageId],
        access: old.access || page.access || [],
      });
      supersededNow.add(pageId);
      entries.push({ at, action: 'supersede', pageId, archiveId });
    }
  }
  for (const old of previousPages || []) {
    if (old.status !== 'knowledge.pageSuperseded' || !old.supersededBy) {
      continue;
    }
    if (!supersededNow.has(old.supersededBy)) {
      if (!pages.has(old.pageId)) {
        pages.set(old.pageId, { ...old, links: [...(old.links || [])], access: old.access ? [...old.access] : old.access });
      }
      continue;
    }
    pages.set(old.pageId, {
      ...old,
      status: 'knowledge.pageArchived',
      links: old.supersededBy ? [old.supersededBy] : [...(old.links || [])],
    });
    entries.push({ at, action: 'archive', pageId: old.pageId });
  }
  return entries;
}

function sectionsOf(body) {
  return String(body || '')
    .split(/\n(?=## )/)
    .filter((part) => part.startsWith('## '))
    .map((part) => ({
      heading: part.split('\n')[0].replace(/^##\s+/, '').trim(),
      text: part,
      hash: shortHash(part),
    }))
    .filter((part) => part.heading);
}

async function embedPages(pageList, embedder, previousPages = []) {
  if (!isDenseEmbedder(embedder)) {
    return;
  }
  const previous = new Map((previousPages || []).map((page) => [page.pageId, page]));
  const pending = [];
  for (const page of pageList) {
    if (isCatalog(page.pageId) || String(page.pageId).startsWith('archive/') || RETIRED.has(page.status)) {
      continue;
    }
    const hash = shortHash(page.body || '');
    page.embedHash = hash;
    const old = previous.get(page.pageId);
    if (old?.embedHash === hash && old.vectorKind === 'dense' && (Array.isArray(old.vector) || old.vectorId)) {
      if (Array.isArray(old.vector)) {
        page.vector = old.vector;
      }
      if (old.vectorId) {
        page.vectorId = old.vectorId;
      }
      page.vectorKind = old.vectorKind;
      page.sections = old.sections;
      continue;
    }
    pending.push(page);
  }
  if (pending.length === 0) {
    return;
  }
  const entries = [];
  for (const page of pending) {
    entries.push({ role: 'document', title: page.title, text: page.body, page, section: null });
    for (const section of sectionsOf(page.body)) {
      entries.push({ role: 'document', title: section.heading, text: section.text, page, section });
    }
  }
  const vectors = await denseVectors(embedder, entries);
  const grouped = new Map();
  entries.forEach((entry, index) => {
    const vector = asVector(vectors[index]);
    if (!vector) {
      return;
    }
    if (!entry.section) {
      entry.page.vector = vector;
      entry.page.vectorKind = 'dense';
      return;
    }
    const list = grouped.get(entry.page.pageId) || [];
    list.push({ heading: entry.section.heading, hash: entry.section.hash, vector, vectorKind: 'dense' });
    grouped.set(entry.page.pageId, list);
  });
  for (const page of pending) {
    if (grouped.has(page.pageId)) {
      page.sections = grouped.get(page.pageId);
    }
  }
}

async function syncVectorIndex(pageList, previousPages, vectorIndex) {
  const records = [];
  const liveIds = new Set();
  for (const page of pageList) {
    if (isCatalog(page.pageId) || RETIRED.has(page.status) || String(page.pageId).startsWith('archive/')) {
      delete page.vector;
      delete page.vectorId;
      if (Array.isArray(page.sections)) {
        page.sections = page.sections.map((section) => ({ heading: section.heading, hash: section.hash }));
      }
      continue;
    }
    if (Array.isArray(page.vector)) {
      const id = vectorPointId(page.pageId);
      records.push({ id, values: page.vector, metadata: { pageId: page.pageId, heading: '' } });
      page.vectorId = id;
      page.vectorKind = 'dense';
      delete page.vector;
    }
    if (page.vectorId) {
      liveIds.add(page.vectorId);
    }
    const sections = [];
    for (const section of page.sections || []) {
      if (!section?.heading) {
        continue;
      }
      if (Array.isArray(section.vector)) {
        const id = vectorPointId(page.pageId, section.heading);
        records.push({ id, values: section.vector, metadata: { pageId: page.pageId, heading: section.heading } });
        sections.push({ heading: section.heading, hash: section.hash, vectorId: id, vectorKind: 'dense' });
        liveIds.add(id);
        continue;
      }
      if (section.vectorId) {
        sections.push({
          heading: section.heading,
          hash: section.hash,
          vectorId: section.vectorId,
          vectorKind: section.vectorKind || 'dense',
        });
        liveIds.add(section.vectorId);
      }
    }
    if (Array.isArray(page.sections)) {
      page.sections = sections;
    }
  }
  if (records.length > 0) {
    await vectorIndex.upsert(records);
  }
  const stale = [];
  for (const page of previousPages || []) {
    if (page?.vectorId && !liveIds.has(page.vectorId)) {
      stale.push(page.vectorId);
    }
    for (const section of page?.sections || []) {
      if (section?.vectorId && !liveIds.has(section.vectorId)) {
        stale.push(section.vectorId);
      }
    }
  }
  if (typeof vectorIndex.remove === 'function' && stale.length > 0) {
    await vectorIndex.remove(stale);
  }
}

function bitbucketMode(raw = []) {
  if ((raw || []).some((item) => item.source === 'bitbucket' && item.origin === 'repository' && !item.stale)) {
    return 'repository';
  }
  if ((raw || []).some((item) => item.source === 'bitbucket' && !item.stale)) {
    return 'recorded_evidence';
  }
  return 'not_connected';
}

function rerankBonus(hit, terms) {
  const title = new Set(indexTokens(hit.title));
  const heading = new Set(indexTokens(hit.section || ''));
  let bonus = 0;
  for (const term of new Set(terms)) {
    if (title.has(term)) {
      bonus += 3;
    }
    if (heading.has(term)) {
      bonus += 2;
    }
  }
  if (hit.status === 'knowledge.claimConfirmed') {
    bonus += 2;
  }
  if (hit.status === 'knowledge.claimUnconfirmed' || hit.status === 'knowledge.claimRecorded') {
    bonus -= 1;
  }
  return bonus;
}

function extractRefs(text, documentId, evidenceTypes = new Map()) {
  const refs = [];
  const seen = new Set();
  const add = (pageId, title, entityType) => {
    if (seen.has(pageId) || pageId.endsWith(`/${documentId}`)) {
      return;
    }
    seen.add(pageId);
    refs.push({ pageId, title, entityType });
  };
  for (const key of text.match(/\b[A-Z][A-Z0-9]+-\d+\b/g) || []) {
    if (key !== documentId) {
      add(`entities/${key}`, key, EVIDENCE_ENTITY[evidenceTypes.get(key)] || 'ticket');
    }
  }
  for (const version of text.match(/\b\d+\.\d+\.\d+\b/g) || []) {
    add(`entities/version-${version}`, version, 'version');
  }
  for (const code of text.match(/\b[45]\d{2}\b/g) || []) {
    add(`entities/http-${code}`, `HTTP ${code}`, 'error_code');
  }
  return refs;
}

function synthesisMode(pages) {
  const syntheses = pages.filter((page) => page.distillation);
  if (syntheses.length > 0 && syntheses.every((page) => page.distillation === 'model')) {
    return 'model';
  }
  return 'rules';
}

async function distillSynthesis(model, document) {
  if (typeof model?.complete !== 'function') {
    return null;
  }
  const evidence = (document.evidence || []).map((item) => ({
    id: item.sourceObjectId || item.id || '',
    summary: item.summary || '',
  }));
  const required = [...new Set([document.locator || document.id, ...evidence.map((item) => item.id)].filter(Boolean))];
  let text;
  try {
    text = await Promise.resolve(
      model.complete({
        title: document.title || document.id,
        locator: document.locator || document.id,
        text: document.text || '',
        evidence,
        hypotheses: (document.hypotheses || []).map((item) => ({
          title: item.title || '',
          status: item.status || 'unconfirmed',
        })),
      }),
    );
  } catch {
    return null;
  }
  if (typeof text !== 'string' || !text.trim()) {
    return null;
  }
  if (!required.every((citation) => text.includes(citation))) {
    return null;
  }
  return text.trim();
}

function synthesisBody(document, sourceId, sourceLinks) {
  const facts = (document.evidence || []).map((item) => `- ${item.sourceObjectId || item.id}: ${item.summary || ''}`);
  const confirmed = (document.hypotheses || []).filter((item) => item.status === 'Confirmed');
  const open = (document.hypotheses || []).filter((item) => item.status !== 'Confirmed');
  return [
    '## 来源记录的事实',
    facts.length ? facts.join('\n') : '- 没有单独的证据记录。',
    '',
    '## 已确认假设',
    confirmed.length
      ? confirmed
          .map((item) => `- ${item.title}。确认人：${item.confirmer || '未记录'}。依据：${item.confirmationBasis || '未记录'}。`)
          .join('\n')
      : '- 没有已确认假设。',
    '',
    '## 未经确认的假设',
    open.length ? open.map((item) => `- ${item.title || item.id}。状态：${item.status || '未确认'}。`).join('\n') : '- 没有未经确认的假设。',
    '',
    linkLine([sourceId, ...sourceLinks]),
  ].join('\n');
}

function linkLine(pageIds) {
  return pageIds.map((pageId) => `[[${pageId}]]`).join(' ');
}

function rankBm25(pages, terms) {
  const docs = pages.map((page) => ({ page, tokens: indexTokens(indexedText(page)) }));
  const average = docs.reduce((sum, doc) => sum + doc.tokens.length, 0) / docs.length || 1;
  const total = docs.length;
  return docs
    .map((doc) => {
      const frequency = countTokens(doc.tokens);
      let score = 0;
      for (const term of terms) {
        const freq = frequency.get(term) || 0;
        if (!freq) {
          continue;
        }
        const docsWithTerm = docs.filter((item) => item.tokens.includes(term)).length;
        const idf = Math.log(1 + (total - docsWithTerm + 0.5) / (docsWithTerm + 0.5));
        const denominator = freq + K1 * (1 - B + B * (doc.tokens.length / average));
        score += idf * ((freq * (K1 + 1)) / denominator);
      }
      return { page: doc.page, score };
    })
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score);
}

function rankTfidf(pages, terms) {
  const docs = pages.map((page) => ({ page, tokens: indexTokens(indexedText(page)) }));
  const total = docs.length;
  return docs
    .map((doc) => {
      const frequency = countTokens(doc.tokens);
      let score = 0;
      let leftNorm = 0;
      let rightNorm = 0;
      for (const term of new Set(terms)) {
        const docsWithTerm = docs.filter((item) => item.tokens.includes(term)).length || 1;
        const idf = Math.log((total + 1) / docsWithTerm);
        const left = ((frequency.get(term) || 0) / (doc.tokens.length || 1)) * idf;
        const right = (terms.filter((item) => item === term).length / terms.length) * idf;
        score += left * right;
        leftNorm += left * left;
        rightNorm += right * right;
      }
      const norm = Math.sqrt(leftNorm) * Math.sqrt(rightNorm);
      return { page: doc.page, score: norm === 0 ? 0 : score / norm };
    })
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score);
}

function fuseRanks(rankings) {
  const scores = new Map();
  for (const ranking of rankings) {
    ranking.forEach((item, index) => {
      const current = scores.get(item.page.pageId) || { page: item.page, score: 0 };
      current.score += 1 / (RRF_K + index + 1);
      if (item.section) {
        current.section = item.section;
      }
      scores.set(item.page.pageId, current);
    });
  }
  return [...scores.values()].sort((left, right) => right.score - left.score);
}

function countTokens(tokens) {
  const counts = new Map();
  for (const token of tokens) {
    counts.set(token, (counts.get(token) || 0) + 1);
  }
  return counts;
}

function toHit(page, score, section) {
  return {
    pageId: page.pageId,
    title: page.title,
    summary: String(page.body || '').slice(0, 180),
    sourceRefs: page.sourceRefs,
    status: page.status,
    ...(section ? { section } : {}),
    ...(score == null ? {} : { score: Number(score.toFixed(4)) }),
  };
}

function organizationEntity(problem) {
  const organization = problem.organization;
  const id = organization?.id || organization?.name;
  if (!id) {
    return [];
  }
  return [{ type: 'customer', id: String(id), title: organization.name || String(id) }];
}

function normalizeSourceDocument({ kind, title, text, at }) {
  const titleText = String(title ?? '').trim();
  const body = String(text ?? '').trim();
  if (!titleText || !body) {
    throw uploadError('upload requires a title and text', 'upload_required');
  }
  return uploadDocument(titleText, body, at, kind);
}

function uploadDocument(title, body, at, source = 'upload') {
  const kind = source === 'upload' || source === 'text' || EXTERNAL_KINDS.has(source) ? source : 'upload';
  const stamp = String(at ?? '');
  const digest = createHash('sha256').update(`${stamp}\n${title}\n${body}`).digest('hex').slice(0, 12);
  return {
    id: `${kind}-${digest}`,
    source: kind,
    title,
    text: body,
    locator: `${kind}:${digest}`,
    uploadedAt: stamp,
  };
}

function uploadError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

const PDF_TEXT_OPS = new Set([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText]);
const PDF_BREAK_OPS = new Set([OPS.nextLine, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText, OPS.moveText, OPS.setTextMatrix]);

function textFromOperatorList(ops) {
  let text = '';
  for (let index = 0; index < ops.fnArray.length; index += 1) {
    const fn = ops.fnArray[index];
    if (PDF_BREAK_OPS.has(fn) && text && !text.endsWith('\n')) {
      text += '\n';
    }
    if (!PDF_TEXT_OPS.has(fn)) {
      continue;
    }
    for (const value of ops.argsArray[index] || []) {
      const glyphs = Array.isArray(value) ? value : [value];
      for (const glyph of glyphs) {
        if (glyph && typeof glyph.unicode === 'string') {
          text += glyph.unicode;
        }
      }
    }
  }
  return text;
}

async function pdfText(bytes) {
  if (bytes.length === 0) {
    throw uploadError('pdf_unreadable', 'pdf_unreadable');
  }
  let document;
  try {
    document = await getDocumentProxy(Uint8Array.from(bytes), { verbosity: 0 });
    const pages = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      try {
        const page = await document.getPage(pageNumber);
        pages.push(textFromOperatorList(await page.getOperatorList()));
      } catch {
        pages.push('');
      }
    }
    const body = pages.join('\n').trim();
    if (!body) {
      throw uploadError('pdf_unreadable', 'pdf_unreadable');
    }
    return body;
  } catch (error) {
    if (error?.code === 'pdf_unreadable') {
      throw error;
    }
    throw uploadError('pdf_unreadable', 'pdf_unreadable');
  } finally {
    await document?.destroy?.();
  }
}

function fileBytes(data) {
  const value = String(data ?? '').trim();
  const payload = value.replace(/^data:[^,]*,/, '').replace(/\s/g, '');
  if (payload && /^[A-Za-z0-9+/=]+$/.test(payload) && payload.length % 4 === 0) {
    return Buffer.from(payload, 'base64');
  }
  return Buffer.from(value, 'utf8');
}

function decodeFileData(data) {
  const value = String(data ?? '').trim();
  const payload = value.replace(/^data:[^,]*,/, '').replace(/\s/g, '');
  if (payload && payload.length % 4 === 0 && /^[A-Za-z0-9+/=]+$/.test(payload)) {
    const text = Buffer.from(payload, 'base64').toString('utf8');
    if (!text.includes('\uFFFD')) {
      return text;
    }
  }
  return value;
}

function sourceTags(document) {
  const tags = [document.source || 'source'];
  if (document.source === 'bitbucket') {
    tags.push(document.changeKind || 'pull_request');
  }
  return tags;
}

function typedRefs(entities) {
  return entities
    .filter((item) => item?.type && item?.id)
    .map((item) => ({
      pageId: `entities/${item.type}-${slug(item.id)}`,
      title: item.title || String(item.id),
      entityType: item.type,
    }));
}

function relationshipRefs(relationships) {
  return (relationships || [])
    .filter((item) => item?.toId && RELATION_TYPES.has(item.relation))
    .map((item) => ({
      pageId: `entities/${item.toId}`,
      title: item.toId,
      entityType: 'ticket',
      relation: item.relation,
    }));
}

function dedupeRefs(refs) {
  const seen = new Set();
  const result = [];
  for (const ref of refs) {
    if (seen.has(ref.pageId)) {
      const existing = result.find((item) => item.pageId === ref.pageId);
      if (existing && ref.relation && (!existing.relation || existing.relation === 'mentions')) {
        existing.relation = ref.relation;
      }
      continue;
    }
    seen.add(ref.pageId);
    result.push({ ...ref });
  }
  return result;
}

function rememberEntity(pages, ref, sourceId, locator, access = []) {
  const kind = ref.kind === 'concept' ? 'concept' : 'entity';
  const existing = pages.get(ref.pageId);
  if (existing) {
    if (!existing.links.includes(sourceId)) {
      existing.links.push(sourceId);
      existing.body = `${existing.body}\n${linkLine([sourceId])}`;
    }
    if (!existing.sourceRefs.includes(locator)) {
      existing.sourceRefs.push(locator);
    }
    if (ref.entityType && !existing.tags.includes(ref.entityType)) {
      existing.tags.push(ref.entityType);
    }
    existing.access = mergeAccess([...(existing.access || []), ...access]);
    return;
  }
  pages.set(ref.pageId, {
    pageId: ref.pageId,
    title: ref.title,
    status: 'knowledge.pageActive',
    sourceRefs: [locator],
    access: mergeAccess(access),
    tags: [kind, ref.entityType].filter(Boolean),
    links: [sourceId],
    relations: [{ type: 'mentioned_by', target: sourceId }],
    body: [`${ref.title} 来自原文。`, linkLine([sourceId])].join('\n'),
  });
}

function claimPages(document, sourceId, links, locator, access = []) {
  if (document.source !== 'problem') {
    return [];
  }
  const pages = [];
  for (const item of document.evidence || []) {
    const id = item.id || item.sourceObjectId;
    if (!id) {
      continue;
    }
    pages.push(
      claimPage({
        pageId: claimPageId(document.id, id),
        title: item.summary || id,
        status: 'knowledge.claimRecorded',
        locator,
        sourceId,
        links,
        access,
        snippet: item.summary || '',
        pointer: item.sourceLocator || item.sourceObjectId || locator,
        note: '这条主张来自已记录的证据，不是已验证事实。',
        evidence: true,
      }),
    );
  }
  for (const item of document.hypotheses || []) {
    const confirmed = item.status === 'Confirmed';
    pages.push(
      claimPage({
        pageId: claimPageId(document.id, item.id || item.title || 'hypothesis'),
        title: item.title || item.id,
        status: confirmed ? 'knowledge.claimConfirmed' : 'knowledge.claimUnconfirmed',
        locator,
        sourceId,
        links,
        access,
        snippet: item.title || '',
        pointer: locator,
        note: confirmed
          ? `已确认假设。确认人：${item.confirmer || '未记录'}。依据：${item.confirmationBasis || '未记录'}。`
          : '未经确认的假设，不是已验证事实。',
      }),
    );
  }
  return pages;
}

function claimPage({ pageId, title, status, locator, sourceId, links, access, snippet, pointer, note, evidence = false }) {
  return {
    pageId,
    title,
    status,
    sourceRefs: [locator],
    sourceDocumentId: sourceId.replace(/^sources\//, ''),
    access: mergeAccess(access),
    tags: evidence ? ['claim', 'evidence'] : ['claim'],
    links: [sourceId, ...links],
    relations: [{ type: 'evidenced_by', target: sourceId }],
    body: [note, `证据片段：${snippet}`, `定位：${pointer}`, linkLine([sourceId, ...links])].filter(Boolean).join('\n'),
  };
}

function claimPageId(documentId, rawId) {
  const safe = String(rawId).replace(/[^\p{L}\p{N}_.-]+/gu, '_');
  return `claims/${documentId}/${safe}`;
}

function slug(value) {
  return (
    String(value ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '') || 'unknown'
  );
}

function observedOntology(pages) {
  const tags = new Set(pages.flatMap((page) => page.tags || []));
  return ONTOLOGY_TYPES.filter((type) => tags.has(type));
}

function pageTone(status) {
  if (status === 'knowledge.claimConfirmed' || status === 'knowledge.pageRevalidated') {
    return 'success';
  }
  if (status === 'knowledge.pageSuperseded' || status === 'knowledge.pageArchived') {
    return 'neutral';
  }
  if (status === 'knowledge.pageStale' || status === 'knowledge.claimUnconfirmed' || status === 'knowledge.claimRecorded') {
    return 'warning';
  }
  return 'information';
}
