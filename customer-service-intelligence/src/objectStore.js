import { createHash } from 'node:crypto';

export function resolveObjectStoreClient(loaded) {
  const candidates = [loaded, loaded?.default, loaded?.objectStore, loaded?.default?.default, loaded?.default?.objectStore];
  return candidates.find(
    (item) => typeof item?.createUploadUrl === 'function' && typeof item?.createDownloadUrl === 'function',
  );
}

async function forgeClient(client) {
  if (client) {
    return client;
  }
  const resolved = resolveObjectStoreClient(await import('@forge/object-store'));
  if (!resolved) {
    throw new Error('object store client is not available');
  }
  return resolved;
}

export function createForgeObjectStore(client, fetchImpl = globalThis.fetch) {
  return {
    async put(key, body, contentType = 'application/json') {
      const bytes = Buffer.from(body);
      const fos = await forgeClient(client);
      const signed = await fos.createUploadUrl({
        key,
        length: bytes.length,
        checksum: createHash('sha256').update(bytes).digest('base64'),
        checksumType: 'SHA256',
        overwrite: true,
      });
      if (!signed?.url) {
        throw new Error('object store upload failed');
      }
      const response = await fetchImpl(signed.url, {
        method: 'PUT',
        headers: { 'content-type': contentType },
        body: bytes,
      });
      if (!response.ok) {
        throw new Error('object store upload failed');
      }
    },
    async get(key) {
      const fos = await forgeClient(client);
      const signed = await fos.createDownloadUrl(key);
      if (!signed?.url) {
        return undefined;
      }
      const response = await fetchImpl(signed.url);
      if (response.status === 404) {
        return undefined;
      }
      if (!response.ok) {
        throw new Error('object store download failed');
      }
      return response.text();
    },
    async delete(key) {
      const fos = await forgeClient(client);
      await fos.delete(key);
    },
  };
}

export function createMemoryObjectStore() {
  const objects = new Map();
  return {
    async put(key, body) {
      objects.set(key, String(body));
    },
    async get(key) {
      return objects.has(key) ? objects.get(key) : undefined;
    },
    async delete(key) {
      objects.delete(key);
    },
  };
}
