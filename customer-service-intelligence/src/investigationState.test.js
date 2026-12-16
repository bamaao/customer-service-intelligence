import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  linkTicket,
  openProblem,
  recordDiagnostic,
  submitReview,
  toResolution,
} from './investigationState.js';

test('opening a problem can link several tickets and keeps the same investigation', () => {
  const opened = openProblem(null, {
    problemId: 'PRB-7',
    summary: 'Timeouts',
    ticketKey: 'SD-1',
  });
  const linked = linkTicket(linkTicket(opened, 'SD-2'), 'SD-1');

  assert.deepEqual(linked.tickets, ['SD-1', 'SD-2']);
  assert.equal(linked.status, 'Investigation');
  assert.equal(linked.hypotheses.length, 0);
  assert.equal(openProblem(linked, { problemId: 'PRB-7', ticketKey: 'SD-3' }).id, 'PRB-7');
  assert.deepEqual(openProblem(linked, { problemId: 'PRB-7', ticketKey: 'SD-3' }).tickets, [
    'SD-1',
    'SD-2',
    'SD-3',
  ]);
});

test('diagnostic and review append recoverable tasks without confirming a hypothesis', () => {
  const opened = openProblem(null, { problemId: 'PRB-7', ticketKey: 'SD-1' });
  opened.hypotheses.push({
    id: 'A',
    title: 'Pool exhaustion',
    status: 'Under Investigation',
    supporting: 'A recent change.',
    contradicting: 'No production metric yet.',
  });

  const diagnosed = recordDiagnostic(opened);
  const reviewed = submitReview(diagnosed);

  assert.equal(reviewed.hypotheses[0].status, 'Under Investigation');
  assert.equal(reviewed.status, 'Investigation');
  assert.deepEqual(
    reviewed.tasks.map((task) => [task.id, task.dependsOnTaskId, task.taskType]),
    [
      ['TSK-0001', null, 'diagnostic'],
      ['TSK-0002', 'TSK-0001', 'human_review'],
    ],
  );
  assert.equal(reviewed.audit.length, 2);
  assert.equal(toResolution(reviewed).source.kind, 'sql');
  assert.equal(toResolution(reviewed).problem.tasks[1].dependsOnTaskId, 'TSK-0001');
});
