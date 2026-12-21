import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createMemoryProblemStore, openProblem } from './investigationState.js';
import { createMemoryObjectStore } from './objectStore.js';
import { createReadHandlers } from './readModel.js';
import { createRovoActions } from './rovoActions.js';

const installed = { id: 'install-1' };

test('rovo actions only read tickets, problems, and wiki hits', async () => {
  const problemStore = createMemoryProblemStore();
  await problemStore.save(
    openProblem(null, { problemId: 'PRB-7', summary: 'Timeouts', ticketKey: 'SD-9' }),
  );
  const handlers = createReadHandlers({
    problemStore,
    objectStore: createMemoryObjectStore(),
    jira: {
      issue: async () => ({
        key: 'SD-9',
        summary: 'Payment timeout',
        priority: 'High',
        description: 'Payments time out.',
        project: 'Support',
        status: 'Open',
      }),
      search: async () => [],
      confluence: async () => [],
    },
  });
  const rovo = createRovoActions(handlers);
  const context = { installation: installed };
  const ticket = await rovo.readTicket({ ticketKey: 'SD-9' }, context);
  const problem = await rovo.readProblem({ problemId: 'PRB-7' }, context);
  const wiki = await rovo.searchWiki({ query: '504' }, context);

  assert.equal(ticket.found, true);
  assert.equal(ticket.ticket.key, 'SD-9');
  assert.equal(problem.found, true);
  assert.equal(problem.problem.id, 'PRB-7');
  assert.equal(wiki.compiled, false);
  assert.equal(typeof handlers.confirmProblemHypothesis, 'function');
  assert.equal(Object.keys(rovo).sort().join(','), 'readProblem,readTicket,searchWiki');
});
