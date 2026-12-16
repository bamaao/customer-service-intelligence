import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ticketSections } from './ticketView.js';

test('search evidence renders without an analysis conclusion', () => {
  assert.deepEqual(
    ticketSections({
      description: 'Payments time out.',
      understanding: [],
      evidence: [{ title: 'ticket.similarTickets', detail: 'SD-2' }],
    }),
    { description: true, understanding: false, evidence: true, conclusion: false },
  );
});

test('a header-only ticket has no analysis sections', () => {
  assert.deepEqual(ticketSections({ description: '', understanding: [], evidence: [] }), {
    description: false,
    understanding: false,
    evidence: false,
    conclusion: false,
  });
});
