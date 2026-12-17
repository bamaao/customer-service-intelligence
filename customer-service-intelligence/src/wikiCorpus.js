const K1 = 1.2;
const B = 0.75;
const RRF_K = 60;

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
    }));
}

export function compileCorpus(documents = [], { model, embedder } = {}) {
  const raw = documents.map((document) => ({
    id: document.id,
    source: document.source,
    title: document.title,
    text: document.text || '',
    locator: document.locator || document.id,
  }));
  const pages = new Map();
  for (const document of documents) {
    const refs = extractRefs(`${document.title || ''}\n${document.text || ''}`, document.id);
    const sourceId = `sources/${document.id}`;
    const sourceLinks = refs.map((ref) => ref.pageId);
    pages.set(sourceId, {
      pageId: sourceId,
      title: document.title || document.id,
      status: 'knowledge.pageActive',
      sourceRefs: [document.locator || document.id],
      tags: [document.source || 'source'],
      links: sourceLinks,
      body: [`${document.text || document.title || ''}`, '', linkLine(sourceLinks)].filter(Boolean).join('\n'),
    });
    for (const ref of refs) {
      const existing = pages.get(ref.pageId);
      const back = sourceId;
      if (existing) {
        if (!existing.links.includes(back)) {
          existing.links.push(back);
          existing.body = `${existing.body}\n${linkLine([back])}`;
        }
        if (!existing.sourceRefs.includes(document.locator || document.id)) {
          existing.sourceRefs.push(document.locator || document.id);
        }
      } else {
        pages.set(ref.pageId, {
          pageId: ref.pageId,
          title: ref.title,
          status: 'knowledge.pageActive',
          sourceRefs: [document.locator || document.id],
          tags: ['entity'],
          links: [back],
          body: [`${ref.title} 来自原文。`, linkLine([back])].join('\n'),
        });
      }
    }
    if (document.source === 'problem') {
      const synthesisId = `syntheses/${document.id}`;
      const distilled = distillSynthesis(model, document);
      pages.set(synthesisId, {
        pageId: synthesisId,
        title: document.title || document.id,
        status: 'knowledge.pageActive',
        sourceRefs: [document.locator || document.id],
        tags: ['synthesis'],
        links: [sourceId, ...sourceLinks],
        distillation: distilled ? 'model' : 'rules',
        body: distilled
          ? `${distilled}\n\n${linkLine([sourceId, ...sourceLinks])}`
          : synthesisBody(document, sourceId, sourceLinks),
      });
    }
  }
  const pageList = [...pages.values()];
  if (isDenseEmbedder(embedder)) {
    for (const page of pageList) {
      const vector = denseVector(embedder, `${page.title}\n${page.body}`);
      if (vector) {
        page.vector = vector;
        page.vectorKind = 'dense';
      }
    }
  }
  return {
    raw,
    pages: pageList,
    indexes: {
      bm25: true,
      tfidf: true,
      linkGraph: pageList.some((page) => page.links.length > 0),
      denseEmbedder: pageList.some((page) => page.vectorKind === 'dense'),
    },
  };
}

export function hybridSearch(corpus, query, limitOrOptions = 5) {
  const options = typeof limitOrOptions === 'number' ? { limit: limitOrOptions } : { limit: 5, ...limitOrOptions };
  const terms = indexTokens(query);
  if (!corpus?.pages?.length || terms.length === 0) {
    return [];
  }
  const bm25 = rankBm25(corpus.pages, terms);
  const tfidf = rankTfidf(corpus.pages, terms);
  const rankings = [bm25, tfidf];
  if (corpus.indexes?.denseEmbedder && isDenseEmbedder(options.embedder)) {
    const queryVector = denseVector(options.embedder, query);
    if (queryVector) {
      rankings.push(rankDense(corpus.pages, queryVector));
    }
    rankings.push(rankLinks(corpus.pages, bm25));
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
    ],
    pipeline: pipelineSteps(0, 0, 0, false),
    updates: [],
    engine: { denseEmbedder: false, synthesis: 'rules', indexes: [] },
  };
}

export function projectKnowledge(corpus) {
  const pages = corpus?.pages || [];
  const linkCount = pages.reduce((sum, page) => sum + page.links.length, 0);
  return {
    compiled: pages.length > 0,
    source: { kind: 'wiki' },
    metrics: [
      { key: 'raw', label: 'knowledge.metricRaw', value: corpus?.raw?.length || 0 },
      { key: 'pages', label: 'knowledge.metricPages', value: pages.length },
      { key: 'links', label: 'knowledge.metricLinks', value: linkCount },
    ],
    pipeline: pipelineSteps(
      corpus?.raw?.length || 0,
      pages.length,
      linkCount,
      pages.length > 0,
      Boolean(corpus?.indexes?.denseEmbedder),
    ),
    updates: pages.map((page) => ({
      title: page.title,
      source: page.sourceRefs[0] || page.pageId,
      sourceKind: page.pageId.startsWith('syntheses/') ? 'problem' : 'text',
      status: page.status,
      tone: 'information',
      pageId: page.pageId,
    })),
    engine: {
      denseEmbedder: Boolean(corpus?.indexes?.denseEmbedder),
      synthesis: synthesisMode(pages),
      indexes: ['bm25', 'tfidf', 'link_graph', 'dense'].filter(
        (name) =>
          (name !== 'link_graph' || corpus?.indexes?.linkGraph) &&
          (name !== 'dense' || corpus?.indexes?.denseEmbedder),
      ),
    },
  };
}

function pipelineSteps(raw, pages, links, indexed, dense = false) {
  return [
    { name: 'knowledge.stepRaw', detail: 'knowledge.stepCount', count: raw, done: raw > 0 },
    { name: 'knowledge.stepCompile', detail: 'knowledge.stepCount', count: pages, done: pages > 0 },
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
  return embedder?.kind === 'dense' && typeof embedder.embed === 'function';
}

function denseVector(embedder, text) {
  try {
    const vector = embedder.embed(text);
    if (!Array.isArray(vector) || vector.length === 0 || vector.some((value) => typeof value !== 'number')) {
      return null;
    }
    return vector;
  } catch {
    return null;
  }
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
  const width = Math.min(left.length, right.length);
  let score = 0;
  for (let index = 0; index < width; index += 1) {
    score += left[index] * right[index];
  }
  return score;
}

function extractRefs(text, documentId) {
  const refs = [];
  const seen = new Set();
  const add = (pageId, title) => {
    if (seen.has(pageId) || pageId.endsWith(`/${documentId}`)) {
      return;
    }
    seen.add(pageId);
    refs.push({ pageId, title });
  };
  for (const key of text.match(/\b[A-Z][A-Z0-9]+-\d+\b/g) || []) {
    if (key !== documentId) {
      add(`entities/${key}`, key);
    }
  }
  for (const version of text.match(/\b\d+\.\d+\.\d+\b/g) || []) {
    add(`entities/version-${version}`, version);
  }
  for (const code of text.match(/\b[45]\d{2}\b/g) || []) {
    add(`entities/http-${code}`, `HTTP ${code}`);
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

function distillSynthesis(model, document) {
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
    text = model.complete({
      title: document.title || document.id,
      locator: document.locator || document.id,
      text: document.text || '',
      evidence,
      hypotheses: (document.hypotheses || []).map((item) => ({
        title: item.title || '',
        status: item.status || 'unconfirmed',
      })),
    });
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
