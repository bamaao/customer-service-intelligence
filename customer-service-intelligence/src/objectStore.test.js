import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

import { createForgeObjectStore, resolveObjectStoreClient } from './objectStore.js';

test('the object store client is taken from a wrapped package export', () => {
  const client = { createUploadUrl() {}, createDownloadUrl() {} };
  assert.equal(resolveObjectStoreClient({ default: { objectStore: client } }), client);
  assert.equal(resolveObjectStoreClient({ default: client }), client);
  assert.equal(resolveObjectStoreClient({ createUploadUrl: 'no' }), undefined);
});

test('forge object store uploads with a sha256 checksum and downloads by key', async () => {
  const uploads = [];
  const bodies = new Map();
  const client = {
    async createUploadUrl(body) {
      uploads.push(body);
      return { url: `https://object.example/upload/${body.key}` };
    },
    async createDownloadUrl(key) {
      return bodies.has(key) ? { url: `https://object.example/download/${key}` } : undefined;
    },
  };
  const fetchImpl = async (url, init) => {
    const key = url.split('/').at(-1);
    if (init?.method === 'PUT') {
      bodies.set(key, init.body);
      return { ok: true, status: 200 };
    }
    if (!bodies.has(key)) {
      return { ok: false, status: 404, text: async () => '' };
    }
    return { ok: true, status: 200, text: async () => bodies.get(key).toString() };
  };
  const store = createForgeObjectStore(client, fetchImpl);
  const payload = '{"entries":[]}';

  await store.put('csi-index-vector-PRB-1', payload);

  assert.equal(uploads[0].key, 'csi-index-vector-PRB-1');
  assert.equal(uploads[0].checksumType, 'SHA256');
  assert.equal(uploads[0].overwrite, true);
  assert.equal(uploads[0].length, Buffer.byteLength(payload));
  assert.equal(uploads[0].checksum, createHash('sha256').update(payload).digest('base64'));
  assert.equal(await store.get('csi-index-vector-PRB-1'), payload);
  assert.equal(await store.get('missing'), undefined);
});
