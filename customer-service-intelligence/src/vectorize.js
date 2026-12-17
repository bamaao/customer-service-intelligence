import { createHash } from 'node:crypto';

import { BGE_MODEL } from './embedder.js';

export const VECTORIZE_INDEX = 'csi-wiki';
export const BGE_DIMENSIONS = 1024;
export const VECTORIZE_MODEL = `cloudflare:${BGE_MODEL}`;

const UPSERT_BATCH = 100;
const DELETE_BATCH = 20;
const QUERY_LIMIT = 50;

export function vectorPointId(pageId, heading = '') {
  return createHash('sha256').update(`${pageId}\n${heading}`).digest('hex').slice(0, 32);
}

export function createVectorIndex({ fetch: fetchImpl, env = {}, indexName = VECTORIZE_INDEX } = {}) {
  const account = String(env.CLOUDFLARE_ACCOUNT_ID ?? '').trim();
  const token = String(env.CLOUDFLARE_API_TOKEN ?? '').trim();
  if (!account || !token || typeof fetchImpl !== 'function') {
    return null;
  }
  const name = String(indexName || VECTORIZE_INDEX).trim() || VECTORIZE_INDEX;
  let pending = null;
  const client = {
    name,
    model: VECTORIZE_MODEL,
    dimensions: BGE_DIMENSIONS,
    upsert(records) {
      return upsertRecords(client, records);
    },
    query(vector, options) {
      return queryRecords(client, vector, options);
    },
    remove(ids) {
      return removeRecords(client, ids);
    },
  };

  async function ready() {
    if (!pending) {
      pending = ensureIndex().catch((error) => {
        pending = null;
        throw error;
      });
    }
    return pending;
  }

  async function ensureIndex() {
    const current = await send('GET', indexPath(account, name));
    if (current.response.status === 404) {
      const created = await send('POST', collectionPath(account), {
        name,
        description: 'CSI wiki dense index for bge-m3',
        config: { dimensions: BGE_DIMENSIONS, metric: 'cosine' },
      });
      if (created.response.status !== 409) {
        assertOk(created, 'create');
      }
      assertIndex(await send('GET', indexPath(account, name)), 'read');
      return;
    }
    assertOk(current, 'read');
    assertIndex(current, 'read');
  }

  async function upsertRecords(target, records = []) {
    const rows = (records || []).filter((record) => record?.id && Array.isArray(record.values));
    if (rows.length === 0) {
      return { upserted: 0 };
    }
    await ready();
    for (const record of rows) {
      if (record.values.length !== target.dimensions) {
        throw new Error(`cloudflare vectorize expected ${target.dimensions} dimensions`);
      }
    }
    for (let index = 0; index < rows.length; index += UPSERT_BATCH) {
      const batch = rows.slice(index, index + UPSERT_BATCH);
      const body = batch
        .map((record) =>
          JSON.stringify({
            id: record.id,
            values: record.values,
            metadata: {
              pageId: String(record.metadata?.pageId || ''),
              heading: String(record.metadata?.heading || ''),
            },
          }),
        )
        .join('\n');
      assertOk(await send('POST', `${indexPath(account, name)}/upsert`, body, 'application/x-ndjson'), 'upsert');
    }
    return { upserted: rows.length };
  }

  async function queryRecords(target, vector, options = {}) {
    if (!Array.isArray(vector) || vector.length !== target.dimensions) {
      throw new Error(`cloudflare vectorize expected ${target.dimensions} dimensions`);
    }
    await ready();
    const topK = Math.min(QUERY_LIMIT, Math.max(Number(options.topK) || 5, 1));
    const result = await send('POST', `${indexPath(account, name)}/query`, {
      vector,
      topK,
      returnMetadata: 'all',
    });
    assertOk(result, 'query');
    const matches = result.body?.result?.matches;
    if (!Array.isArray(matches)) {
      throw new Error('cloudflare vectorize query returned no matches');
    }
    return matches.map((match) => ({
      id: match?.id,
      score: Number(match?.score) || 0,
      metadata: {
        pageId: String(match?.metadata?.pageId || ''),
        heading: String(match?.metadata?.heading || ''),
      },
    }));
  }

  async function removeRecords(_target, ids = []) {
    const unique = [...new Set((ids || []).filter(Boolean))];
    if (unique.length === 0) {
      return { removed: 0 };
    }
    await ready();
    for (let index = 0; index < unique.length; index += DELETE_BATCH) {
      assertOk(
        await send('POST', `${indexPath(account, name)}/delete_by_ids`, {
          ids: unique.slice(index, index + DELETE_BATCH),
        }),
        'delete',
      );
    }
    return { removed: unique.length };
  }

  async function send(method, path, body, contentType = 'application/json') {
    const response = await fetchImpl(`https://api.cloudflare.com/client/v4${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': contentType }),
      },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    let parsed = null;
    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }
    return { response, body: parsed };
  }

  return client;
}

function collectionPath(account) {
  return `/accounts/${encodeURIComponent(account)}/vectorize/v2/indexes`;
}

function indexPath(account, name) {
  return `${collectionPath(account)}/${encodeURIComponent(name)}`;
}

function assertOk(result, action) {
  if (!result.response.ok || result.body?.success === false) {
    const detail = result.body?.errors?.[0]?.message;
    throw new Error(
      detail
        ? `cloudflare vectorize ${action} returned ${result.response.status}: ${detail}`
        : `cloudflare vectorize ${action} returned ${result.response.status}`,
    );
  }
}

function assertIndex(result, action) {
  assertOk(result, action);
  const config = result.body?.result?.config;
  if (config?.dimensions !== BGE_DIMENSIONS || config?.metric !== 'cosine') {
    throw new Error(
      `cloudflare vectorize index has ${config?.dimensions ?? 'unknown'} dimensions and metric ${config?.metric ?? 'unknown'}`,
    );
  }
}
