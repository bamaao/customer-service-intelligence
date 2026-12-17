export const customerServicePack = {
  id: 'customer-service',
  evidenceSources: ['jsm_ticket', 'confluence_page', 'incident', 'bug', 'pull_request', 'commit', 'deployment'],
  indexes: {
    keyword: { storage: 'adapter' },
    vector: { storage: 'object-store' },
    graph: { storage: 'object-store' },
  },
};

export function indexCatalog(pack = customerServicePack) {
  return Object.entries(pack.indexes).map(([kind, spec]) => ({ kind, storage: spec.storage }));
}
