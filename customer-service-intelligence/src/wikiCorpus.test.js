import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  compileCorpus,
  emptyKnowledge,
  expandLinks,
  hybridSearch,
  inspectRaw,
  projectKnowledge,
  readWikiPage,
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

test('a problem compiles into linked wiki pages and hybrid search returns that source', () => {
  const corpus = compileCorpus([
    source,
    { id: 'PRB-8', source: 'problem', title: '登录失败', text: '密码重置后无法登录。', locator: 'PRB-8', evidence: [], hypotheses: [] },
  ]);
  const compiled = readWikiPage(corpus, 'sources/PRB-7');
  const entity = readWikiPage(corpus, 'entities/SD-9');
  const synthesis = readWikiPage(corpus, 'syntheses/PRB-7');
  const hits = hybridSearch(corpus, '504');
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
  assert.equal(hits[0].sourceRefs.includes('PRB-7'), true);
  assert.equal(expanded.some((page) => page.pageId === 'entities/SD-9'), true);
  assert.match(inspectRaw(corpus, 'PRB-7').text, /504/);
  assert.equal(view.compiled, true);
  assert.equal(view.engine.denseEmbedder, false);
  assert.equal(view.engine.indexes.includes('bm25'), true);
  assert.equal(JSON.stringify(view).includes('2486'), false);
});

test('a model distills the synthesis and keeps source citations, otherwise rules stay', () => {
  const cited = compileCorpus([source], {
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

  const dropped = compileCorpus([source], {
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

  const rules = compileCorpus([source]);
  assert.equal(readWikiPage(rules, 'syntheses/PRB-7').distillation, 'rules');
  assert.equal(projectKnowledge(rules).engine.synthesis, 'rules');
});

test('only a dense embedder is labeled dense and joins bm25 plus the link graph', () => {
  const embedder = {
    kind: 'dense',
    embed(text) {
      return String(text).includes('504') ? [1, 0] : [0, 1];
    },
  };
  const corpus = compileCorpus(
    [
      source,
      { id: 'PRB-8', source: 'problem', title: '登录失败', text: '密码重置后无法登录。', locator: 'PRB-8', evidence: [], hypotheses: [] },
    ],
    { embedder },
  );
  const page = readWikiPage(corpus, 'sources/PRB-7');
  const view = projectKnowledge(corpus);
  const hits = hybridSearch(corpus, '504', { embedder });

  assert.equal(page.vectorKind, 'dense');
  assert.deepEqual(page.vector, [1, 0]);
  assert.equal(corpus.indexes.denseEmbedder, true);
  assert.equal(view.engine.denseEmbedder, true);
  assert.equal(view.engine.indexes.includes('bm25'), true);
  assert.equal(view.engine.indexes.includes('dense'), true);
  assert.equal(view.engine.indexes.includes('link_graph'), true);
  assert.equal(hits[0].sourceRefs.includes('PRB-7'), true);
  assert.equal(hits.some((hit) => hit.pageId === 'entities/SD-9'), true);

  const hashed = compileCorpus([source], { embedder: { kind: 'term-hash', embed: () => [1, 0, 0] } });
  assert.equal(hashed.indexes.denseEmbedder, false);
  assert.equal(readWikiPage(hashed, 'sources/PRB-7').vector, undefined);
  assert.equal(projectKnowledge(hashed).engine.indexes.includes('dense'), false);
});

test('an empty corpus is not presented as a compiled wiki', () => {
  const view = emptyKnowledge('no_corpus');
  assert.equal(view.compiled, false);
  assert.equal(view.metrics.every((metric) => metric.value === 0), true);
  assert.equal(view.updates.length, 0);
  assert.equal(view.engine.indexes.length, 0);
  assert.equal(JSON.stringify(view).includes('2486'), false);
});
