import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compileCorpus } from './wikiCorpus.js';
import { knowledgeObjects, LINT_REPORT_KEY, SCHEMA_KEY } from './knowledgeFiles.js';
import { createMemoryObjectStore } from './objectStore.js';

test('schema, lint report, raw text, and wiki pages are object store documents', async () => {
  const corpus = await compileCorpus([
    {
      id: 'PRB-7',
      source: 'problem',
      title: '超时',
      text: 'HTTP 504 [[entities/SD-9]]',
      locator: 'PRB-7',
      evidence: [],
      hypotheses: [],
    },
  ]);
  corpus.compiledAt = '2026-12-17T00:00:00.000Z';
  corpus.lint = {
    structural: {
      brokenLinks: [{ source: 'sources/PRB-7', target: 'entities/missing' }],
      orphans: ['entities/orphan'],
      danglingRaw: [{ pageId: 'sources/PRB-7', ref: 'missing-raw' }],
    },
    findings: [{ kind: 'conflict', pageIds: ['sources/PRB-7'], note: '两处超时结论不一致' }],
  };
  corpus.pages.push({
    pageId: 'concepts/service-结算',
    title: '结算',
    status: 'knowledge.pageActive',
    tags: ['service'],
    sourceRefs: ['PRB-7'],
    body: '结算服务。',
  });
  const objects = knowledgeObjects(corpus);
  const byKey = new Map(objects.map((item) => [item.key, item.body]));
  const store = createMemoryObjectStore();
  for (const item of objects) {
    await store.put(item.key, item.body, 'text/markdown');
  }

  assert.match(byKey.get(SCHEMA_KEY), /一份词条只写一个主题/);
  assert.doesNotMatch(byKey.get(SCHEMA_KEY), /编译/);
  assert.match(byKey.get(LINT_REPORT_KEY), /entities\/missing/);
  assert.match(byKey.get(LINT_REPORT_KEY), /两处超时结论不一致/);
  assert.match(byKey.get('knowledge-base/wiki/sources/PRB-7.md'), /page_id: sources\/PRB-7/);
  assert.match(byKey.get('knowledge-base/raw/PRB-7.md'), /HTTP 504/);
  assert.equal([...byKey.keys()].some((key) => key.startsWith('knowledge-base/wiki/concepts/service-')), true);
  assert.equal([...byKey.keys()].every((key) => /^[A-Za-z0-9._/-]+$/.test(key)), true);
  assert.match(await store.get(SCHEMA_KEY), /禁止|链接只能指向/);
});
