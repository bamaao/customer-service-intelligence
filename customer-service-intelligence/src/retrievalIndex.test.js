import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { customerServicePack, indexCatalog } from './domainPack.js';
import { createMemoryObjectStore } from './objectStore.js';
import { createRetrievalIndex, documentsFromProblem } from './retrievalIndex.js';

const root = path.dirname(fileURLToPath(import.meta.url));

test('keyword search is replaceable and vector search stays outside Forge SQL', async () => {
  const problem = {
    tickets: ['SD-1'],
    evidence: [{ id: 'EV-0001', evidenceType: 'incident', sourceObjectId: 'INC-1', summary: 'Pool timeout' }],
    hypotheses: [{ id: 'HYP-0001', title: 'Pool exhaustion', status: 'Under Investigation', supporting: 'Pool timeout' }],
  };
  const keyword = createRetrievalIndex('keyword', documentsFromProblem(problem));
  const other = createRetrievalIndex('keyword', [
    { id: 'EV-9', source: 'bug', title: 'BUG-9', text: 'login failure' },
  ]);

  assert.deepEqual(
    keyword.search('pool timeout').map((hit) => hit.id),
    ['EV-0001', 'HYP-0001'],
  );
  assert.equal(keyword.search('pool timeout')[1].status, 'Under Investigation');
  assert.deepEqual(other.search('login').map((hit) => hit.id), ['EV-9']);
  assert.deepEqual(indexCatalog(), [
    { kind: 'keyword', storage: 'adapter' },
    { kind: 'vector', storage: 'object-store' },
    { kind: 'graph', storage: 'object-store' },
  ]);
  assert.equal(customerServicePack.indexes.vector.storage, 'object-store');

  const sources = await Promise.all([
    readFile(path.join(root, 'domainPack.js'), 'utf8'),
    readFile(path.join(root, 'retrievalIndex.js'), 'utf8'),
  ]);
  for (const source of sources) {
    assert.doesNotMatch(source, /@forge\/sql/);
    assert.doesNotMatch(source, /CREATE TABLE/);
    assert.doesNotMatch(source, /@forge\/object-store/);
  }
});

test('vector and graph indexes are saved in object storage and searched from that object', async () => {
  const problem = {
    tickets: ['SD-1'],
    evidence: [{ id: 'EV-0001', evidenceType: 'incident', sourceObjectId: 'INC-1', summary: 'Pool timeout' }],
    hypotheses: [{ id: 'HYP-0001', title: 'Pool exhaustion', status: 'Under Investigation', supporting: 'Pool timeout' }],
  };
  const documents = documentsFromProblem(problem);
  const objectStore = createMemoryObjectStore();
  const vector = createRetrievalIndex('vector', documents, customerServicePack, {
    objectStore,
    problemId: 'PRB-1',
  });
  const graph = createRetrievalIndex('graph', documents, customerServicePack, {
    objectStore,
    problemId: 'PRB-1',
  });

  await vector.save();
  await graph.save();

  const storedVector = JSON.parse(await objectStore.get('csi-index-vector-PRB-1'));
  const storedGraph = JSON.parse(await objectStore.get('csi-index-graph-PRB-1'));
  const reloadedVector = createRetrievalIndex('vector', [], customerServicePack, {
    objectStore,
    problemId: 'PRB-1',
  });
  const reloadedGraph = createRetrievalIndex('graph', [], customerServicePack, {
    objectStore,
    problemId: 'PRB-1',
  });
  const vectorHits = await reloadedVector.search('pool timeout');
  const graphHits = await reloadedGraph.search('exhaustion');

  assert.equal(vector.storage, 'object-store');
  assert.equal(storedVector.vectorKind, 'term-hash');
  assert.notEqual(storedVector.vectorKind, 'dense');
  assert.ok(storedVector.entries.every((entry) => Array.isArray(entry.vector) && entry.vector.length > 0));
  assert.deepEqual(vectorHits.map((hit) => hit.id), ['EV-0001', 'HYP-0001']);
  assert.equal(vectorHits[1].status, 'Under Investigation');
  assert.ok(storedGraph.edges.some((edge) => edge.from === 'HYP-0001' && edge.to === 'EV-0001'));
  assert.deepEqual(graphHits.map((hit) => hit.id), ['HYP-0001', 'EV-0001']);
  assert.equal(graphHits[0].status, 'Under Investigation');
  assert.deepEqual(await reloadedVector.search(''), []);
});
