import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  decideAction,
  finishAction,
  linkTicket,
  openProblem,
  proposeHypothesis,
  proposeSolution,
  recordDiagnostic,
  recordEvidence,
  recordValidation,
  stageAction,
  submitKnowledgeReview,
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

test('incident, bug, and pull request stay evidence and a failed solution returns to investigation', () => {
  let state = openProblem(null, { problemId: 'PRB-7', summary: 'Timeouts' });
  state = recordEvidence(state, { evidenceType: 'bug', sourceObjectId: 'BUG-1', summary: 'Pool change' });
  state = recordEvidence(state, { evidenceType: 'incident', sourceObjectId: 'INC-4', summary: 'Timeout incident' });
  state = recordEvidence(state, { evidenceType: 'pull_request', sourceObjectId: 'PR-9', summary: 'Config commit' });
  state = recordEvidence(state, { evidenceType: 'bug', sourceObjectId: 'BUG-1', summary: 'Pool change again' });
  const beforeSolution = proposeHypothesis(state, {
    title: 'Pool exhaustion',
    supportingEvidenceIds: ['EV-0001'],
    contradictingEvidenceIds: ['EV-0002'],
  });

  assert.equal(state.evidence.length, 3);
  assert.equal(state.hypotheses.length, 0);
  assert.equal(beforeSolution.hypotheses[0].status, 'Under Investigation');
  assert.deepEqual(beforeSolution.hypotheses[0].supportingEvidenceIds, ['EV-0001']);
  assert.equal(beforeSolution.hypotheses[0].contradicting, 'Timeout incident');
  assert.throws(
    () => proposeSolution(beforeSolution, { hypothesisId: 'HYP-0001', summary: 'Restore the limit' }),
    /validation criteria is required/,
  );
  assert.equal(beforeSolution.plans.length, 0);

  const planned = proposeSolution(beforeSolution, {
    hypothesisId: 'HYP-0001',
    summary: 'Restore the limit',
    validationCriteria: 'Timeout rate stays under 1% for 30 minutes',
  });
  planned.status = 'Resolved';
  const failed = recordValidation(planned, { planId: 'PLN-0001', result: 'Failed' });
  const passed = recordValidation(planned, { planId: 'PLN-0001', result: 'Passed' });

  assert.equal(failed.status, 'Investigation');
  assert.equal(failed.plans[0].validationStatus, 'Failed');
  assert.equal(failed.hypotheses[0].status, 'Under Investigation');
  assert.equal(failed.steps.find((step) => step.name === 'Resolution Validation').status, 'Pending');
  assert.equal(passed.status, 'Investigation');
  assert.equal(passed.hypotheses[0].status, 'Under Investigation');
  assert.equal(passed.plans[0].validationCriteria, 'Timeout rate stays under 1% for 30 minutes');
});

test('high-risk writes wait for approval and knowledge is published only from review', () => {
  let state = openProblem(null, { problemId: 'PRB-7', summary: 'Timeouts', ticketKey: 'SD-1' });
  state.hypotheses.push({ id: 'HYP-0001', title: 'Pool exhaustion', status: 'Under Investigation', supporting: 'Pool change' });
  const draft = stageAction(state, { actionType: 'confluence_draft', target: 'SUP', summary: 'Timeout runbook' });
  const drafted = finishAction(draft.state, { actionId: draft.action.id, ok: true, resultRef: '99' });
  const reviewed = submitKnowledgeReview(drafted, { knowledgeId: 'KNW-0001' });
  const blocked = stageAction(state, { actionType: 'link_bug', target: 'SD-1|BUG-1', summary: 'Link the existing bug' });
  const rejected = decideAction(blocked.state, { actionId: blocked.action.id, decision: 'rejected' });
  const approved = decideAction(blocked.state, { actionId: blocked.action.id, decision: 'approved' });
  const linked = finishAction(approved.state, { actionId: approved.action.id, ok: true, resultRef: 'SD-1|BUG-1' });
  const again = stageAction(linked, { actionType: 'link_bug', target: 'SD-1|BUG-1', summary: 'Link the existing bug' });
  const reply = stageAction(linked, { actionType: 'customer_reply', target: 'SD-1', summary: 'We are investigating' });
  const held = finishAction(decideAction(reply.state, { actionId: reply.action.id, decision: 'approved' }).state, {
    actionId: reply.action.id,
    ok: true,
    resultRef: 'held',
  });

  assert.equal(draft.execute, true);
  assert.equal(drafted.knowledge[0].status, 'Pending compilation');
  assert.throws(
    () => stageAction(drafted, { actionType: 'publish_knowledge', target: 'KNW-0001', summary: 'Publish the runbook' }),
    /pending review/,
  );
  assert.equal(reviewed.knowledge[0].status, 'Pending review');
  const publication = stageAction(reviewed, {
    actionType: 'publish_knowledge',
    target: 'KNW-0001',
    summary: 'Publish the runbook',
  });
  const published = finishAction(decideAction(publication.state, { actionId: publication.action.id, decision: 'approved' }).state, {
    actionId: publication.action.id,
    ok: true,
    resultRef: 'KNW-0001',
  });

  assert.equal(blocked.execute, false);
  assert.equal(blocked.state.status, 'AwaitingApproval');
  assert.equal(rejected.execute, false);
  assert.equal(rejected.state.status, 'Investigation');
  assert.equal(approved.execute, true);
  assert.equal(again.execute, false);
  assert.equal(linked.actions.filter((item) => item.actionType === 'link_bug').length, 1);
  assert.equal(held.actions.find((item) => item.actionType === 'customer_reply').resultRef, 'held');
  assert.equal(published.knowledge[0].status, 'Published');
  assert.equal(published.hypotheses[0].status, 'Under Investigation');
  assert.equal(published.status, 'Investigation');
});
