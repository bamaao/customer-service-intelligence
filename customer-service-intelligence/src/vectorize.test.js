import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createVectorIndex, vectorPointId } from './vectorize.js';

function response(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

const indexBody = { success: true, result: { config: { dimensions: 1024, metric: 'cosine' } } };

test('missing cloudflare credentials produce no vector index', () => {
  assert.equal(createVectorIndex({ env: {}, fetch: async () => response(200, indexBody) }), null);
  assert.equal(createVectorIndex({ env: { CLOUDFLARE_ACCOUNT_ID: 'account-1' }, fetch: async () => response(200, indexBody) }), null);
});

test('the first upsert creates a 1024-d cosine index and writes ndjson', async () => {
  const calls = [];
  let reads = 0;
  const client = createVectorIndex({
    env: { CLOUDFLARE_ACCOUNT_ID: 'account-1', CLOUDFLARE_API_TOKEN: 'cf-token' },
    fetch: async (url, options) => {
      calls.push({ url: String(url), method: options.method, body: options.body, contentType: options.headers['Content-Type'] });
      if (options.method === 'GET') {
        reads += 1;
        return reads === 1 ? response(404, { success: false }) : response(200, indexBody);
      }
      if (String(url).endsWith('/indexes')) {
        return response(200, indexBody);
      }
      return response(200, { success: true, result: { mutationId: 'm1' } });
    },
  });
  const values = Array.from({ length: 1024 }, () => 0.1);
  const result = await client.upsert([
    { id: vectorPointId('sources/PRB-7'), values, metadata: { pageId: 'sources/PRB-7', heading: '' } },
  ]);

  assert.equal(result.upserted, 1);
  assert.equal(calls[0].method, 'GET');
  assert.match(calls[0].url, /\/vectorize\/v2\/indexes\/csi-wiki$/);
  assert.equal(calls[1].method, 'POST');
  assert.deepEqual(JSON.parse(calls[1].body).config, { dimensions: 1024, metric: 'cosine' });
  const upsert = calls.find((call) => call.contentType === 'application/x-ndjson');
  assert.equal(JSON.parse(upsert.body).metadata.pageId, 'sources/PRB-7');
});

test('query reads matches and delete sends ids in batches of 20', async () => {
  const calls = [];
  const client = createVectorIndex({
    env: { CLOUDFLARE_ACCOUNT_ID: 'account-1', CLOUDFLARE_API_TOKEN: 'cf-token' },
    fetch: async (url, options) => {
      calls.push({ url: String(url), body: options.body });
      if (options.method === 'GET') {
        return response(200, indexBody);
      }
      if (String(url).endsWith('/query')) {
        return response(200, {
          success: true,
          result: { matches: [{ id: 'abc', score: 0.8, metadata: { pageId: 'sources/PRB-7', heading: '登录' } }] },
        });
      }
      return response(200, { success: true, result: { mutationId: 'm2' } });
    },
  });

  const matches = await client.query(Array.from({ length: 1024 }, () => 0.2), { topK: 80 });
  assert.deepEqual(matches, [{ id: 'abc', score: 0.8, metadata: { pageId: 'sources/PRB-7', heading: '登录' } }]);
  assert.equal(JSON.parse(calls.at(-1).body).topK, 50);

  await client.remove(Array.from({ length: 21 }, (_, index) => `id-${index}`));
  const deletions = calls.filter((call) => String(call.url).endsWith('/delete_by_ids'));
  assert.equal(deletions.length, 2);
  assert.equal(JSON.parse(deletions[0].body).ids.length, 20);
  assert.equal(JSON.parse(deletions[1].body).ids.length, 1);
});

test('a wrong index shape and a rejected upsert are errors', async () => {
  const wrong = createVectorIndex({
    env: { CLOUDFLARE_ACCOUNT_ID: 'account-1', CLOUDFLARE_API_TOKEN: 'cf-token' },
    fetch: async () => response(200, { success: true, result: { config: { dimensions: 768, metric: 'cosine' } } }),
  });
  await assert.rejects(wrong.query(Array.from({ length: 1024 }, () => 0)), /768 dimensions/);

  const denied = createVectorIndex({
    env: { CLOUDFLARE_ACCOUNT_ID: 'account-1', CLOUDFLARE_API_TOKEN: 'cf-token' },
    fetch: async (_url, options) => {
      if (options.method === 'GET') {
        return response(200, indexBody);
      }
      return response(403, { success: false, errors: [{ message: 'Authentication error' }] });
    },
  });
  await assert.rejects(
    denied.upsert([{ id: 'a', values: Array.from({ length: 1024 }, () => 0), metadata: { pageId: 'sources/PRB-7' } }]),
    /returned 403: Authentication error/,
  );
});
