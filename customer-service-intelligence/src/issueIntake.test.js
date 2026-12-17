import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createMemoryProblemStore } from './investigationState.js';
import { intakeIssue, recordIntake } from './issueIntake.js';

test('a created issue opens one recoverable problem and a repeat does not add another ticket', async () => {
  assert.equal(intakeIssue({}), null);
  assert.equal(intakeIssue({ issue: { key: 'not a key' } }), null);

  const store = createMemoryProblemStore();
  const event = {
    issue: {
      key: 'SD-4',
      fields: {
        summary: 'API timeout',
        description: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'HTTP 504 in production' }] }],
        },
        organization: { name: 'Acme' },
      },
    },
  };
  const first = await recordIntake(store, event);
  const second = await recordIntake(store, event);
  const saved = await store.read('PRB-SD-4');

  assert.equal(first.accepted, true);
  assert.equal(second.accepted, true);
  assert.equal(saved.summary, 'API timeout');
  assert.deepEqual(saved.tickets, ['SD-4']);
  assert.equal(saved.hypotheses.length, 0);
  assert.equal(saved.relationships[0].relation, 'reported_as');
  assert.equal(saved.understanding.find((item) => item.label === 'ticket.error').value, '504');
  assert.equal(saved.understanding.find((item) => item.label === 'ticket.environment').basis, 'ticket.observedText');
  assert.equal(saved.context[0].value, 'Acme');
  assert.equal(saved.gaps.find((gap) => gap.id === 'GAP-version').status, 'Open');
  assert.equal(saved.understanding.filter((item) => item.label === 'ticket.symptom').length, 1);
});
