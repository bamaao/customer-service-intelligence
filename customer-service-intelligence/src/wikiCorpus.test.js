import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  compileCorpus,
  documentsFromProblems,
  documentsFromRecordedChanges,
  emptyKnowledge,
  expandLinks,
  hybridSearch,
  inspectRaw,
  mergeScheduledSources,
  normalizeUpload,
  projectKnowledge,
  readWikiPage,
  uploadFromFile,
  withStaleLiveDocuments,
} from './wikiCorpus.js';

const source = {
  id: 'PRB-7',
  source: 'problem',
  title: '升级到 3.2.1 后出现超时',
  text: '升级到 3.2.1 后 HTTP 504。见 SD-9。',
  locator: 'PRB-7',
  evidence: [{ id: 'EV-1', sourceObjectId: 'SD-9', summary: '订单超时' }],
  hypotheses: [
    { id: 'HYP-1', title: '连接池耗尽', status: 'Confirmed', confirmer: 'Ada', confirmationBasis: '错误率下降' },
    { id: 'HYP-2', title: '网络抖动', status: 'Proposed' },
  ],
};

test('a problem compiles into linked wiki pages and hybrid search returns that source', async () => {
  const corpus = await compileCorpus([
    source,
    { id: 'PRB-8', source: 'problem', title: '登录失败', text: '密码重置后无法登录。', locator: 'PRB-8', evidence: [], hypotheses: [] },
  ]);
  const compiled = readWikiPage(corpus, 'sources/PRB-7');
  const entity = readWikiPage(corpus, 'entities/SD-9');
  const synthesis = readWikiPage(corpus, 'syntheses/PRB-7');
  const hits = await hybridSearch(corpus, '504');
  const expanded = expandLinks(corpus, 'sources/PRB-7', 1);
  const view = projectKnowledge(corpus);

  assert.equal(compiled.sourceRefs[0], 'PRB-7');
  assert.equal(compiled.links.includes('entities/SD-9'), true);
  assert.equal(compiled.links.includes('entities/version-3.2.1'), true);
  assert.equal(compiled.links.includes('entities/http-504'), true);
  assert.equal(entity.links.includes('sources/PRB-7'), true);
  assert.match(synthesis.body, /来源记录的事实/);
  assert.match(synthesis.body, /SD-9/);
  assert.match(synthesis.body, /确认人：Ada/);
  assert.match(synthesis.body, /依据：错误率下降/);
  assert.match(synthesis.body, /未经确认的假设/);
  assert.match(synthesis.body, /网络抖动/);
  assert.equal(synthesis.body.indexOf('网络抖动') > synthesis.body.indexOf('未经确认的假设'), true);
  const recorded = readWikiPage(corpus, 'claims/PRB-7/EV-1');
  const confirmed = readWikiPage(corpus, 'claims/PRB-7/HYP-1');
  const openClaim = readWikiPage(corpus, 'claims/PRB-7/HYP-2');
  assert.equal(hits[0].sourceRefs.includes('PRB-7'), true);
  assert.equal((await hybridSearch(corpus, '504', 12)).some((hit) => hit.pageId === 'entities/SD-9'), true);
  assert.equal(expanded.some((page) => page.pageId === 'entities/SD-9'), true);
  assert.equal(recorded.status, 'knowledge.claimRecorded');
  assert.match(recorded.body, /不是已验证事实/);
  assert.match(recorded.body, /订单超时/);
  assert.equal(confirmed.status, 'knowledge.claimConfirmed');
  assert.match(confirmed.body, /确认人：Ada/);
  assert.equal(openClaim.status, 'knowledge.claimUnconfirmed');
  assert.equal(view.engine.indexes.includes('link_graph'), true);
  assert.equal(view.engine.vector, 'not_configured');
  assert.equal(view.engine.ontology.includes('ticket'), true);
  assert.equal(view.engine.ontology.includes('error_code'), true);
  assert.match(inspectRaw(corpus, 'PRB-7').text, /504/);
  assert.equal(view.compiled, true);
  assert.equal(view.engine.denseEmbedder, false);
  assert.equal(view.engine.indexes.includes('bm25'), true);
  assert.equal(JSON.stringify(view).includes('2486'), false);
});

test('a model distills the synthesis and keeps source citations, otherwise rules stay', async () => {
  const cited = await compileCorpus([source], {
    model: {
      complete(input) {
        return `超时发生在升级之后。[来源: ${input.locator}] [来源: ${input.evidence[0].id}]`;
      },
    },
  });
  const synthesis = readWikiPage(cited, 'syntheses/PRB-7');
  assert.equal(synthesis.distillation, 'model');
  assert.match(synthesis.body, /\[来源: PRB-7\]/);
  assert.match(synthesis.body, /\[来源: SD-9\]/);
  assert.equal(projectKnowledge(cited).engine.synthesis, 'model');

  const dropped = await compileCorpus([source], {
    model: {
      complete() {
        return '连接池可能耗尽。';
      },
    },
  });
  const fallback = readWikiPage(dropped, 'syntheses/PRB-7');
  assert.equal(fallback.distillation, 'rules');
  assert.match(fallback.body, /来源记录的事实/);
  assert.match(fallback.body, /SD-9/);
  assert.equal(projectKnowledge(dropped).engine.synthesis, 'rules');

  const rules = await compileCorpus([source]);
  assert.equal(readWikiPage(rules, 'syntheses/PRB-7').distillation, 'rules');
  assert.equal(projectKnowledge(rules).engine.synthesis, 'rules');
});

test('only a dense embedder is labeled dense and joins bm25 plus the link graph', async () => {
  const embedder = {
    kind: 'dense',
    embed(text) {
      return String(text).includes('504') ? [1, 0] : [0, 1];
    },
  };
  const corpus = await compileCorpus(
    [
      source,
      { id: 'PRB-8', source: 'problem', title: '登录失败', text: '密码重置后无法登录。', locator: 'PRB-8', evidence: [], hypotheses: [] },
    ],
    { embedder },
  );
  const page = readWikiPage(corpus, 'sources/PRB-7');
  const view = projectKnowledge(corpus);
  const hits = await hybridSearch(corpus, '504', { embedder, limit: 12 });

  assert.equal(page.vectorKind, 'dense');
  assert.deepEqual(page.vector, [1, 0]);
  assert.equal(corpus.indexes.denseEmbedder, true);
  assert.equal(view.engine.denseEmbedder, true);
  assert.equal(view.engine.indexes.includes('bm25'), true);
  assert.equal(view.engine.indexes.includes('dense'), true);
  assert.equal(view.engine.indexes.includes('link_graph'), true);
  assert.equal(hits[0].sourceRefs.includes('PRB-7'), true);
  assert.equal(hits.some((hit) => hit.pageId === 'entities/SD-9'), true);

  const hashed = await compileCorpus([source], { embedder: { kind: 'term-hash', embed: () => [1, 0, 0] } });
  assert.equal(hashed.indexes.denseEmbedder, false);
  assert.equal(readWikiPage(hashed, 'sources/PRB-7').vector, undefined);
  assert.equal(projectKnowledge(hashed).engine.indexes.includes('dense'), false);
});

test('a missing live source stays in the corpus as stale and drops out of search', async () => {
  const corpus = await compileCorpus(
    withStaleLiveDocuments(
      [{ id: 'confluence-1', source: 'confluence', title: '旧页面', text: '旧的连接池说明', locator: 'confluence:1', confluenceId: '1' }],
      [source],
    ),
  );
  const stale = readWikiPage(corpus, 'sources/confluence-1');
  assert.equal(stale.status, 'knowledge.pageStale');
  assert.equal((await hybridSearch(corpus, '连接池')).some((hit) => hit.pageId === 'sources/confluence-1'), false);
  const kept = mergeScheduledSources(corpus.raw, [source]);
  assert.equal(kept.some((item) => item.id === 'confluence-1' && item.stale === true), true);
});

test('a recorded pull request becomes a source without reading a repository', async () => {
  const documents = documentsFromRecordedChanges([
    { id: 'PRB-1', evidence: [{ evidenceType: 'pull_request', sourceObjectId: 'PR-9', summary: 'Config commit' }] },
  ]);
  const corpus = await compileCorpus(documents);
  const page = readWikiPage(corpus, 'sources/pr-PR-9');
  assert.equal(page.tags.includes('pull_request'), true);
  assert.equal(projectKnowledge(corpus).engine.bitbucket, 'recorded_evidence');
  assert.match(inspectRaw(corpus, 'bitbucket:PR-9').text, /Config commit/);
});

test('a customer recorded on a problem becomes a customer entity', async () => {
  const [document] = documentsFromProblems([
    { id: 'PRB-1', summary: '超时', organization: { id: 'acme', name: 'Acme' }, evidence: [], hypotheses: [] },
  ]);
  const page = readWikiPage(await compileCorpus([document]), 'entities/customer-acme');
  assert.equal(page.tags.includes('customer'), true);
  assert.equal(page.title, 'Acme');
});

test('stored vectors are ignored when the query embedder is a different model', async () => {
  const embedder = {
    kind: 'dense',
    model: 'cloudflare:@cf/baai/bge-m3',
    embed: () => [1, 0],
  };
  const corpus = await compileCorpus([source], { embedder });
  const same = await hybridSearch(corpus, 'zzzz', { embedder, limit: 5 });
  const other = await hybridSearch(corpus, 'zzzz', {
    embedder: { kind: 'dense', model: 'google:gemini-embedding-2', embed: () => [1, 0] },
    limit: 5,
  });
  assert.equal(corpus.indexes.denseModel, 'cloudflare:@cf/baai/bge-m3');
  assert.equal(same.some((hit) => hit.pageId === 'sources/PRB-7'), true);
  assert.equal(other.some((hit) => hit.pageId === 'sources/PRB-7'), false);
});

test('an upload stores text and rejects a non-text file', async () => {
  const pasted = normalizeUpload({ title: '现场记录', text: '订单超时', at: '2026-12-17T01:00:00.000Z' });
  assert.equal(pasted.source, 'upload');
  assert.match(pasted.text, /订单超时/);
  const file = uploadFromFile(
    { name: 'note.txt', type: 'text/plain', data: Buffer.from('池超时', 'utf8').toString('base64') },
    '2026-12-17T01:00:00.000Z',
  );
  assert.equal(file.text, '池超时');
  assert.equal(file.title, 'note');
  assert.throws(
    () => uploadFromFile({ name: 'scan.pdf', type: 'application/pdf', data: Buffer.from('%PDF').toString('base64') }, '2026-12-17T01:00:00.000Z'),
    /text/,
  );
});

test('an empty corpus is not presented as a compiled wiki', async () => {
  const view = emptyKnowledge('no_corpus');
  assert.equal(view.compiled, false);
  assert.equal(view.metrics.every((metric) => metric.value === 0), true);
  assert.equal(view.updates.length, 0);
  assert.equal(view.engine.indexes.length, 0);
  assert.equal(JSON.stringify(view).includes('2486'), false);
});
