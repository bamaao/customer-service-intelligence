import { sql as forgeSql } from '@forge/sql';

import { applyMigrations } from './migration.js';

const K1 = 1.2;
const B = 0.75;
const TERM_LIMIT = 64;
const PAGE_LIMIT = 191;
const SNIPPET_LIMIT = 300;
const INSERT_BATCH = 40;

export function indexTokens(text) {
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

export function indexedText(page) {
  return `${page?.title || ''}\n${(page?.tags || []).join(' ')}\n${page?.body || ''}`;
}

export function buildDerivedIndex(pages = []) {
  const documents = [];
  const postings = [];
  const links = [];
  for (const page of pages) {
    if (!indexable(page)) {
      continue;
    }
    const tokens = indexTokens(indexedText(page)).map(clipTerm).filter(Boolean);
    const frequency = countTokens(tokens);
    documents.push({
      pageId: clipId(page.pageId),
      title: clip(page.title, 500),
      summary: clip(page.body, 180),
      sourceRefs: clip(JSON.stringify(page.sourceRefs || []), 2000),
      status: clip(page.status, 64),
      tokenCount: tokens.length,
      tags: clip((page.tags || []).join(' '), 500),
    });
    for (const [term, tf] of frequency) {
      postings.push({ term, pageId: clipId(page.pageId), tf });
    }
    const seen = new Set();
    for (const link of extractLinkRows(page)) {
      const key = `${link.sourceId}\n${link.targetId}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      links.push(link);
    }
  }
  const docCount = documents.length;
  const avgLength = docCount ? documents.reduce((sum, doc) => sum + doc.tokenCount, 0) / docCount : 1;
  return { documents, postings, links, docCount, avgLength: avgLength || 1 };
}

export function scoreBm25(index, terms) {
  const scores = new Map();
  const total = index?.docCount || 0;
  const average = index?.avgLength || 1;
  if (!total) {
    return [];
  }
  const grouped = index.postings instanceof Map ? index.postings : groupPostings(index.postings || []);
  const lengths = index.lengths instanceof Map ? index.lengths : new Map((index.documents || []).map((doc) => [doc.pageId, doc.tokenCount]));
  for (const term of terms) {
    const rows = grouped.get(clipTerm(term)) || [];
    if (rows.length === 0) {
      continue;
    }
    const idf = Math.log(1 + (total - rows.length + 0.5) / (rows.length + 0.5));
    for (const row of rows) {
      const length = lengths.get(row.pageId) || average;
      const denominator = row.tf + K1 * (1 - B + B * (length / average));
      scores.set(row.pageId, (scores.get(row.pageId) || 0) + idf * ((row.tf * (K1 + 1)) / denominator));
    }
  }
  return [...scores.entries()]
    .filter(([, score]) => score > 0)
    .map(([pageId, score]) => ({ pageId, score }))
    .sort((left, right) => right.score - left.score);
}

export function walkLinks(links, pageId, { direction = 'out', hops = 1 } = {}) {
  const maxHops = Math.min(Math.max(Number(hops) || 1, 1), 2);
  const mode = direction === 'in' || direction === 'both' ? direction : 'out';
  const seen = new Set([pageId]);
  let frontier = [pageId];
  const found = [];
  for (let hop = 1; hop <= maxHops; hop += 1) {
    const next = [];
    for (const id of frontier) {
      for (const link of links) {
        const forward = (mode === 'out' || mode === 'both') && link.sourceId === id;
        const backward = (mode === 'in' || mode === 'both') && link.targetId === id;
        if (!forward && !backward) {
          continue;
        }
        const other = forward ? link.targetId : link.sourceId;
        if (!other || seen.has(other)) {
          continue;
        }
        seen.add(other);
        next.push(other);
        found.push({
          pageId: other,
          hop,
          direction: forward ? 'out' : 'in',
          contextSnippet: link.contextSnippet || '',
        });
      }
    }
    frontier = next;
  }
  return found;
}

export function zeroInbound(index) {
  const inbound = new Set((index?.links || []).map((link) => link.targetId));
  return (index?.documents || []).map((doc) => doc.pageId).filter((pageId) => !inbound.has(pageId));
}

export function createMemoryWikiIndex(initial = emptyIndex()) {
  let current = initial;
  return {
    async replace(index) {
      current = index || emptyIndex();
    },
    async bm25(terms) {
      return scoreBm25(current, terms || []);
    },
    async outgoing(pageIds) {
      const ids = new Set(pageIds || []);
      return current.links.filter((link) => ids.has(link.sourceId));
    },
    async neighborhood(pageId, options) {
      return walkLinks(current.links, pageId, options);
    },
    async zeroInbound() {
      return zeroInbound(current);
    },
  };
}

export function createSqlWikiIndex(sql = forgeSql, ensure = applyMigrations) {
  return {
    async replace(index) {
      await ensure();
      const built = index || emptyIndex();
      await execute(sql, 'DELETE FROM wiki_postings');
      await execute(sql, 'DELETE FROM wiki_links');
      await execute(sql, 'DELETE FROM wiki_documents');
      await insertRows(
        sql,
        'INSERT INTO wiki_documents (page_id, title, summary, source_refs, status, token_count, tags) VALUES ',
        built.documents.map((doc) => [doc.pageId, doc.title, doc.summary, doc.sourceRefs, doc.status, doc.tokenCount, doc.tags]),
      );
      await insertRows(
        sql,
        'INSERT INTO wiki_postings (term, page_id, tf) VALUES ',
        built.postings.map((row) => [row.term, row.pageId, row.tf]),
      );
      await insertRows(
        sql,
        'INSERT INTO wiki_links (source_id, target_id, context_snippet) VALUES ',
        built.links.map((link) => [link.sourceId, link.targetId, link.contextSnippet]),
      );
    },
    async bm25(terms) {
      await ensure();
      const wanted = [...new Set((terms || []).map(clipTerm).filter(Boolean))].slice(0, 16);
      if (wanted.length === 0) {
        return [];
      }
      const stats = await execute(sql, 'SELECT COUNT(*) AS doc_count, AVG(token_count) AS avg_len FROM wiki_documents');
      const postings = await execute(
        sql,
        `SELECT term, page_id, tf FROM wiki_postings WHERE term IN (${wanted.map(() => '?').join(', ')})`,
        ...wanted,
      );
      const pageIds = [...new Set(postings.rows.map((row) => row.page_id))];
      const docs = pageIds.length
        ? await execute(
            sql,
            `SELECT page_id, token_count FROM wiki_documents WHERE page_id IN (${pageIds.map(() => '?').join(', ')})`,
            ...pageIds,
          )
        : { rows: [] };
      return scoreBm25(
        {
          docCount: Number(stats.rows[0]?.doc_count) || 0,
          avgLength: Number(stats.rows[0]?.avg_len) || 1,
          lengths: new Map(docs.rows.map((row) => [row.page_id, Number(row.token_count) || 0])),
          postings: groupPostings(postings.rows.map((row) => ({ term: row.term, pageId: row.page_id, tf: Number(row.tf) || 0 }))),
        },
        wanted,
      );
    },
    async outgoing(pageIds) {
      await ensure();
      const ids = [...new Set((pageIds || []).map(clipId).filter(Boolean))].slice(0, 20);
      if (ids.length === 0) {
        return [];
      }
      const result = await execute(
        sql,
        `SELECT source_id, target_id, context_snippet FROM wiki_links WHERE source_id IN (${ids.map(() => '?').join(', ')})`,
        ...ids,
      );
      return result.rows.map(linkRow);
    },
    async neighborhood(pageId, options = {}) {
      await ensure();
      const center = clipId(pageId);
      if (!center) {
        return [];
      }
      const maxHops = Math.min(Math.max(Number(options.hops) || 1, 1), 2);
      let frontier = [center];
      const seen = new Set([center]);
      const found = [];
      for (let hop = 1; hop <= maxHops; hop += 1) {
        const rows = await edgesFor(sql, frontier, options.direction || 'out');
        const next = [];
        for (const row of rows) {
          if (seen.has(row.pageId)) {
            continue;
          }
          seen.add(row.pageId);
          next.push(row.pageId);
          found.push({ ...row, hop });
        }
        frontier = next;
      }
      return found;
    },
    async zeroInbound() {
      await ensure();
      const result = await execute(
        sql,
        `SELECT page_id FROM wiki_documents WHERE page_id NOT IN (SELECT target_id FROM wiki_links)`,
      );
      return result.rows.map((row) => row.page_id);
    },
  };
}

function emptyIndex() {
  return { documents: [], postings: [], links: [], docCount: 0, avgLength: 1 };
}

function indexable(page) {
  if (!page?.pageId || page.pageId === 'wiki/index' || page.pageId === 'wiki/log') {
    return false;
  }
  if (String(page.pageId).startsWith('archive/')) {
    return false;
  }
  return !['knowledge.pageStale', 'knowledge.pageSuperseded', 'knowledge.pageArchived'].includes(page.status);
}

function extractLinkRows(page) {
  const body = String(page.body || '');
  const rows = [];
  const pattern = /\[\[([^\]\n]+)\]\]/g;
  let match = pattern.exec(body);
  while (match) {
    const target = clipId(match[1].trim());
    if (target) {
      const start = Math.max(0, match.index - 40);
      const end = Math.min(body.length, match.index + match[0].length + 40);
      rows.push({
        sourceId: clipId(page.pageId),
        targetId: target,
        contextSnippet: clip(body.slice(start, end).replace(/\s+/g, ' ').trim(), SNIPPET_LIMIT),
      });
    }
    match = pattern.exec(body);
  }
  for (const target of page.links || []) {
    const targetId = clipId(target);
    if (!targetId || rows.some((row) => row.targetId === targetId)) {
      continue;
    }
    rows.push({ sourceId: clipId(page.pageId), targetId, contextSnippet: '' });
  }
  return rows;
}

function groupPostings(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const list = grouped.get(row.term) || [];
    list.push({ pageId: row.pageId, tf: row.tf });
    grouped.set(row.term, list);
  }
  return grouped;
}

function countTokens(tokens) {
  const counts = new Map();
  for (const token of tokens) {
    counts.set(token, (counts.get(token) || 0) + 1);
  }
  return counts;
}

async function edgesFor(sql, pageIds, direction) {
  const ids = pageIds.filter(Boolean);
  if (ids.length === 0) {
    return [];
  }
  const marks = ids.map(() => '?').join(', ');
  const mode = direction === 'in' || direction === 'both' ? direction : 'out';
  const rows = [];
  if (mode === 'out' || mode === 'both') {
    const result = await execute(
      sql,
      `SELECT source_id, target_id, context_snippet FROM wiki_links WHERE source_id IN (${marks})`,
      ...ids,
    );
    rows.push(...result.rows.map((row) => ({ pageId: row.target_id, direction: 'out', contextSnippet: row.context_snippet || '' })));
  }
  if (mode === 'in' || mode === 'both') {
    const result = await execute(
      sql,
      `SELECT source_id, target_id, context_snippet FROM wiki_links WHERE target_id IN (${marks})`,
      ...ids,
    );
    rows.push(...result.rows.map((row) => ({ pageId: row.source_id, direction: 'in', contextSnippet: row.context_snippet || '' })));
  }
  return rows;
}

function linkRow(row) {
  return { sourceId: row.source_id, targetId: row.target_id, contextSnippet: row.context_snippet || '' };
}

async function insertRows(sql, prefix, rows) {
  for (let index = 0; index < rows.length; index += INSERT_BATCH) {
    const batch = rows.slice(index, index + INSERT_BATCH);
    const values = batch.map(() => `(${batch[0].map(() => '?').join(', ')})`).join(', ');
    await execute(sql, `${prefix}${values}`, ...batch.flat());
  }
}

function execute(sql, statement, ...params) {
  return sql.prepare(statement).bindParams(...params).execute();
}

function clip(value, limit) {
  return String(value ?? '').slice(0, limit);
}

function clipId(value) {
  return clip(value, PAGE_LIMIT).trim();
}

function clipTerm(value) {
  return clip(String(value ?? '').toLowerCase(), TERM_LIMIT);
}
