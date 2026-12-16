import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { invokeService } from '@forge/api';
import * as sampleData from './sampleData.js';
import { handler } from './index.js';
import { SERVICE_KEY, createReadHandlers } from './readModel.js';

const root = path.dirname(fileURLToPath(import.meta.url));

function unavailable(name = 'INVALID_CONTAINER_SERVICE_ERR') {
  const error = new Error('Invalid service key provided: "csi"');
  error.name = name;
  return error;
}

function handlersWith(invokeService) {
  return createReadHandlers({ invokeService, sampleData });
}

test('container read is forwarded with the service key and returned unchanged', async () => {
  const serviceWorkspace = {
    metrics: [{ key: 'open', label: 'Open tickets', value: 1, tone: 'default' }],
    tickets: [],
    insight: { title: 'From container', summary: 'Live queue', suggestion: 'Review' },
  };
  let call;
  const handlers = handlersWith(async (serviceKey, options) => {
    call = { serviceKey, options };
    return { ok: true, status: 200, json: async () => serviceWorkspace };
  });

  const workspace = await handlers.getServiceWorkspace();

  assert.equal(call.serviceKey, SERVICE_KEY);
  assert.equal(SERVICE_KEY, 'csi');
  assert.deepEqual(call.options, { method: 'GET', path: '/v1/workspace' });
  assert.equal(workspace, serviceWorkspace);
});

test('each resolver keeps its container path', async () => {
  const calls = [];
  const handlers = handlersWith(async (serviceKey, options) => {
    calls.push({ serviceKey, path: options.path, method: options.method });
    return { ok: true, status: 200, json: async () => ({ found: true, from: options.path }) };
  });

  await handlers.getServiceWorkspace();
  await handlers.getTicketIntelligence({ payload: { ticketKey: 'JSM-1030' } });
  await handlers.getProblemResolution({ payload: { problemId: 'PRB-00112' } });
  await handlers.getCustomer360({ payload: { customerId: 'acme' } });
  await handlers.getKnowledgeIntelligence();

  assert.deepEqual(calls, [
    { serviceKey: 'csi', path: '/v1/workspace', method: 'GET' },
    { serviceKey: 'csi', path: '/v1/tickets/JSM-1030', method: 'GET' },
    { serviceKey: 'csi', path: '/v1/problems/PRB-00112', method: 'GET' },
    { serviceKey: 'csi', path: '/v1/customers/acme', method: 'GET' },
    { serviceKey: 'csi', path: '/v1/knowledge', method: 'GET' },
  ]);
});

test('missing container returns the same sample read model', async () => {
  const handlers = handlersWith(async () => {
    throw unavailable();
  });

  assert.deepEqual(await handlers.getServiceWorkspace(), sampleData.getServiceWorkspace());
  assert.deepEqual(
    await handlers.getTicketIntelligence({ payload: { ticketKey: 'JSM-1024' } }),
    sampleData.getTicketIntelligence('JSM-1024'),
  );
  assert.equal(
    (await handlers.getTicketIntelligence({ payload: { ticketKey: 'JSM-1024' } })).ticket.conclusion
      .status,
    'Hypothesis under review',
  );
  assert.deepEqual(
    await handlers.getProblemResolution({ payload: { problemId: 'PRB-00128' } }),
    sampleData.getProblemResolution('PRB-00128'),
  );
  assert.deepEqual(
    await handlers.getProblemResolution({ payload: { problemId: 'PRB-9999' } }),
    sampleData.getProblemResolution('PRB-9999'),
  );
  assert.deepEqual(
    await handlers.getCustomer360({ payload: { customerId: 'missing' } }),
    sampleData.getCustomer360('missing'),
  );
  assert.deepEqual(await handlers.getKnowledgeIntelligence(), sampleData.getKnowledgeIntelligence());
});

test('forge api not ready also keeps the sample read model', async () => {
  const handlers = handlersWith(async () => {
    throw unavailable('API_NOT_READY_ERR');
  });

  assert.deepEqual(await handlers.getServiceWorkspace(), sampleData.getServiceWorkspace());
});

test('a container http error is not replaced by sample data', async () => {
  const handlers = handlersWith(async () => ({
    ok: false,
    status: 503,
    json: async () => ({ status: 'unavailable' }),
  }));

  await assert.rejects(handlers.getServiceWorkspace(), /503/);
});

test('unexpected container failures are not replaced by sample data', async () => {
  const handlers = handlersWith(async () => {
    throw new Error('connection reset');
  });

  await assert.rejects(handlers.getKnowledgeIntelligence(), /connection reset/);
});

test('installed invokeService outside Forge keeps the sample read model', async () => {
  const handlers = handlersWith(invokeService);
  assert.deepEqual(await handlers.getServiceWorkspace(), sampleData.getServiceWorkspace());
});

test('resolver entry returns the sample when the container is absent', async () => {
  const result = await handler({
    call: { functionKey: 'getProblemResolution', payload: { problemId: 'PRB-00128' } },
    context: {},
  });

  assert.deepEqual(result, sampleData.getProblemResolution('PRB-00128'));
  assert.equal(result.problem.hypotheses[0].likelihood, 'More likely');
  assert.equal(result.problem.hypotheses[0].status, undefined);
});

test('pages call resolvers and do not request the container', async () => {
  const frontend = path.join(root, 'frontend');
  const files = (await readdir(frontend)).filter((name) => name.endsWith('.jsx'));
  assert.ok(files.length > 0);
  for (const name of files) {
    const source = await readFile(path.join(frontend, name), 'utf8');
    assert.doesNotMatch(source, /invokeService/);
    assert.doesNotMatch(source, /\/v1\//);
  }
});

test('manifest points the csi service at a versioned image', async () => {
  const manifest = await readFile(path.join(root, '..', 'manifest.yml'), 'utf8');
  assert.match(manifest, /^services:/m);
  assert.match(manifest, /key: csi/);
  assert.match(manifest, /tag: "20261216\.1"/);
  assert.doesNotMatch(manifest, /tag:\s*"?latest"?/);
  assert.match(manifest, /path: \/health/);
});
