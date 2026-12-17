import { createHash } from 'node:crypto';
import { acceptFindings, applyIngest, clipDocuments, structuralLint } from './wikiAgent.js';

const K1 = 1.2;
const B = 0.75;
const RRF_K = 60;
const UPLOAD_LIMIT = 20000;
const RELATION_TYPES = new Set(['reported_as', 'correlation', 'references']);
const EVIDENCE_ENTITY = {
  bug: 'bug',
  incident: 'incident',
  pull_request: 'pull_request',
  knowledge: 'knowledge',
};
const ONTOLOGY_TYPES = ['customer', 'project', 'version', 'ticket', 'incident', 'bug', 'pull_request', 'error_code', 'problem', 'knowledge'];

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
    .filter((document) => (document.source === 'jira' || document.source === 'confluence') && !ids.has(document.id))
    .map((document) => ({ ...document, stale: true }));
  return [...fresh, ...stale];
}

export function mergeScheduledSources(previousRaw = [], fresh = []) {
  const ids = new Set(fresh.map((document) => document.id));
  const kept = previousRaw.filter(
    (document) => (document.source === 'jira' || document.source === 'confluence') && !ids.has(document.id),
  );
  return [...fresh, ...kept];
}

export function normalizeUpload({ title, text, at }) {
  const titleText = String(title ?? '').trim();
  const body = String(text ?? '').trim();
  if (!titleText || !body) {
    throw uploadError('upload requires a title and text', 'upload_required');
  }
  if (body.length > UPLOAD_LIMIT) {
    throw uploadError('upload text is too long', 'upload_too_long');
  }
  return uploadDocument(titleText, body, at);
}

export function uploadFromFile(file, at) {
  const name = String(file?.name ?? '');
  const type = String(file?.type ?? '');
  const textual = type.startsWith('text/') || /\.(txt|md|csv|log)$/i.test(name);
  if (!textual) {
    throw uploadError('upload file must be text', 'upload_file_type');
  }
  const body = decodeFileData(file?.data).trim();
  if (!body) {
    throw uploadError('upload requires a title and text', 'upload_required');
  }
  if (body.length > UPLOAD_LIMIT) {
    throw uploadError('upload text is too long', 'upload_too_long');
  }
  const title = name.replace(/\.[^.]+$/, '') || name;
  return uploadDocument(title, body, at);
}

export function appendUpload(existing, upload) {
  const list = Array.isArray(existing) ? existing : [];
  if (list.some((item) => item.id === upload.id)) {
    return list;
  }
  return [...list, upload];
}

export async function compileCorpus(documents = [], { model, embedder } = {}) {
  const useIngest = typeof model?.ingest === 'function';
  const raw = documents.map((document) => ({
    id: document.id,
    source: document.source,
    title: document.title,
    text: document.text || '',
    locator: document.locator || document.id,
    ...(document.confluenceId ? { confluenceId: String(document.confluenceId) } : {}),
    ...(document.origin ? { origin: document.origin } : {}),
    ...(document.uploadedAt ? { uploadedAt: document.uploadedAt } : {}),
    ...(document.stale ? { stale: true } : {}),
  }));
  const pages = new Map();
  for (const document of documents) {
    const sourceId = `sources/${document.id}`;
    const locator = document.locator || document.id;
    const tags = sourceTags(document);
    if (document.stale) {
      pages.set(sourceId, {
        pageId: sourceId,
        title: document.title || document.id,
        status: 'knowledge.pageStale',
        sourceRefs: [locator],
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
      ...typedRefs(document.typedEntities || []),
      ...relationshipRefs(document.relationships || []),
    ]);
    const links = refs.map((ref) => ref.pageId);
    const relations = [
      ...refs.map((ref) => ({ type: ref.relation || 'mentions', target: ref.pageId })),
    ];
    pages.set(sourceId, {
      pageId: sourceId,
      title: document.title || document.id,
      status: 'knowledge.pageActive',
      sourceRefs: [locator],
      tags,
      links,
      relations,
      body: [`${document.text || document.title || ''}`, '', linkLine(links)].filter(Boolean).join('\n'),
    });
    for (const ref of refs) {
      rememberEntity(pages, ref, sourceId, locator);
    }
    for (const claim of claimPages(document, sourceId, links, locator)) {
      pages.set(claim.pageId, claim);
    }
    if (document.source === 'problem') {
      const synthesisId = `syntheses/${document.id}`;
      const distilled = useIngest ? null : await distillSynthesis(model, document);
      pages.set(synthesisId, {
        pageId: synthesisId,
        title: document.title || document.id,
        status: 'knowledge.pageActive',
        sourceRefs: [locator],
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
  let log = [];
  if (useIngest) {
    try {
      log = applyIngest(pages, documents, await model.ingest({ documents: clipDocuments(documents) }));
    } catch {
      log = [];
    }
  }
  const pageList = [...pages.values()];
  if (isDenseEmbedder(embedder)) {
    const vectors = await denseVectors(
      embedder,
      pageList.map((page) => ({ role: 'document', title: page.title, text: page.body })),
    );
    pageList.forEach((page, index) => {
      const vector = asVector(vectors[index]);
      if (vector) {
        page.vector = vector;
        page.vectorKind = 'dense';
      }
    });
  }
  const dense = pageList.some((page) => page.vectorKind === 'dense');
  const structural = structuralLint({ raw, pages: pageList });
  let findings = [];
  if (typeof model?.audit === 'function') {
    try {
      const proposal = await model.audit({
        pages: pageList
          .filter((page) => page.status !== 'knowledge.pageStale')
          .slice(0, 6)
          .map((page) => ({
            pageId: page.pageId,
            title: page.title,
            status: page.status,
            body: String(page.body || '').slice(0, 800),
          })),
      });
      findings = acceptFindings(pageList, proposal);
    } catch {
      findings = [];
    }
  }
  return {
    raw,
    pages: pageList,
    log,
    compiler: {
      model: model?.id || null,
      ingest: pageList.some((page) => page.distillation === 'model') ? 'model' : 'rules',
    },
    lint: { structural, findings },
    indexes: {
      bm25: true,
      tfidf: true,
      linkGraph: pageList.some((page) => page.links.length > 0),
      denseEmbedder: dense,
      ...(dense && embedder.model ? { denseModel: embedder.model } : {}),
    },
  };
}

export async function hybridSearch(corpus, query, limitOrOptions = 5) {
  const options = typeof limitOrOptions === 'number' ? { limit: limitOrOptions } : { limit: 5, ...limitOrOptions };
  const terms = indexTokens(query);
  const pages = (corpus?.pages || []).filter((page) => page.status !== 'knowledge.pageStale');
  if (!pages.length || terms.length === 0) {
    return [];
  }
  const bm25 = rankBm25(pages, terms);
  const tfidf = rankTfidf(pages, terms);
  const rankings = [bm25, tfidf];
  if (pages.some((page) => (page.links || []).length > 0)) {
    rankings.push(rankLinks(pages, bm25));
  }
  if (denseCompatible(corpus, options.embedder)) {
    const queryVector = asVector((await denseVectors(options.embedder, [{ role: 'query', text: query }]))[0]);
    if (queryVector) {
      rankings.push(rankDense(pages, queryVector));
    }
  }
  const fused = fuseRanks(rankings);
  return fused.slice(0, options.limit).map((item) => toHit(item.page, item.score));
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

export function readWikiPage(corpus, pageId) {
  return (corpus?.pages || []).find((page) => page.pageId === pageId) || null;
}

export function inspectRaw(corpus, locator) {
  return (corpus?.raw || []).find((item) => item.id === locator || item.locator === locator) || null;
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
    updates: [],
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
  const pages = corpus?.pages || [];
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
      indexes: ['bm25', 'tfidf', 'link_graph', 'dense'].filter(
        (name) =>
          (name !== 'link_graph' || corpus?.indexes?.linkGraph) &&
          (name !== 'dense' || corpus?.indexes?.denseEmbedder),
      ),
      ontology: observedOntology(pages),
      bitbucket: (corpus?.raw || []).some((item) => item.source === 'bitbucket') ? 'recorded_evidence' : 'not_connected',
      vector: dense ? vectorName(corpus?.indexes?.denseModel) : 'not_configured',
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

function vectorName(model) {
  if (model === 'cloudflare:@cf/baai/bge-m3') {
    return 'bge-m3';
  }
  if (model === 'google:gemini-embedding-2') {
    return 'gemini-embedding-2';
  }
  return 'dense';
}

function rankDense(pages, queryVector) {
  return pages
    .filter((page) => page.vectorKind === 'dense' && Array.isArray(page.vector))
    .map((page) => ({ page, score: cosine(queryVector, page.vector) }))
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score);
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

function indexTokens(text) {
  const source = String(text ?? '');
  const words = source
    .split(/[^\p{L}\p{N}.]+/u)
    .flatMap((term) => {
      if (/^\d+\.\d+\.\d+$/.test(term)) {
        return [term];
      }
      return term.split('.').filter((part) => part.length >= 2 && !/^\d+$/.test(part));
    })
    .map((term) => term.toLowerCase());
  const codes = source.match(/\b[45]\d{2}\b/g) || [];
  const versions = source.match(/\b\d+\.\d+\.\d+\b/g) || [];
  return [...words, ...codes, ...versions];
}

function rankBm25(pages, terms) {
  const docs = pages.map((page) => ({ page, tokens: indexTokens(`${page.title}\n${page.body}`) }));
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
  const docs = pages.map((page) => ({ page, tokens: indexTokens(`${page.title}\n${page.body}`) }));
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

function toHit(page, score) {
  return {
    pageId: page.pageId,
    title: page.title,
    summary: page.body.slice(0, 180),
    sourceRefs: page.sourceRefs,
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

function uploadDocument(title, body, at) {
  const stamp = String(at ?? '');
  const digest = createHash('sha256').update(`${stamp}\n${title}\n${body}`).digest('hex').slice(0, 12);
  return {
    id: `upload-${digest}`,
    source: 'upload',
    title,
    text: body,
    locator: `upload:${digest}`,
    uploadedAt: stamp,
  };
}

function uploadError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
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

function rememberEntity(pages, ref, sourceId, locator) {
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
    return;
  }
  pages.set(ref.pageId, {
    pageId: ref.pageId,
    title: ref.title,
    status: 'knowledge.pageActive',
    sourceRefs: [locator],
    tags: ['entity', ref.entityType].filter(Boolean),
    links: [sourceId],
    relations: [{ type: 'mentioned_by', target: sourceId }],
    body: [`${ref.title} 来自原文。`, linkLine([sourceId])].join('\n'),
  });
}

function claimPages(document, sourceId, links, locator) {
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
        snippet: item.summary || '',
        pointer: item.sourceLocator || item.sourceObjectId || locator,
        note: '这条主张来自已记录的证据，不是已验证事实。',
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

function claimPage({ pageId, title, status, locator, sourceId, links, snippet, pointer, note }) {
  return {
    pageId,
    title,
    status,
    sourceRefs: [locator],
    tags: ['claim'],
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
  if (status === 'knowledge.claimConfirmed') {
    return 'success';
  }
  if (status === 'knowledge.pageStale' || status === 'knowledge.claimUnconfirmed' || status === 'knowledge.claimRecorded') {
    return 'warning';
  }
  return 'information';
}
