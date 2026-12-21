import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  compileCorpus,
  documentsFromProblems,
  documentsFromPublishedKnowledge,
  documentsFromRecordedChanges,
  documentsFromRepositoryChanges,
  emptyKnowledge,
  expandLinks,
  hybridSearch,
  inspectRaw,
  mergeScheduledSources,
  normalizeExternalDocument,
  normalizeUpload,
  projectKnowledge,
  readWikiPage,
  rerankHits,
  restrictCorpus,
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
  assert.equal(inspectRaw(corpus, 'PRB-7#L1').text.includes('504'), true);
  assert.match(readWikiPage(corpus, 'syntheses/PRB-7', ['来源记录的事实']).body, /来源记录的事实/);
  assert.equal(readWikiPage(corpus, 'syntheses/PRB-7', ['来源记录的事实']).body.includes('未经确认的假设'), false);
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

test('only published knowledge with a body becomes a source page', async () => {
  const documents = documentsFromPublishedKnowledge([
    {
      id: 'PRB-7',
      knowledge: [
        { id: 'KNW-0001', title: 'Pool exhaustion', status: 'Pending compilation', body: 'Confirmed by Ada. Basis: recovered. Evidence: EV-0001 BUG-3.' },
        { id: 'KNW-0002', title: 'Empty', status: 'Published', body: '   ' },
        { id: 'KNW-0003', title: 'Pool exhaustion', status: 'Published', body: 'Confirmed by Ada. Basis: recovered. Evidence: EV-0001 BUG-3.' },
      ],
    },
  ]);
  assert.equal(documents.length, 1);
  assert.equal(documents[0].locator, 'PRB-7:KNW-0003');
  const page = readWikiPage(await compileCorpus(documents), 'sources/PRB-7-KNW-0003');
  assert.match(page.body, /Confirmed by Ada/);
  assert.match(page.body, /EV-0001 BUG-3/);
  assert.equal(page.sourceRefs[0], 'PRB-7:KNW-0003');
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

function pdfWithText(text) {
  return pdfWithPages([text]);
}

function pdfWithPages(texts) {
  const fontId = 3 + texts.length * 2;
  const pageIds = texts.map((_, index) => 3 + index * 2);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${texts.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>`,
  ];
  texts.forEach((text, index) => {
    const escaped = String(text).replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
    const stream = `BT /F1 24 Tf 72 100 Td (${escaped}) Tj ET`;
    const contentId = pageIds[index] + 1;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`,
    );
    objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
  });
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  let body = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body);
  let table = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index < offsets.length; index += 1) {
    table += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`;
  }
  body += `${table}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

test('an upload stores text and rejects a non-text file', async () => {
  const pasted = normalizeUpload({ title: '现场记录', text: '订单超时', at: '2026-12-17T01:00:00.000Z' });
  assert.equal(pasted.source, 'upload');
  assert.match(pasted.text, /订单超时/);
  const file = await uploadFromFile(
    { name: 'note.txt', type: 'text/plain', data: Buffer.from('池超时', 'utf8').toString('base64') },
    '2026-12-17T01:00:00.000Z',
  );
  assert.equal(file.text, '池超时');
  assert.equal(file.title, 'note');
  await assert.rejects(
    () => uploadFromFile({ name: 'scan.png', type: 'image/png', data: Buffer.from('png').toString('base64') }, '2026-12-17T01:00:00.000Z'),
    (error) => error.code === 'upload_file_type',
  );
});

test('a text file keeps its full body past 20000 characters', async () => {
  const text = '池'.repeat(20001);
  const file = await uploadFromFile(
    { name: 'note.txt', type: 'text/plain', data: Buffer.from(text, 'utf8').toString('base64') },
    '2026-12-17T01:00:00.000Z',
  );
  assert.equal(file.text, text);
});

test('a pdf upload stores extracted text, and an unreadable pdf is rejected', async () => {
  const file = await uploadFromFile(
    { name: 'runbook.pdf', type: 'application/pdf', data: pdfWithText('Pool timeout').toString('base64') },
    '2026-12-17T01:00:00.000Z',
  );
  assert.equal(file.source, 'upload');
  assert.equal(file.title, 'runbook');
  assert.match(file.text, /Pool timeout/);
  const tail = `END-${'n'.repeat(2000)}`;
  const pages = await uploadFromFile(
    { name: 'runbook.pdf', type: 'application/pdf', data: pdfWithPages(['Pool timeout', tail]).toString('base64') },
    '2026-12-17T01:00:00.000Z',
  );
  assert.match(pages.text, /Pool timeout/);
  assert.ok(pages.text.includes(tail));
  await assert.rejects(
    () =>
      uploadFromFile(
        { name: 'scan.pdf', type: 'application/pdf', data: Buffer.from('%PDF').toString('base64') },
        '2026-12-17T01:00:00.000Z',
      ),
    (error) => error.code === 'pdf_unreadable',
  );
});

test('an unchanged document skips ingest and embeddings, and the corpus keeps an index and a log', async () => {
  let ingests = 0;
  let embeds = 0;
  const model = {
    async ingest() {
      ingests += 1;
      return { revisions: [] };
    },
  };
  const embedder = {
    kind: 'dense',
    embed() {
      embeds += 1;
      return [1, 0];
    },
  };
  const first = await compileCorpus([source], { model, embedder, at: '2026-12-17T01:00:00.000Z' });
  const firstEmbeds = embeds;
  const second = await compileCorpus([source], { model, embedder, previous: first, at: '2026-12-17T02:00:00.000Z' });

  assert.equal(ingests, 1);
  assert.equal(embeds, firstEmbeds);
  assert.equal(firstEmbeds > 0, true);
  await compileCorpus([source], { model, embedder, previous: second, at: '2026-12-17T03:00:00.000Z' });
  assert.equal(embeds, firstEmbeds);
  assert.match(readWikiPage(second, 'wiki/index').body, /\[\[sources\/PRB-7\]\]/);
  assert.match(readWikiPage(second, 'wiki/log').body, /compile sources\/PRB-7/);
  assert.equal(second.log.length, first.log.length);
});

test('a changed page archives the old body, and a returned stale page is revalidated', async () => {
  const first = await compileCorpus([source], { at: '2026-12-17T01:00:00.000Z' });
  const changed = await compileCorpus([{ ...source, text: `${source.text}\n新增现象。` }], {
    previous: first,
    at: '2026-12-17T02:00:00.000Z',
  });
  const superseded = changed.pages.find((page) => page.status === 'knowledge.pageSuperseded');
  assert.match(superseded.body, /HTTP 504/);
  assert.equal((await hybridSearch(changed, '504')).some((hit) => hit.status === 'knowledge.pageSuperseded'), false);

  const again = await compileCorpus([{ ...source, text: `${source.text}\n新增现象。\n再变一次。` }], {
    previous: changed,
    at: '2026-12-17T03:00:00.000Z',
  });
  assert.equal(again.pages.some((page) => page.status === 'knowledge.pageArchived'), true);

  const stale = await compileCorpus(
    withStaleLiveDocuments(
      [{ id: 'confluence-1', source: 'confluence', title: '旧页面', text: '旧的连接池说明', locator: 'confluence:1', confluenceId: '1' }],
      [source],
    ),
  );
  const returned = await compileCorpus(
    [
      source,
      { id: 'confluence-1', source: 'confluence', title: '旧页面', text: '旧的连接池说明', locator: 'confluence:1', confluenceId: '1' },
    ],
    { previous: stale },
  );
  assert.equal(readWikiPage(returned, 'sources/confluence-1').status, 'knowledge.pageRevalidated');
});

test('labeled concepts, section vectors, and multi-source visibility stay attached to the compiled pages', async () => {
  const embedder = {
    kind: 'dense',
    embed(text) {
      return String(text).includes('密码') ? [0, 1] : [1, 0];
    },
  };
  const note = {
    id: 'note-1',
    source: 'upload',
    title: '记录',
    text: '## 连接池\n池耗尽\n## 登录\n密码错误',
    locator: 'upload:note-1',
  };
  const corpus = await compileCorpus(
    [
      note,
      { id: 'SD-1', source: 'jira', title: '超时', text: '服务：结算 HTTP 504', locator: 'SD-1' },
      {
        id: 'confluence-9',
        source: 'confluence',
        confluenceId: '9',
        title: '手册',
        text: '服务：结算 见 SD-1',
        locator: 'confluence:9',
      },
    ],
    { embedder },
  );
  const concept = readWikiPage(corpus, 'concepts/service-结算');
  assert.equal(concept.tags.includes('service'), true);
  assert.equal(concept.access.some((entry) => entry.system === 'jira'), true);
  assert.equal(concept.access.some((entry) => entry.system === 'confluence'), true);
  assert.equal(projectKnowledge(corpus).engine.ontology.includes('service'), true);
  const hits = await hybridSearch(corpus, '密码', { embedder, limit: 5 });
  assert.equal(hits[0].section, '登录');

  const hidden = restrictCorpus(corpus, new Set(['confluence:9']));
  assert.equal(readWikiPage(hidden, 'concepts/service-结算'), null);
  assert.equal(readWikiPage(hidden, 'sources/SD-1') == null, false);
  assert.equal(readWikiPage(hidden, 'wiki/index').body.includes('结算'), false);
});

test('rerank prefers a title match over a higher fusion score', () => {
  const ranked = rerankHits('504', [
    { pageId: 'body', title: '其他记录', status: 'knowledge.pageActive', score: 0.9 },
    { pageId: 'title', title: 'HTTP 504', status: 'knowledge.pageActive', score: 0.1 },
  ]);
  assert.equal(ranked[0].pageId, 'title');
});

test('monitor text and repository changes compile as their own sources', async () => {
  const monitor = normalizeExternalDocument({ kind: 'monitor', title: '连接池告警', text: '症状：超时', at: '2026-12-17T01:00:00.000Z' });
  assert.equal(monitor.source, 'monitor');
  assert.throws(() => normalizeExternalDocument({ kind: 'wiki', title: 'x', text: 'y' }), /kind/);
  const repository = documentsFromRepositoryChanges('SD-9', {
    pullRequests: [{ sourceObjectId: 'acme/app#4', summary: 'Fix 504' }],
    commits: [],
    deployments: [],
  });
  const corpus = await compileCorpus([monitor, ...repository]);
  assert.equal(readWikiPage(corpus, `sources/${monitor.id}`).tags.includes('monitor'), true);
  assert.equal(readWikiPage(corpus, 'concepts/symptom-超时').tags.includes('symptom'), true);
  assert.equal(projectKnowledge(corpus).engine.bitbucket, 'repository');
  assert.equal(readWikiPage(corpus, `sources/${repository[0].id}`).tags.includes('pull_request'), true);
});

test('vectorize keeps vector ids and search uses the external matches', async () => {
  const upserts = [];
  const removed = [];
  const vectorIndex = {
    model: 'cloudflare:@cf/baai/bge-m3',
    async upsert(records) {
      upserts.push(...records);
    },
    async remove(ids) {
      removed.push(...ids);
    },
    async query() {
      return [
        { id: 'hidden', score: 0.99, metadata: { pageId: 'sources/missing', heading: '' } },
        { id: 'hit', score: 0.8, metadata: { pageId: 'sources/PRB-7', heading: '' } },
      ];
    },
  };
  const embedder = {
    kind: 'dense',
    model: 'cloudflare:@cf/baai/bge-m3',
    embed(text) {
      return String(text).includes('504') ? [1, 0] : [0, 1];
    },
  };
  const corpus = await compileCorpus([source, { id: 'PRB-8', source: 'problem', title: '登录失败', text: '密码重置后无法登录。', locator: 'PRB-8', evidence: [], hypotheses: [] }], {
    embedder,
    vectorIndex,
  });
  const page = readWikiPage(corpus, 'sources/PRB-7');
  const droppedId = readWikiPage(corpus, 'sources/PRB-8').vectorId;
  assert.equal(page.vector, undefined);
  assert.equal(page.vectorKind, 'dense');
  assert.equal(page.vectorId.length, 32);
  assert.equal(upserts.some((item) => item.id === page.vectorId && item.values[0] === 1), true);
  assert.equal(corpus.indexes.vectorStore, 'vectorize');
  assert.equal(projectKnowledge(corpus).engine.vector, 'bge-m3-vectorize');

  const written = upserts.length;
  const again = await compileCorpus(
    [source, { id: 'PRB-8', source: 'problem', title: '登录失败', text: '密码重置后无法登录。', locator: 'PRB-8', evidence: [], hypotheses: [] }],
    { embedder, vectorIndex, previous: corpus },
  );
  assert.equal(upserts.length, written);
  assert.equal(readWikiPage(again, 'sources/PRB-7').vector, undefined);

  const hits = await hybridSearch(corpus, '504', { embedder, vectorIndex, limit: 5 });
  assert.equal(hits.some((hit) => hit.pageId === 'sources/PRB-7'), true);
  assert.equal(hits.some((hit) => hit.pageId === 'sources/missing'), false);

  await compileCorpus([source], { embedder, vectorIndex, previous: corpus });
  assert.equal(removed.includes(droppedId), true);
});

test('an empty corpus is not presented as a compiled wiki', async () => {
  const view = emptyKnowledge('no_corpus');
  assert.equal(view.compiled, false);
  assert.equal(view.metrics.every((metric) => metric.value === 0), true);
  assert.equal(view.updates.length, 0);
  assert.equal(view.engine.indexes.length, 0);
  assert.equal(JSON.stringify(view).includes('2486'), false);
});
