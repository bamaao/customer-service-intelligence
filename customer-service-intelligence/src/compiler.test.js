import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { COMPILER_MODEL, createCompilerClient } from './compiler.js';

const root = path.dirname(fileURLToPath(import.meta.url));

test('compiler client stays off without cloudflare credentials', () => {
  assert.equal(createCompilerClient({ fetch: async () => { throw new Error('network'); }, env: {} }), null);
  assert.equal(
    createCompilerClient({ fetch: async () => { throw new Error('network'); }, env: { CLOUDFLARE_ACCOUNT_ID: 'acct' } }),
    null,
  );
  assert.equal(
    createCompilerClient({
      fetch: async () => { throw new Error('network'); },
      env: { GEMINI_API_KEY: 'gemini-key' },
    }),
    null,
  );
});

test('compiler posts llama 3.3 and parses json actions', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body), authorization: init.headers.Authorization });
    const prompt = calls.at(-1).body.messages.at(-1).content;
    const response = prompt.includes('"documents"')
      ? '```json\n{"revisions":[]}\n```'
      : '{"response":"ignored"}';
    return {
      ok: true,
      json: async () => ({ result: { response: prompt.includes('"documents"') ? response : '{"action":"answer","text":"ok"}' } }),
    };
  };
  const client = createCompilerClient({
    fetch: fetchImpl,
    env: { CLOUDFLARE_ACCOUNT_ID: 'acct', CLOUDFLARE_API_TOKEN: 'secret' },
  });

  assert.equal(client.id, `cloudflare:${COMPILER_MODEL}`);
  const ingested = await client.ingest({ documents: [{ id: 'PRB-7' }] });
  const routed = await client.route({ query: '504' });
  assert.deepEqual(ingested, { revisions: [] });
  assert.equal(routed.action, 'answer');
  assert.equal(calls[0].url, `https://api.cloudflare.com/client/v4/accounts/acct/ai/run/${COMPILER_MODEL}`);
  assert.equal(calls[0].authorization, 'Bearer secret');
  assert.equal(calls[0].body.messages[0].role, 'system');
  assert.equal(calls.length, 2);
});

test('compiler rejects a non-ok response and unusable json', async () => {
  const client = createCompilerClient({
    fetch: async () => ({ ok: false, status: 401, json: async () => ({}) }),
    env: { CLOUDFLARE_ACCOUNT_ID: 'acct', CLOUDFLARE_API_TOKEN: 'secret' },
  });
  await assert.rejects(() => client.complete({ locator: 'PRB-7' }), /401/);

  const vague = createCompilerClient({
    fetch: async () => ({ ok: true, json: async () => ({ result: { response: '不是 JSON' } }) }),
    env: { CLOUDFLARE_ACCOUNT_ID: 'acct', CLOUDFLARE_API_TOKEN: 'secret' },
  });
  assert.equal(await vague.ingest({ documents: [] }), null);
});

test('the app entry wires the compiler into compile and search', async () => {
  const source = await readFile(path.join(root, 'index.js'), 'utf8');
  assert.match(source, /createCompilerClient\(\{ fetch, env: process\.env \}\)/);
  assert.match(source, /onKnowledgeLint[\s\S]*model/);
  assert.match(source, /onWikiIngest[\s\S]*model/);
  assert.match(source, /enqueueIngest: enqueueWikiIngest/);
  assert.match(source, /createReadHandlers\(\{[\s\S]*model/);
});
