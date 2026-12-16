import { customerServicePack } from './domainPack.js';
import { searchTerms } from './queue.js';

export function documentsFromProblem(problem) {
  return [
    ...(problem.tickets || []).map((ticket) => ({
      id: ticket,
      source: 'jsm_ticket',
      title: ticket,
      text: ticket,
    })),
    ...(problem.evidence || []).map((item) => ({
      id: item.id,
      source: item.evidenceType,
      title: item.sourceObjectId || item.id,
      text: `${item.summary || ''} ${item.sourceObjectId || ''}`,
    })),
    ...(problem.hypotheses || []).map((item) => ({
      id: item.id,
      source: 'hypothesis',
      title: item.title,
      text: `${item.title || ''} ${item.supporting || ''}`,
      status: item.status,
    })),
  ];
}

const VECTOR_WIDTH = 64;

function objectKey(kind, problemId) {
  const safe = String(problemId ?? '').replace(/[^A-Za-z0-9_-]/g, '_');
  return `csi-index-${kind}-${safe}`;
}

function requireObjectStore(objectStore, problemId) {
  if (!objectStore) {
    const error = new Error('object store is not configured');
    error.code = 'object_store_required';
    throw error;
  }
  if (!problemId) {
    const error = new Error('problem id is required');
    error.code = 'problem_id_required';
    throw error;
  }
}

function tokenSet(text) {
  return [...new Set(searchTerms(text).map((term) => term.toLowerCase()))];
}

function embed(text) {
  const vector = Array(VECTOR_WIDTH).fill(0);
  for (const term of tokenSet(text)) {
    let hash = 0;
    for (const char of term) {
      hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
    }
    vector[hash % VECTOR_WIDTH] += 1;
  }
  const norm = Math.hypot(...vector);
  if (norm === 0) {
    return vector;
  }
  return vector.map((value) => value / norm);
}

function cosine(left, right) {
  return left.reduce((sum, value, index) => sum + value * (right[index] || 0), 0);
}

function hitFrom(entry) {
  return {
    id: entry.id,
    source: entry.source,
    title: entry.title,
    ...(entry.status ? { status: entry.status } : {}),
  };
}

function summaryOf(document) {
  const title = String(document.title || '').trim();
  const text = String(document.text || '').trim();
  if (title && text.toLowerCase().endsWith(title.toLowerCase())) {
    return text.slice(0, text.length - title.length).trim();
  }
  return text;
}

function graphEdges(documents) {
  const evidence = documents.filter((document) => document.source !== 'hypothesis' && document.source !== 'jsm_ticket');
  const edges = [];
  for (const ticket of documents.filter((document) => document.source === 'jsm_ticket')) {
    const key = String(ticket.id || '').toLowerCase();
    for (const item of evidence) {
      if (`${item.title || ''} ${item.text || ''}`.toLowerCase().includes(key)) {
        edges.push({ from: ticket.id, to: item.id });
      }
    }
  }
  for (const hypothesis of documents.filter((document) => document.source === 'hypothesis')) {
    const haystack = `${hypothesis.title || ''} ${hypothesis.text || ''}`.toLowerCase();
    for (const item of evidence) {
      const needles = [item.id, item.title, summaryOf(item)]
        .map((value) => String(value || '').trim().toLowerCase())
        .filter((value) => value.length >= 2);
      if (needles.some((needle) => haystack.includes(needle))) {
        edges.push({ from: hypothesis.id, to: item.id });
      }
    }
  }
  return edges;
}

function vectorPayload(documents) {
  return {
    entries: documents.map((document) => ({
      id: document.id,
      source: document.source,
      title: document.title,
      ...(document.status ? { status: document.status } : {}),
      vector: embed(`${document.title || ''} ${document.text || ''}`),
    })),
  };
}

function graphPayload(documents) {
  return {
    nodes: documents.map((document) => ({
      id: document.id,
      source: document.source,
      title: document.title,
      text: document.text || '',
      ...(document.status ? { status: document.status } : {}),
    })),
    edges: graphEdges(documents),
  };
}

function createStoredIndex(kind, documents, { objectStore, problemId } = {}) {
  const key = objectKey(kind, problemId);
  return {
    kind,
    storage: 'object-store',
    async save() {
      requireObjectStore(objectStore, problemId);
      const payload = kind === 'vector' ? vectorPayload(documents) : graphPayload(documents);
      await objectStore.put(key, JSON.stringify(payload));
    },
    async search(query) {
      requireObjectStore(objectStore, problemId);
      const terms = tokenSet(query);
      if (terms.length === 0) {
        return [];
      }
      const raw = await objectStore.get(key);
      if (raw == null) {
        const error = new Error('index object is not stored');
        error.code = 'index_not_stored';
        throw error;
      }
      const payload = JSON.parse(raw);
      if (kind === 'vector') {
        const queryVector = embed(query);
        return payload.entries
          .map((entry, index) => ({ entry, index, score: cosine(queryVector, entry.vector) }))
          .filter((item) => item.score > 0)
          .sort((left, right) => right.score - left.score || left.index - right.index)
          .map((item) => hitFrom(item.entry));
      }
      const matched = payload.nodes.filter((node) => {
        const text = `${node.title || ''} ${node.text || ''}`.toLowerCase();
        return terms.every((term) => text.includes(term));
      });
      const matchedIds = new Set(matched.map((node) => node.id));
      const neighbors = payload.nodes.filter(
        (node) =>
          !matchedIds.has(node.id) &&
          payload.edges.some(
            (edge) =>
              (matchedIds.has(edge.from) && edge.to === node.id) ||
              (matchedIds.has(edge.to) && edge.from === node.id),
          ),
      );
      return [...matched, ...neighbors].map(hitFrom);
    },
  };
}

export function createRetrievalIndex(kind, documents = [], pack = customerServicePack, options = {}) {
  const spec = pack.indexes[kind];
  if (!spec) {
    throw new Error('index is not in the domain pack');
  }
  if (spec.storage === 'object-store') {
    return createStoredIndex(kind, documents, options);
  }
  return {
    kind,
    storage: 'adapter',
    search(query) {
      const terms = searchTerms(query).map((term) => term.toLowerCase());
      if (terms.length === 0) {
        return [];
      }
      return documents
        .filter((document) => {
          const text = `${document.title || ''} ${document.text || ''}`.toLowerCase();
          return terms.every((term) => text.includes(term));
        })
        .map((document) => ({
          id: document.id,
          source: document.source,
          title: document.title,
          ...(document.status ? { status: document.status } : {}),
        }));
    },
  };
}
