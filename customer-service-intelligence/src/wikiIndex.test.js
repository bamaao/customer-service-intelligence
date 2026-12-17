import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compileCorpus, hybridSearch, readWikiPage } from './wikiCorpus.js';
import { buildDerivedIndex, createMemoryWikiIndex, createSqlWikiIndex, walkLinks, zeroInbound } from './wikiIndex.js';

const source = {
  id: 'PRB-7',
  source: 'problem',
  title: '升级到 3.2.1 后出现超时',
  text: '升级到 3.2.1 后 HTTP 504。见 SD-9。',
  locator: 'PRB-7',
  evidence: [{ id: 'EV-1', sourceObjectId: 'SD-9', summary: '订单超时' }],
  hypotheses: [],
};

test('the derived index stores postings, tag terms, and link snippets', async () => {
  const corpus = await compileCorpus([source]);
  const page = readWikiPage(corpus, 'sources/PRB-7');
  page.tags = [...page.tags, 'pooltimeout'];
  const index = buildDerivedIndex(corpus.pages);
  const posting = index.postings.find((row) => row.term === '504' && row.pageId === 'sources/PRB-7');
  const tagged = index.postings.find((row) => row.term === 'pooltimeout' && row.pageId === 'sources/PRB-7');
  const link = index.links.find((row) => row.sourceId === 'sources/PRB-7' && row.targetId === 'entities/SD-9');

  assert.ok(posting);
  assert.equal(posting.tf > 0, true);
  assert.ok(tagged);
  assert.match(link.contextSnippet, /\[\[entities\/SD-9\]\]/);
  assert.equal(index.documents.some((doc) => doc.pageId === 'wiki/index'), false);
  assert.equal(zeroInbound(index).includes('sources/PRB-7'), false);
});

test('link walk returns one hop out and two hops in either direction', () => {
  const links = [
    { sourceId: 'a', targetId: 'b', contextSnippet: 'a to b' },
    { sourceId: 'b', targetId: 'c', contextSnippet: 'b to c' },
  ];
  assert.deepEqual(walkLinks(links, 'a', { direction: 'out', hops: 1 }).map((row) => row.pageId), ['b']);
  assert.deepEqual(walkLinks(links, 'c', { direction: 'in', hops: 2 }).map((row) => row.pageId), ['b', 'a']);
  assert.equal(walkLinks(links, 'b', { direction: 'both', hops: 1 }).map((row) => row.pageId).sort().join(','), 'a,c');
});

test('search reads the postings index and ignores a hidden page', async () => {
  const corpus = await compileCorpus([
    source,
    { id: 'PRB-8', source: 'problem', title: '登录失败', text: '密码重置后无法登录。', locator: 'PRB-8', evidence: [], hypotheses: [] },
  ]);
  const index = buildDerivedIndex(corpus.pages);
  const wikiIndex = createMemoryWikiIndex(index);
  const hits = await hybridSearch(corpus, '504', { wikiIndex, limit: 5 });
  assert.equal(hits.some((hit) => hit.pageId === 'sources/PRB-7'), true);
  assert.equal((await wikiIndex.bm25(['登录失败'])).some((row) => row.pageId === 'sources/PRB-8'), true);

  const narrowed = createMemoryWikiIndex({
    ...index,
    postings: index.postings.filter((row) => row.pageId !== 'sources/PRB-7'),
    links: [],
  });
  const hidden = await hybridSearch(corpus, '504', { wikiIndex: narrowed, limit: 5 });
  assert.equal(hidden.some((hit) => hit.pageId === 'sources/PRB-7'), false);
});

test('sql replacement writes documents, postings, and links, and bm25 reads only the query terms', async () => {
  const calls = [];
  const sql = {
    prepare(query) {
      return {
        bindParams(...params) {
          return {
            execute: async () => {
              calls.push({ query, params });
              if (query.startsWith('SELECT COUNT')) {
                return { rows: [{ doc_count: 2, avg_len: 4 }] };
              }
              if (query.includes('FROM wiki_postings')) {
                return { rows: [{ term: '504', page_id: 'sources/PRB-7', tf: 2 }] };
              }
              if (query.includes('token_count')) {
                return { rows: [{ page_id: 'sources/PRB-7', token_count: 6 }] };
              }
              return { rows: [] };
            },
          };
        },
      };
    },
  };
  const store = createSqlWikiIndex(sql, async () => {});
  await store.replace(
    buildDerivedIndex([
      {
        pageId: 'sources/PRB-7',
        title: '超时',
        body: 'HTTP 504 [[entities/SD-9]]',
        tags: ['error_code'],
        status: 'knowledge.pageActive',
        sourceRefs: ['PRB-7'],
        links: ['entities/SD-9'],
      },
    ]),
  );
  assert.equal(calls.some((call) => call.query === 'DELETE FROM wiki_postings'), true);
  assert.equal(calls.some((call) => call.query.startsWith('INSERT INTO wiki_documents')), true);
  assert.equal(calls.some((call) => call.query.startsWith('INSERT INTO wiki_postings') && call.params.includes('504')), true);
  assert.equal(calls.some((call) => call.query.startsWith('INSERT INTO wiki_links') && call.params.includes('entities/SD-9')), true);

  calls.length = 0;
  const ranked = await store.bm25(['504', '登录失败']);
  assert.deepEqual(ranked, [{ pageId: 'sources/PRB-7', score: ranked[0].score }]);
  assert.equal(ranked[0].score > 0, true);
  assert.match(calls.find((call) => call.query.includes('FROM wiki_postings')).query, /term IN /);
  assert.deepEqual(calls.find((call) => call.query.includes('FROM wiki_postings')).params, ['504', '登录失败']);
});
