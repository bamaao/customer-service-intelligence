import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createEmbeddingClient } from './embedder.js';

function response(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test('cloudflare bge-m3 is used before gemini when both credentials exist', async () => {
  const calls = [];
  const client = createEmbeddingClient({
    env: {
      CLOUDFLARE_ACCOUNT_ID: 'account-1',
      CLOUDFLARE_API_TOKEN: 'cf-token',
      GEMINI_API_KEY: 'gemini-token',
    },
    fetch: async (url, options) => {
      calls.push({ url: String(url), body: JSON.parse(options.body), authorization: options.headers.Authorization });
      return response(200, { result: { data: [[0.2, 0.8], [1, 0]] } });
    },
  });

  const vectors = await client.embedMany([
    { role: 'document', title: '超时', text: '连接池耗尽' },
    { role: 'query', text: '504' },
  ]);

  assert.equal(client.model, 'cloudflare:@cf/baai/bge-m3');
  assert.deepEqual(vectors, [[0.2, 0.8], [1, 0]]);
  assert.match(calls[0].url, /api\.cloudflare\.com\/client\/v4\/accounts\/account-1\/ai\/run\/@cf\/baai\/bge-m3$/);
  assert.equal(calls[0].authorization, 'Bearer cf-token');
  assert.deepEqual(calls[0].body.text, ['超时\n连接池耗尽', '504']);
  assert.equal(calls.some((call) => String(call.url).includes('googleapis')), false);
});

test('gemini-embedding-2 is the fallback and keeps query text separate from documents', async () => {
  const calls = [];
  const client = createEmbeddingClient({
    env: { GEMINI_API_KEY: 'gemini-token' },
    fetch: async (url, options) => {
      calls.push({ url: String(url), body: JSON.parse(options.body), apiKey: options.headers['x-goog-api-key'] });
      return response(200, { embeddings: [{ values: [0, 1] }, { values: [1, 0] }] });
    },
  });

  const vectors = await client.embedMany([
    { role: 'document', title: '超时排查', text: '连接池耗尽' },
    { role: 'query', text: '504' },
  ]);

  assert.equal(client.model, 'google:gemini-embedding-2');
  assert.deepEqual(vectors, [[0, 1], [1, 0]]);
  assert.match(calls[0].url, /models\/gemini-embedding-2:batchEmbedContents$/);
  assert.equal(calls[0].apiKey, 'gemini-token');
  assert.equal(calls[0].body.requests[0].model, 'models/gemini-embedding-2');
  assert.equal(calls[0].body.requests[0].outputDimensionality, 768);
  assert.equal(calls[0].body.requests[0].content.parts[0].text, 'title: 超时排查 | text: 连接池耗尽');
  assert.equal(calls[0].body.requests[1].content.parts[0].text, 'task: search result | query: 504');
});

test('missing credentials produce no embedder and a failed response is not stored', async () => {
  assert.equal(createEmbeddingClient({ env: {}, fetch: async () => response(200, {}) }), null);
  const client = createEmbeddingClient({
    env: { CLOUDFLARE_ACCOUNT_ID: 'account-1', CLOUDFLARE_API_TOKEN: 'cf-token' },
    fetch: async () => response(401, {}),
  });
  await assert.rejects(client.embed('超时'), /cloudflare embeddings returned 401/);
});
