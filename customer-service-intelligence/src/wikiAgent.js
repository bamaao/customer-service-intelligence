import { createHash } from 'node:crypto';

const ENTITY_TYPES = new Set([
  'customer',
  'project',
  'version',
  'service',
  'component',
  'ticket',
  'incident',
  'bug',
  'pull_request',
  'commit',
  'runbook',
  'error_code',
  'symptom',
  'problem',
  'knowledge',
]);
const FINDING_KINDS = new Set(['stale', 'conflict', 'overlap']);
const QUERY_STEPS = 8;

export function ingestDocument(document) {
  return {
    id: document.id,
    source: document.source,
    title: document.title || document.id,
    locator: document.locator || document.id,
    text: String(document.text || ''),
    evidence: (document.evidence || []).map((item) => ({
      id: item.sourceObjectId || item.id || '',
      summary: String(item.summary || ''),
    })),
    hypotheses: (document.hypotheses || []).map((item) => ({
      title: item.title || '',
      status: item.status === 'Confirmed' ? 'Confirmed' : 'unconfirmed',
    })),
  };
}

export function applyIngest(pages, documents = [], proposal) {
  const byId = new Map(documents.filter((document) => document?.id && !document.stale).map((document) => [document.id, document]));
  const revisions = Array.isArray(proposal?.revisions) ? proposal.revisions : [];
  const entries = [];
  for (const revision of revisions) {
    const document = byId.get(revision?.documentId);
    if (!document) {
      continue;
    }
    const locator = document.locator || document.id;
    const pageIds = [];
    if (applySynthesis(pages, document, revision?.synthesis, locator)) {
      pageIds.push(`syntheses/${document.id}`);
    }
    for (const entity of Array.isArray(revision?.entities) ? revision.entities : []) {
      const pageId = applyEntity(pages, document, entity, locator);
      if (pageId) {
        pageIds.push(pageId);
      }
    }
    for (const claim of Array.isArray(revision?.claims) ? revision.claims : []) {
      const pageId = applyClaim(pages, document, claim, locator);
      if (pageId) {
        pageIds.push(pageId);
      }
    }
    if (pageIds.length > 0) {
      entries.push({ action: 'ingest', documentId: document.id, pageIds });
    }
  }
  return entries;
}

export function structuralLint(corpus) {
  const pages = corpus?.pages || [];
  const ids = new Set(pages.map((page) => page.pageId));
  const inbound = new Map(pages.map((page) => [page.pageId, 0]));
  const brokenLinks = [];
  for (const page of pages) {
    for (const target of page.links || []) {
      if (!ids.has(target)) {
        brokenLinks.push({ source: page.pageId, target });
        continue;
      }
      inbound.set(target, (inbound.get(target) || 0) + 1);
    }
  }
  const rawKeys = new Set();
  for (const item of corpus?.raw || []) {
    if (item?.id) {
      rawKeys.add(item.id);
    }
    if (item?.locator) {
      rawKeys.add(item.locator);
    }
  }
  const orphans = pages
    .filter((page) => page.pageId !== 'wiki/index' && page.pageId !== 'wiki/log' && (inbound.get(page.pageId) || 0) === 0)
    .map((page) => page.pageId);
  const danglingRaw = [];
  for (const page of pages) {
    for (const ref of page.sourceRefs || []) {
      if (ref && !rawKeys.has(ref)) {
        danglingRaw.push({ pageId: page.pageId, ref });
      }
    }
  }
  return { brokenLinks, orphans, danglingRaw };
}

export function acceptFindings(pages, proposal) {
  const ids = new Set((pages || []).map((page) => page.pageId));
  const findings = [];
  for (const item of (Array.isArray(proposal?.findings) ? proposal.findings : []).slice(0, 8)) {
    const pageIds = Array.isArray(item?.pageIds) ? [...new Set(item.pageIds.filter((pageId) => ids.has(pageId)))] : [];
    const note = String(item?.note || '').trim();
    if (!FINDING_KINDS.has(item?.kind) || pageIds.length === 0 || !note) {
      continue;
    }
    findings.push({ kind: item.kind, pageIds, note: note.slice(0, 500) });
  }
  return findings;
}

export async function runQuery({ corpus, query, embedder, vectorIndex, wikiIndex, model, search, readPage, expand, inspect }) {
  const hits = await search(corpus, query, { embedder, vectorIndex, wikiIndex, limit: 5 });
  if (typeof model?.route !== 'function' || hits.length === 0) {
    return { hits, answer: null, trace: [] };
  }
  let expanded = [];
  let raw = null;
  let expandCount = 0;
  let rawCount = 0;
  let rawChecked = false;
  const trace = [];
  for (let step = 1; step <= QUERY_STEPS; step += 1) {
    const allowedCitations = [...citationSet(hits, expanded, raw)];
    let decision;
    try {
      decision = await model.route({
        step,
        query,
        hits: hits.map(summarizeHit),
        pages: readBodies(readPage, corpus, hits.slice(0, 2)),
        expanded: expanded.map(summarizeHit),
        raw: raw ? { locator: raw.locator || raw.id, text: String(raw.text || '').slice(0, 800) } : null,
        allowedCitations,
      });
    } catch {
      break;
    }
    const action = decision?.action;
    trace.push({ step, action: action || 'invalid' });
    if (action === 'expand' && expandCount < 2) {
      expandCount += 1;
      const center = expanded[0]?.pageId || hits[0].pageId;
      const next = (await expand(corpus, center, 2) || []).slice(0, 6);
      expanded = [...expanded, ...next.filter((item) => !expanded.some((seen) => seen.pageId === item.pageId))];
      continue;
    }
    if (action === 'raw' && rawCount < 2) {
      rawCount += 1;
      rawChecked = true;
      const locator = decision.locator || (hits[0].sourceRefs || [])[0];
      raw = locator ? inspect(corpus, locator) : null;
      continue;
    }
    if (action === 'answer' && typeof decision.text === 'string') {
      const cites = citedSources(decision.text);
      const allowed = new Set(allowedCitations);
      const numeric = /\d/.test(decision.text.replace(/\[来源:\s*[^\]]+\]/g, ''));
      if (numeric && !rawChecked) {
        trace.push({ step, action: 'rejected' });
        return { hits, answer: null, trace };
      }
      if (cites.length > 0 && cites.every((cite) => allowed.has(cite))) {
        return {
          hits,
          answer: { text: decision.text.trim(), distillation: 'model', status: 'unconfirmed', steps: step },
          trace,
        };
      }
      trace.push({ step, action: 'rejected' });
      return { hits, answer: null, trace };
    }
    break;
  }
  return { hits, answer: null, trace };
}

export function acceptWriteBack(corpus, text) {
  const body = typeof text === 'string' ? text.trim() : '';
  const cites = citedSources(body);
  const rawKeys = new Set();
  for (const item of corpus?.raw || []) {
    if (item?.id) {
      rawKeys.add(item.id);
    }
    if (item?.locator) {
      rawKeys.add(item.locator);
    }
  }
  const accepted = cites.filter((cite) => rawKeys.has(cite));
  if (!body || accepted.length === 0 || accepted.length !== cites.length) {
    return null;
  }
  const digest = createHash('sha256').update(body).digest('hex').slice(0, 12);
  return {
    pageId: `syntheses/query-${digest}`,
    title: body.slice(0, 40),
    status: 'knowledge.pageActive',
    sourceRefs: accepted,
    tags: ['synthesis', 'inference'],
    links: [],
    relations: [],
    distillation: 'model',
    body: `未经确认的查询综合，不是已验证事实。\n\n${body}`,
  };
}

function applySynthesis(pages, document, text, locator) {
  const synthesis = typeof text === 'string' ? text.trim() : '';
  if (!synthesis) {
    return false;
  }
  const evidenceIds = (document.evidence || []).map((item) => item.sourceObjectId || item.id).filter(Boolean);
  if (![locator, ...evidenceIds].every((id) => synthesis.includes(id))) {
    return false;
  }
  const confirmed = (document.hypotheses || []).some((item) => item.status === 'Confirmed');
  if (!confirmed && /已确认|\bconfirmed\b/i.test(synthesis)) {
    return false;
  }
  const sourceId = `sources/${document.id}`;
  const pageId = `syntheses/${document.id}`;
  const existing = pages.get(pageId);
  const links = existing?.links?.length ? existing.links : [sourceId];
  pages.set(pageId, {
    pageId,
    title: document.title || document.id,
    status: 'knowledge.pageActive',
    sourceRefs: [locator],
    tags: [...new Set([...(existing?.tags || ['synthesis', document.source || 'source']), 'inference'])],
    links,
    relations: [{ type: 'evidenced_by', target: sourceId }],
    distillation: 'model',
    body: ['未经确认的模型整理，不是已验证事实。', '', synthesis, '', linkLine(links)].join('\n'),
  });
  return true;
}

function applyEntity(pages, document, entity, locator) {
  if (!ENTITY_TYPES.has(entity?.type)) {
    return null;
  }
  const note = typeof entity?.note === 'string' ? entity.note.trim() : '';
  if (!note.includes(locator)) {
    return null;
  }
  const id = entity.id || entity.title;
  if (!id) {
    return null;
  }
  const pageId = `entities/${entity.type}-${slug(id)}`;
  const sourceId = `sources/${document.id}`;
  if (!pages.has(pageId)) {
    pages.set(pageId, {
      pageId,
      title: entity.title || String(id),
      status: 'knowledge.pageActive',
      sourceRefs: [locator],
      tags: ['entity', entity.type],
      links: [sourceId],
      relations: [{ type: 'mentioned_by', target: sourceId }],
      body: [note, '这条实体说明来自模型整理，不是已验证事实。', linkLine([sourceId])].join('\n'),
    });
  }
  const source = pages.get(sourceId);
  if (source && !(source.links || []).includes(pageId)) {
    source.links = [...(source.links || []), pageId];
    source.body = `${source.body || ''}\n${linkLine([pageId])}`;
  }
  return pageId;
}

function applyClaim(pages, document, claim, locator) {
  const text = typeof claim?.text === 'string' ? claim.text.trim() : '';
  if (!text.includes(locator)) {
    return null;
  }
  const pageId = `claims/${document.id}/${claimKey(claim.id || text.slice(0, 24))}`;
  if (pages.get(pageId)?.status === 'knowledge.claimConfirmed') {
    return null;
  }
  const sourceId = `sources/${document.id}`;
  pages.set(pageId, {
    pageId,
    title: text.slice(0, 80),
    status: 'knowledge.claimRecorded',
    sourceRefs: [locator],
    tags: ['claim'],
    links: [sourceId],
    relations: [{ type: 'evidenced_by', target: sourceId }],
    body: ['这条主张来自模型整理，不是已验证事实。', text, `定位：${locator}`, linkLine([sourceId])].join('\n'),
  });
  return pageId;
}

function citationSet(hits, expanded, raw) {
  const values = [];
  for (const hit of [...hits, ...expanded]) {
    values.push(...(hit?.sourceRefs || []), hit?.pageId);
  }
  if (raw?.id) {
    values.push(raw.id);
  }
  if (raw?.locator) {
    values.push(raw.locator);
  }
  return new Set(values.filter(Boolean));
}

function citedSources(text) {
  return [...String(text).matchAll(/\[来源:\s*([^\]]+?)\]/g)].map((match) => match[1].trim());
}

function summarizeHit(hit) {
  return { pageId: hit.pageId, title: hit.title, sourceRefs: hit.sourceRefs || [] };
}

function readBodies(readPage, corpus, hits) {
  if (typeof readPage !== 'function') {
    return [];
  }
  return hits
    .map((hit) => readPage(corpus, hit.pageId))
    .filter(Boolean)
    .map((page) => ({ pageId: page.pageId, body: String(page.body || '').slice(0, 800) }));
}

function linkLine(pageIds) {
  return pageIds.map((pageId) => `[[${pageId}]]`).join(' ');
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

function claimKey(value) {
  return String(value ?? '').replace(/[^\p{L}\p{N}_.-]+/gu, '_') || 'claim';
}
