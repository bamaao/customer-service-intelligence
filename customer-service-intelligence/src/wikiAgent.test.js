import assert from 'node:assert/strict';
import { test } from 'node:test';

import { auditWiki, compileCorpus, expandLinks, hybridSearch, inspectRaw, projectKnowledge, readWikiPage } from './wikiCorpus.js';
import { acceptWriteBack, runQuery, structuralLint } from './wikiAgent.js';

const source = {
  id: 'PRB-7',
  source: 'problem',
  title: '升级到 3.2.1 后出现超时',
  text: '订单在 3.2.1 返回 HTTP 504，关联 SD-9。',
  locator: 'PRB-7',
  evidence: [{ id: 'EV-1', sourceObjectId: 'SD-9', summary: '订单超时' }],
  hypotheses: [{ id: 'H-1', title: '连接池耗尽', status: 'Proposed' }],
};

test('ingest reads each changed source in full and the related wiki page in full', async () => {
  const tail = `尾部-${'甲'.repeat(2000)}`;
  const seen = [];
  await compileCorpus(
    [
      { id: 'A', source: 'upload', title: 'pool', text: `pool ${tail}`, locator: 'upload:A' },
      { id: 'B', source: 'upload', title: 'pool', text: 'see pool', locator: 'upload:B' },
      { id: 'C', source: 'upload', title: '丙', text: '丙的全文', locator: 'upload:C' },
      { id: 'D', source: 'upload', title: '丁', text: '丁的全文', locator: 'upload:D' },
      { id: 'E', source: 'upload', title: '戊', text: '戊的全文', locator: 'upload:E' },
    ],
    {
      model: {
        async ingest(input) {
          seen.push(input);
          return { revisions: [] };
        },
      },
    },
  );

  assert.equal(seen.length, 5);
  assert.equal(seen[0].document.text.includes(tail), true);
  const related = seen[1].related.find((page) => page.pageId === 'sources/A');
  assert.equal(related.body.includes(tail), true);
});

test('ingest keeps a cited synthesis and drops an uncited or confirming one', async () => {
  let audits = 0;
  const cited = await compileCorpus([source], {
    model: {
      id: 'cloudflare:@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      async ingest() {
        return {
          revisions: [
            {
              documentId: 'PRB-7',
              synthesis: '超时记录在升级之后。[来源: PRB-7] [来源: SD-9]',
              entities: [{ type: 'service', id: 'checkout', title: '结账', note: '结账超时。[来源: PRB-7]' }],
              claims: [{ id: 'pool', text: '有人怀疑连接池。[来源: PRB-7]', status: 'confirmed' }],
            },
          ],
        };
      },
      async audit() {
        audits += 1;
        return {
          findings: [
            { kind: 'conflict', pageIds: ['syntheses/PRB-7', 'missing/page'], note: '综合和原文对超时时刻不一致。' },
            { kind: 'stale', pageIds: ['missing/page'], note: '丢掉' },
          ],
        };
      },
    },
  });
  const synthesis = readWikiPage(cited, 'syntheses/PRB-7');
  assert.equal(synthesis.distillation, 'model');
  assert.match(synthesis.body, /不是已验证事实/);
  assert.match(synthesis.body, /\[来源: PRB-7\]/);
  const entity = readWikiPage(cited, 'entities/service-checkout');
  assert.match(entity.body, /\[来源: PRB-7\]/);
  assert.equal(readWikiPage(cited, 'sources/PRB-7').links.includes('entities/service-checkout'), true);
  const claim = readWikiPage(cited, 'claims/PRB-7/pool');
  assert.equal(claim.status, 'knowledge.claimRecorded');
  assert.match(claim.body, /不是已验证事实/);
  assert.equal(projectKnowledge(cited).engine.compiler, 'llama-3.3-70b');
  assert.equal(projectKnowledge(cited).engine.synthesis, 'model');
  assert.equal(audits, 0);
  assert.equal(cited.lint.findings.length, 0);
  const audited = await auditWiki(cited, {
    async audit() {
      return {
        findings: [
          { kind: 'conflict', pageIds: ['syntheses/PRB-7', 'missing/page'], note: '综合和原文对超时时刻不一致。' },
          { kind: 'stale', pageIds: ['missing/page'], note: '丢掉' },
        ],
      };
    },
  });
  assert.equal(audited.findings.length, 1);
  assert.deepEqual(audited.findings[0].pageIds, ['syntheses/PRB-7']);
  assert.equal(cited.lint.structural.brokenLinks.length, 0);

  const dropped = await compileCorpus([source], {
    model: {
      async ingest() {
        return { revisions: [{ documentId: 'PRB-7', synthesis: '根因已确认是连接池。' }] };
      },
    },
  });
  assert.equal(readWikiPage(dropped, 'syntheses/PRB-7').distillation, 'rules');
  assert.match(readWikiPage(dropped, 'syntheses/PRB-7').body, /未经确认的假设/);
});

test('structural lint reports a broken link, an isolated page, and a missing raw ref', () => {
  const lint = structuralLint({
    raw: [{ id: 'PRB-7', locator: 'PRB-7', text: '504' }],
    pages: [
      { pageId: 'sources/PRB-7', links: ['entities/missing'], sourceRefs: ['PRB-7'] },
      { pageId: 'entities/orphan', links: [], sourceRefs: ['gone'] },
    ],
  });
  assert.deepEqual(lint.brokenLinks, [{ source: 'sources/PRB-7', target: 'entities/missing' }]);
  assert.deepEqual(lint.orphans, ['sources/PRB-7', 'entities/orphan']);
  assert.deepEqual(lint.danglingRaw, [{ pageId: 'entities/orphan', ref: 'gone' }]);
});

test('query expands and checks raw within eight steps, then keeps only a fully cited answer', async () => {
  const corpus = await compileCorpus([source]);
  const steps = [];
  const routed = await runQuery({
    corpus,
    query: '504',
    model: {
      async route(input) {
        steps.push(input.step);
        if (input.expanded.length === 0) {
          return { action: 'expand' };
        }
        if (!input.raw) {
          return { action: 'raw' };
        }
        return { action: 'answer', text: `504 出现在原文。[来源: ${input.allowedCitations[0]}]` };
      },
    },
    search: hybridSearch,
    readPage: readWikiPage,
    expand: expandLinks,
    inspect: inspectRaw,
  });
  assert.deepEqual(steps, [1, 2, 3]);
  assert.equal(routed.hits.length > 0, true);
  assert.match(routed.answer.text, /\[来源: PRB-7\]/);
  assert.equal(routed.answer.status, 'unconfirmed');

  const rejected = await runQuery({
    corpus,
    query: '504',
    model: { async route() { return { action: 'answer', text: '连接池耗尽。[来源: 不存在]' }; } },
    search: hybridSearch,
    readPage: readWikiPage,
    expand: expandLinks,
    inspect: inspectRaw,
  });
  assert.equal(rejected.answer, null);
  assert.equal(rejected.hits.length > 0, true);

  const rules = await runQuery({
    corpus,
    query: '504',
    search: hybridSearch,
    readPage: readWikiPage,
    expand: expandLinks,
    inspect: inspectRaw,
  });
  assert.equal(rules.answer, null);

  const numeric = await runQuery({
    corpus,
    query: '504',
    model: { async route() { return { action: 'answer', text: '504 出现在原文。[来源: PRB-7]' }; } },
    search: hybridSearch,
    readPage: readWikiPage,
    expand: expandLinks,
    inspect: inspectRaw,
  });
  assert.equal(numeric.answer, null);
  assert.equal(numeric.trace.some((item) => item.action === 'rejected'), true);

  const citedOnly = await runQuery({
    corpus,
    query: '504',
    model: { async route() { return { action: 'answer', text: '超时见原文。[来源: PRB-7]' }; } },
    search: hybridSearch,
    readPage: readWikiPage,
    expand: expandLinks,
    inspect: inspectRaw,
  });
  assert.equal(citedOnly.answer.status, 'unconfirmed');
});

test('write-back stores a cited inference and refuses an uncited one', async () => {
  const corpus = await compileCorpus([source]);
  const accepted = acceptWriteBack(corpus, '这是跨页推断。[来源: PRB-7]');
  assert.equal(accepted.distillation, 'model');
  assert.match(accepted.body, /不是已验证事实/);
  assert.equal(accepted.tags.includes('inference'), true);
  assert.equal(acceptWriteBack(corpus, '没有来源的推断。'), null);
});
