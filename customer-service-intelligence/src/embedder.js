export const BGE_MODEL = '@cf/baai/bge-m3';
export const GEMINI_MODEL = 'gemini-embedding-2';
export const GEMINI_DIMENSIONS = 768;

const BGE_ID = `cloudflare:${BGE_MODEL}`;
const GEMINI_ID = `google:${GEMINI_MODEL}`;
const BATCH_SIZE = 16;

export function createEmbeddingClient({ fetch: fetchImpl, env = {} } = {}) {
  const account = String(env.CLOUDFLARE_ACCOUNT_ID ?? '').trim();
  const token = String(env.CLOUDFLARE_API_TOKEN ?? '').trim();
  if (account && token) {
    return cloudflareEmbedder({ fetch: fetchImpl, account, token });
  }
  const apiKey = String(env.GEMINI_API_KEY ?? '').trim();
  if (apiKey) {
    return geminiEmbedder({ fetch: fetchImpl, apiKey });
  }
  return null;
}

function cloudflareEmbedder({ fetch: fetchImpl, account, token }) {
  return {
    kind: 'dense',
    model: BGE_ID,
    embed(entry) {
      return embedFirst(this, entry);
    },
    async embedMany(entries) {
      const vectors = [];
      for (const batch of chunks(entries, BATCH_SIZE)) {
        const response = await fetchImpl(cloudflareUrl(account), {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ text: batch.map(cloudflareInput) }),
        });
        if (!response.ok) {
          throw new Error(`cloudflare embeddings returned ${response.status}`);
        }
        const rows = readCloudflareVectors(await response.json());
        if (rows.length !== batch.length) {
          throw new Error('cloudflare embeddings count mismatch');
        }
        vectors.push(...rows);
      }
      return vectors;
    },
  };
}

function geminiEmbedder({ fetch: fetchImpl, apiKey }) {
  return {
    kind: 'dense',
    model: GEMINI_ID,
    embed(entry) {
      return embedFirst(this, entry);
    },
    async embedMany(entries) {
      const vectors = [];
      for (const batch of chunks(entries, BATCH_SIZE)) {
        const response = await fetchImpl(
          `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:batchEmbedContents`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify({
              requests: batch.map((entry) => ({
                model: `models/${GEMINI_MODEL}`,
                content: { parts: [{ text: geminiInput(entry) }] },
                outputDimensionality: GEMINI_DIMENSIONS,
              })),
            }),
          },
        );
        if (!response.ok) {
          throw new Error(`gemini embeddings returned ${response.status}`);
        }
        const rows = readGeminiVectors(await response.json());
        if (rows.length !== batch.length) {
          throw new Error('gemini embeddings count mismatch');
        }
        vectors.push(...rows);
      }
      return vectors;
    },
  };
}

async function embedFirst(embedder, entry) {
  const [vector] = await embedder.embedMany([normalizeEntry(entry)]);
  return vector;
}

function cloudflareUrl(account) {
  return `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/run/${BGE_MODEL}`;
}

function cloudflareInput(entry) {
  const item = normalizeEntry(entry);
  const title = item.title ? `${item.title}\n` : '';
  return clip(`${title}${item.text}`, 8000);
}

function geminiInput(entry) {
  const item = normalizeEntry(entry);
  if (item.role === 'query') {
    return `task: search result | query: ${clip(item.text, 8000)}`;
  }
  const title = clip(item.title || 'none', 200) || 'none';
  return `title: ${title} | text: ${clip(item.text, 8000)}`;
}

function normalizeEntry(entry) {
  if (typeof entry === 'string') {
    return { role: 'document', title: '', text: entry };
  }
  return {
    role: entry?.role === 'query' ? 'query' : 'document',
    title: String(entry?.title ?? ''),
    text: String(entry?.text ?? ''),
  };
}

function readCloudflareVectors(body) {
  const data = body?.result?.data ?? body?.data;
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error('cloudflare embeddings response was empty');
  }
  if (Array.isArray(data[0])) {
    return data;
  }
  if (Array.isArray(data[0]?.embedding)) {
    return data.map((item) => item.embedding);
  }
  throw new Error('cloudflare embeddings response was empty');
}

function readGeminiVectors(body) {
  const rows = body?.embeddings || (body?.embedding ? [body.embedding] : null);
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('gemini embeddings response was empty');
  }
  return rows.map((item) => item?.values);
}

function chunks(values, size) {
  const batches = [];
  for (let index = 0; index < values.length; index += size) {
    batches.push(values.slice(index, index + size));
  }
  return batches;
}

function clip(value, limit) {
  return String(value ?? '').slice(0, limit);
}
