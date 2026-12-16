export const customerServicePack = {
  id: 'customer-service',
  evidenceSources: ['jsm_ticket', 'confluence_page', 'incident', 'bug', 'pull_request'],
  indexes: {
    keyword: { storage: 'adapter' },
    vector: { storage: 'external' },
    graph: { storage: 'external' },
  },
};

export function indexCatalog(pack = customerServicePack) {
  return Object.entries(pack.indexes).map(([kind, spec]) => ({ kind, storage: spec.storage }));
}
