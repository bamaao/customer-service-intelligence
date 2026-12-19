import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  cancelInvestigationTask,
  confirmCause,
  confirmHypothesis,
  finishAction,
  finishInvestigationTask,
  linkTicket,
  openProblem,
  INVESTIGATION_POLICY,
  planInvestigation,
  prepareInvestigationRun,
  proposeHypothesis,
  proposeSolution,
  recordEvidence,
  recordRelationship,
  recordValidation,
  rejectHypothesis,
  stageAction,
} from './investigationState.js';

function ready(summary = 'API timeout after upgrade') {
  let state = openProblem(null, {
    problemId: 'PRB-1',
    summary,
    ticketKey: 'SD-1',
    description: 'HTTP 504 while submitting orders',
    context: [{ label: 'field.organization', value: 'Acme' }],
  });
  state = recordEvidence(state, {
    evidenceType: 'bug',
    sourceObjectId: 'BUG-3',
    summary: 'Pool timeout',
    observedAt: '2026-12-18T00:00:00Z',
    collectedAt: '2026-12-18T01:00:00Z',
  });
  return state;
}

test('evidence keeps event time apart from collection time and a passed hypothesis is only supported', () => {
  let state = ready();
  assert.equal(state.evidence[0].observedAt, '2026-12-18T00:00:00Z');
  assert.equal(state.evidence[0].collectedAt, '2026-12-18T01:00:00Z');
  state = proposeHypothesis(state, {
    title: 'Pool exhaustion',
    supportingEvidenceIds: ['EV-0001'],
    impactScope: 'order submission',
    confidence: 'medium',
    confidenceBasis: 'One bug record matches the timeout.',
  });
  assert.equal(state.hypotheses[0].impactScope, 'order submission');
  assert.equal(state.hypotheses[0].confidence, 'medium');
  assert.equal(state.hypotheses[0].status, 'Proposed');
  state = proposeSolution(state, {
    hypothesisId: 'HYP-0001',
    summary: 'Restore the limit',
    validationCriteria: 'Timeout rate stays under 1%',
    risk: 'Latency can rise',
    executor: 'engineering',
    rollback: 'Restore the previous limit',
    targetSystem: 'API gateway',
    precondition: 'A staging replica is available',
    expectedResult: 'Timeouts stop',
  });
  assert.equal(state.plans[0].targetSystem, 'API gateway');
  const failed = recordValidation(state, {
    planId: 'PLN-0001',
    result: 'Failed',
    method: 'monitoring_note',
    observation: 'Error rate was still 4%.',
  });
  assert.equal(failed.hypotheses[0].status, 'Proposed');
  assert.equal(failed.status, 'Investigation');
  assert.equal(failed.investigation.depth, 1);
  assert.ok(failed.investigation.tasks.length > 0);
  const passed = recordValidation(state, {
    planId: 'PLN-0001',
    result: 'Passed',
    method: 'test_result',
  });
  assert.equal(passed.hypotheses[0].status, 'Supported');
  assert.equal(passed.investigation.status, 'Verified');
  assert.equal(passed.status, 'Investigation');
  const confirmed = confirmHypothesis(passed, {
    hypothesisId: 'HYP-0001',
    confirmer: 'Ada',
    basis: 'The rate stayed under 1%.',
    confirmedAt: '2026-12-18T02:00:00Z',
  });
  assert.equal(confirmed.hypotheses[0].confirmedAt, '2026-12-18T02:00:00Z');
  const rejected = rejectHypothesis(state, { hypothesisId: 'HYP-0001', basis: 'A later log contradicted it.' });
  assert.equal(rejected.hypotheses[0].status, 'Rejected');
  assert.throws(
    () => confirmHypothesis(rejected, { hypothesisId: 'HYP-0001', confirmer: 'Ada', basis: 'No.' }),
    /rejected hypothesis/,
  );
});

test('a cause is verified only by a person and similarity stays a clue', () => {
  let state = ready();
  assert.throws(
    () => confirmCause(state, { relation: 'correlation', toId: 'BUG-3', evidenceId: 'EV-0001', confirmer: 'Ada', basis: 'x' }),
    /confirmed cause or fix/,
  );
  state = confirmCause(state, {
    relation: 'caused_by',
    toId: 'BUG-3',
    evidenceId: 'EV-0001',
    confirmer: 'Ada',
    basis: 'The pool change shipped with the failing version.',
  });
  assert.equal(state.relationships.at(-1).relation, 'caused_by');
  assert.equal(state.relationships.at(-1).status, 'Verified');
  assert.equal(state.hypotheses.length, 0);
  state = recordRelationship(state, { relation: 'dependency', toId: 'gateway', evidenceId: 'EV-0001' });
  assert.equal(state.relationships.at(-1).status, 'Proposed');
});

test('investigation tasks run in parallel until a dependency, then retry and stop', () => {
  let state = openProblem(null, {
    problemId: 'PRB-2',
    summary: 'API timeout',
    ticketKey: 'SD-2',
    description: 'production HTTP 504',
  });
  state = recordEvidence(state, { evidenceType: 'incident', sourceObjectId: 'INC-9', summary: 'Gateway incident' });
  state = planInvestigation(state);
  const bug = state.investigation.tasks.find((task) => task.taskType === 'search_bugs');
  const change = state.investigation.tasks.find((task) => task.taskType === 'search_changes');
  const knowledge = state.investigation.tasks.find((task) => task.taskType === 'search_knowledge');
  assert.ok(bug);
  assert.deepEqual(change.dependencyIds, [bug.id]);
  assert.equal(knowledge.priority, 0);
  assert.equal(state.investigation.status, 'AwaitingHuman');

  state = openProblem(null, {
    problemId: 'PRB-3',
    summary: 'API timeout',
    ticketKey: 'SD-3',
    description: 'HTTP 504 in production',
  });
  const supplied = planInvestigation(state);
  assert.equal(supplied.investigation.status, 'AwaitingHuman');
  const version = supplied.understanding.find((item) => item.label === 'ticket.version');
  assert.equal(version, undefined);

  let runnable = openProblem(null, {
    problemId: 'PRB-4',
    summary: 'API timeout',
    ticketKey: 'SD-4',
    description: 'HTTP 504 in production on 3.2.1',
  });
  runnable = planInvestigation(runnable);
  assert.equal(runnable.investigation.status, 'Running');
  const claimed = prepareInvestigationRun(runnable, {
    now: 1_000,
    policy: { ...INVESTIGATION_POLICY, maxParallel: 8 },
  });
  const running = claimed.investigation.tasks.filter((task) => task.status === 'Running');
  assert.ok(running.length > 1);
  assert.equal(running.some((task) => task.taskType === 'search_changes'), false);
  const bugTask = running.find((task) => task.taskType === 'search_bugs');
  let finished = finishInvestigationTask(claimed, {
    taskId: bugTask.id,
    hits: [
      { evidenceType: 'bug', sourceObjectId: 'BUG-9', summary: 'Pool timeout' },
      { evidenceType: 'bug', sourceObjectId: 'BUG-9', summary: 'duplicate' },
      { evidenceType: 'pull_request', sourceObjectId: 'PR-1', summary: 'not allowed on a bug search' },
    ],
  });
  assert.equal(finished.gapHits.filter((hit) => hit.sourceObjectId === 'BUG-9').length, 1);
  assert.equal(finished.investigation.tasks.find((task) => task.id === bugTask.id).status, 'Completed');
  const next = prepareInvestigationRun(finished, {
    now: 3_000,
    policy: { ...INVESTIGATION_POLICY, maxParallel: 8 },
  });
  assert.equal(next.investigation.tasks.find((task) => task.taskType === 'search_changes').status, 'Running');

  const expired = prepareInvestigationRun(claimed, {
    now: 3_000,
    policy: { ...INVESTIGATION_POLICY, maxParallel: 8 },
  });
  assert.equal(expired.investigation.tasks.find((task) => task.id === bugTask.id).retryCount, 1);

  let failing = finishInvestigationTask(claimed, { taskId: bugTask.id, failed: true });
  assert.equal(failing.investigation.tasks.find((task) => task.id === bugTask.id).status, 'Failed');
  failing = prepareInvestigationRun(failing, {
    now: 5_000,
    policy: { ...INVESTIGATION_POLICY, maxParallel: 8 },
  });
  const again = failing.investigation.tasks.find((task) => task.id === bugTask.id);
  assert.equal(again.status, 'Running');
  failing = finishInvestigationTask(failing, { taskId: bugTask.id, failed: true });
  assert.equal(failing.investigation.tasks.find((task) => task.id === bugTask.id).status, 'DeadLetter');

  const cancelled = cancelInvestigationTask(claimed, { taskId: running.find((task) => task.id !== bugTask.id).id });
  assert.equal(
    cancelled.investigation.tasks.find((task) => task.id !== bugTask.id && task.status === 'Cancelled').status,
    'Cancelled',
  );

  let limited = openProblem(null, {
    problemId: 'PRB-5',
    summary: 'API timeout',
    ticketKey: 'SD-5',
    description: 'HTTP 504 in production on 3.2.1',
  });
  limited.investigation.depth = 2;
  limited = planInvestigation(limited);
  assert.equal(limited.investigation.status, 'Stopped');
  assert.equal(limited.status, 'Investigation');
});

test('an executed action with no open retrieval is solution executed and the problem stays open', () => {
  let state = openProblem(null, {
    problemId: 'PRB-6',
    summary: 'API timeout',
    ticketKey: 'SD-6',
    description: 'HTTP 504 in production on 3.2.1',
  });
  state = linkTicket(state, 'SD-7');
  for (const item of [
    ['bug', 'BUG-1'],
    ['incident', 'INC-1'],
    ['knowledge', 'PAGE-1'],
    ['pull_request', 'PR-1'],
    ['deployment', 'DEP-1'],
  ]) {
    state = recordEvidence(state, { evidenceType: item[0], sourceObjectId: item[1], summary: item[1] });
  }
  const staged = stageAction(state, { actionType: 'jsm_note', target: 'SD-6', summary: 'Checked the pool' });
  staged.state.actions.find((action) => action.id === staged.action.id).status = 'Ready';
  const approved = finishAction(staged.state, { actionId: staged.action.id, ok: true, resultRef: 'note-1' });
  const planned = planInvestigation(approved);
  assert.equal(planned.investigation.status, 'SolutionExecuted');
  assert.equal(planned.status, 'Investigation');
});
