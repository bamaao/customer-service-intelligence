import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { customerServicePack, indexCatalog } from './domainPack.js';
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
  const vector = createRetrievalIndex('vector');

  assert.deepEqual(
    keyword.search('pool timeout').map((hit) => hit.id),
    ['EV-0001', 'HYP-0001'],
  );
  assert.equal(keyword.search('pool timeout')[1].status, 'Under Investigation');
  assert.deepEqual(other.search('login').map((hit) => hit.id), ['EV-9']);
  assert.equal(vector.storage, 'external');
  assert.throws(() => vector.search('pool'), (error) => error.code === 'external_index');
  assert.deepEqual(indexCatalog(), [
    { kind: 'keyword', storage: 'adapter' },
    { kind: 'vector', storage: 'external' },
    { kind: 'graph', storage: 'external' },
  ]);
  assert.equal(customerServicePack.indexes.vector.storage, 'external');

  const sources = await Promise.all([
    readFile(path.join(root, 'domainPack.js'), 'utf8'),
    readFile(path.join(root, 'retrievalIndex.js'), 'utf8'),
  ]);
  for (const source of sources) {
    assert.doesNotMatch(source, /@forge\/sql/);
    assert.doesNotMatch(source, /CREATE TABLE/);
  }
});
