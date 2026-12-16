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

export function createRetrievalIndex(kind, documents = [], pack = customerServicePack) {
  const spec = pack.indexes[kind];
  if (!spec) {
    throw new Error('index is not in the domain pack');
  }
  if (spec.storage === 'external') {
    return {
      kind,
      storage: 'external',
      search() {
        const error = new Error('external index is not attached');
        error.code = 'external_index';
        throw error;
      },
    };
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
