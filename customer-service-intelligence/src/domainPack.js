export const investigationPolicy = {
  maxTasks: 8,
  maxDepth: 2,
  maxRetries: 1,
  leaseMs: 1000,
  maxParallel: 4,
  maxSearches: 32,
};

export const governanceDefaults = {
  retentionDays: 0,
  maxSearches: investigationPolicy.maxSearches,
  projectKeys: [],
};

export const customerServicePack = {
  id: 'customer-service',
  evidenceSources: ['jsm_ticket', 'confluence_page', 'incident', 'bug', 'pull_request', 'commit', 'deployment'],
  investigation: investigationPolicy,
  governance: governanceDefaults,
  indexes: {
    keyword: { storage: 'adapter' },
    vector: { storage: 'object-store' },
    graph: { storage: 'object-store' },
  },
};

export function indexCatalog(pack = customerServicePack) {
  return Object.entries(pack.indexes).map(([kind, spec]) => ({ kind, storage: spec.storage }));
}
