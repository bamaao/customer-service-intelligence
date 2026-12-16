import Resolver from '@forge/resolver';
import {
  getCustomer360,
  getKnowledgeIntelligence,
  getProblemResolution,
  getServiceWorkspace,
  getTicketIntelligence,
} from './sampleData';

const resolver = new Resolver();

// Prototype read model. These are structured records, not model estimates.
// Replace with JSM issue data and the ticket-understanding pipeline before release.
resolver.define('getServiceWorkspace', () => getServiceWorkspace());

resolver.define('getTicketIntelligence', ({ payload }) =>
  getTicketIntelligence(payload?.ticketKey)
);

resolver.define('getProblemResolution', ({ payload }) =>
  getProblemResolution(payload?.problemId)
);

resolver.define('getCustomer360', ({ payload }) => getCustomer360(payload?.customerId));

resolver.define('getKnowledgeIntelligence', () => getKnowledgeIntelligence());

export const handler = resolver.getDefinitions();
