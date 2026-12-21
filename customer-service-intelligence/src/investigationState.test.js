import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  closeProblem,
  confirmHypothesis,
  decideAction,
  finishAction,
  linkTicket,
  openProblem,
  proposeHypothesis,
  proposeSolution,
  decideGapHit,
  recordDiagnostic,
  decideAgentHit,
  recordEvidence,
  stageGapHits,
  startAgentRun,
  recordValidation,
  revertPublication,
  stageAction,
  submitKnowledgeReview,
  submitReview,
  supplyField,
  toResolution,
} from './investigationState.js';

test('problem status follows the lifecycle instead of staying on investigation', () => {
  const opened = openProblem(null, {
    problemId: 'PRB-7',
    summary: 'Timeouts',
    ticketKey: 'SD-1',
  });
  assert.equal(opened.status, 'AwaitingInformation');

  const supplied = supplyField(supplyField(opened, { label: 'ticket.version', value: '3.2.1' }), {
    label: 'ticket.environment',
    value: 'production',
  });
  assert.equal(supplied.status, 'Investigating');

  const waiting = stageAction(supplied, {
    actionType: 'jsm_note',
    target: 'SD-1',
    summary: 'Need a note',
  });
  assert.equal(waiting.state.status, 'AwaitingApproval');
});

test('opening a problem can link several tickets and keeps the same investigation', () => {
  const opened = openProblem(null, {
    problemId: 'PRB-7',
    summary: 'Timeouts',
    ticketKey: 'SD-1',
  });
  const linked = linkTicket(linkTicket(opened, 'SD-2'), 'SD-1');

  assert.deepEqual(linked.tickets, ['SD-1', 'SD-2']);
  assert.equal(linked.status, 'AwaitingInformation');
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
  assert.equal(reviewed.status, 'AwaitingInformation');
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
  assert.throws(
    () =>
      proposeSolution(beforeSolution, {
        hypothesisId: 'HYP-0001',
        summary: 'Restore the limit',
        validationCriteria: 'Timeout rate stays under 1% for 30 minutes',
      }),
    /solution risk is required/,
  );
  assert.equal(beforeSolution.plans.length, 0);

  const planned = proposeSolution(beforeSolution, {
    hypothesisId: 'HYP-0001',
    summary: 'Restore the limit',
    validationCriteria: 'Timeout rate stays under 1% for 30 minutes',
    risk: 'Raising the limit can increase latency',
    executor: 'engineering',
    rollback: 'Restore the previous limit',
  });
  planned.status = 'Resolved';
  assert.throws(
    () => recordValidation(planned, { planId: 'PLN-0001', result: 'Passed' }),
    /validation method is required/,
  );
  const failed = recordValidation(planned, {
    planId: 'PLN-0001',
    result: 'Failed',
    method: 'test_result',
  });
  const passed = recordValidation(planned, {
    planId: 'PLN-0001',
    result: 'Passed',
    method: 'support_confirmation',
  });

  assert.equal(failed.status, 'AwaitingInformation');
  assert.equal(failed.plans[0].validationStatus, 'Failed');
  assert.equal(failed.hypotheses[0].status, 'Under Investigation');
  assert.equal(failed.steps.find((step) => step.name === 'Resolution Validation').status, 'Pending');
  assert.equal(passed.status, 'AwaitingInformation');
  assert.equal(passed.hypotheses[0].status, 'Supported');
  assert.equal(passed.plans[0].validationCriteria, 'Timeout rate stays under 1% for 30 minutes');
  assert.equal(passed.plans[0].risk, 'Raising the limit can increase latency');
  assert.equal(passed.plans[0].executor, 'engineering');
  assert.equal(passed.plans[0].rollback, 'Restore the previous limit');
  assert.equal(passed.plans[0].validationMethod, 'support_confirmation');
  const inconclusive = recordValidation(planned, {
    planId: 'PLN-0001',
    result: 'Inconclusive',
    method: 'customer_confirmation',
  });
  assert.equal(inconclusive.hypotheses[0].status, 'Under Investigation');
  assert.equal(inconclusive.gaps.some((gap) => gap.kind === 'human_confirmation'), false);
  assert.throws(
    () => confirmHypothesis(inconclusive, { hypothesisId: 'HYP-0001', confirmer: 'Ada', basis: 'Still unclear.' }),
    /passed validation/,
  );
  const review = recordValidation(planned, {
    planId: 'PLN-0001',
    result: 'Requires Human Review',
    method: 'support_confirmation',
    observation: 'Staging still needs another person to confirm.',
  });
  const reviewStep = review.steps.find((step) => step.name === 'Resolution Validation');
  assert.equal(review.plans[0].validationStatus, 'Requires Human Review');
  assert.equal(reviewStep.status, 'In Progress');
  assert.equal(reviewStep.detail, 'problem.validationNeedsReview');
  const stored = structuredClone(review);
  stored.steps = stored.steps.map((step) =>
    step.name === 'Resolution Validation'
      ? {
          ...step,
          status: 'Pending',
          detail: 'Validation needs another person to review. The hypothesis stays unconfirmed.',
        }
      : step,
  );
  const shown = toResolution(stored).problem.steps.find((step) => step.name === 'Resolution Validation');
  assert.equal(shown.status, 'In Progress');
  assert.equal(shown.detail, 'problem.validationNeedsReview');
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
  const replied = finishAction(decideAction(reply.state, { actionId: reply.action.id, decision: 'approved' }).state, {
    actionId: reply.action.id,
    ok: true,
    resultRef: '15',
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
  assert.equal(rejected.state.status, 'AwaitingInformation');
  assert.equal(approved.execute, true);
  assert.equal(again.execute, false);
  assert.equal(linked.actions.filter((item) => item.actionType === 'link_bug').length, 1);
  assert.equal(replied.actions.find((item) => item.actionType === 'customer_reply').resultRef, '15');
  assert.match(replied.audit.at(-1).summary, /Posted a public reply/);
  assert.equal(replied.hypotheses[0].status, 'Under Investigation');
  assert.equal(published.knowledge[0].status, 'Published');
  assert.equal(published.hypotheses[0].status, 'Under Investigation');
  assert.equal(published.status, 'InResolution');
});

test('evidence gaps and relationships follow observations and never become causes', () => {
  const opened = openProblem(null, { problemId: 'PRB-7', summary: 'Timeouts' });
  assert.equal(opened.gaps.find((gap) => gap.id === 'GAP-link-ticket').status, 'Open');
  assert.deepEqual(opened.relationships, []);

  let state = openProblem(null, { problemId: 'PRB-7', summary: 'Timeouts', ticketKey: 'SD-1' });
  state = linkTicket(state, 'SD-1');
  state = recordEvidence(state, {
    evidenceType: 'bug',
    sourceObjectId: 'BUG-1',
    summary: 'Pool change',
    collectedAt: '2026-12-16T10:00:00.000Z',
    permissionBasis: 'acting_user',
    sourceLocator: 'BUG-1',
  });
  state = recordEvidence(state, {
    evidenceType: 'knowledge',
    sourceObjectId: 'page:99',
    summary: 'Timeout runbook',
  });

  assert.equal(state.gaps.find((gap) => gap.id === 'GAP-link-ticket').status, 'Filled');
  assert.equal(state.gaps.find((gap) => gap.id === 'GAP-collect-evidence').status, 'Filled');
  assert.equal(state.gaps.find((gap) => gap.id === 'GAP-check-bug').status, 'Filled');
  assert.equal(state.gaps.find((gap) => gap.id === 'GAP-search-knowledge').status, 'Filled');
  assert.equal(state.evidence[0].collectedAt, '2026-12-16T10:00:00.000Z');
  assert.equal(state.evidence[0].permissionBasis, 'acting_user');
  assert.equal(state.evidence[0].sourceLocator, 'BUG-1');
  assert.deepEqual(
    state.relationships.map((item) => [item.relation, item.toId]),
    [
      ['reported_as', 'SD-1'],
      ['correlation', 'BUG-1'],
      ['references', 'page:99'],
    ],
  );
  assert.equal(JSON.stringify(state.relationships).includes('caused_by'), false);

  const proposed = proposeHypothesis(state, {
    title: 'Pool exhaustion',
    supportingEvidenceIds: ['EV-0001'],
  });
  assert.equal(proposed.gaps.find((gap) => gap.kind === 'seek_contradiction').status, 'Open');
  const compared = proposeHypothesis(state, {
    title: 'Pool exhaustion',
    supportingEvidenceIds: ['EV-0001'],
    contradictingEvidenceIds: ['EV-0002'],
  });
  assert.equal(compared.gaps.find((gap) => gap.kind === 'seek_contradiction').status, 'Filled');
});

test('only a person can confirm a hypothesis after validation passes', () => {
  let state = openProblem(null, { problemId: 'PRB-7', summary: 'Timeouts', ticketKey: 'SD-1' });
  state = recordEvidence(state, { evidenceType: 'bug', sourceObjectId: 'BUG-1', summary: 'Pool change' });
  state = proposeHypothesis(state, {
    title: 'Pool exhaustion',
    supportingEvidenceIds: ['EV-0001'],
  });
  state = proposeSolution(state, {
    hypothesisId: 'HYP-0001',
    summary: 'Restore the limit',
    validationCriteria: 'Timeout rate stays under 1% for 30 minutes',
    risk: 'Raising the limit can increase latency',
    executor: 'engineering',
    rollback: 'Restore the previous limit',
  });

  assert.throws(
    () => confirmHypothesis(state, { hypothesisId: 'HYP-0001', confirmer: 'Ada', basis: 'The rate dropped.' }),
    /passed validation/,
  );
  const failed = recordValidation(state, { planId: 'PLN-0001', result: 'Failed', method: 'test_result' });
  assert.equal(failed.gaps.some((gap) => gap.kind === 'human_confirmation'), false);
  assert.equal(failed.hypotheses[0].status, 'Proposed');

  const passed = recordValidation(state, {
    planId: 'PLN-0001',
    result: 'Passed',
    method: 'support_confirmation',
  });
  assert.equal(passed.hypotheses[0].status, 'Supported');
  assert.equal(passed.gaps.find((gap) => gap.kind === 'human_confirmation').status, 'Open');
  const confirmed = confirmHypothesis(passed, {
    hypothesisId: 'HYP-0001',
    confirmer: 'Ada',
    basis: 'Timeout rate stayed under 1% for 30 minutes.',
  });
  const again = confirmHypothesis(confirmed, {
    hypothesisId: 'HYP-0001',
    confirmer: 'Ada',
    basis: 'Timeout rate stayed under 1% for 30 minutes.',
  });

  assert.equal(confirmed.hypotheses[0].status, 'Confirmed');
  assert.equal(confirmed.hypotheses[0].confirmer, 'Ada');
  assert.equal(confirmed.hypotheses[0].confirmationBasis, 'Timeout rate stayed under 1% for 30 minutes.');
  assert.equal(confirmed.status, 'Resolved');
  assert.equal(confirmed.knowledge[0].status, 'Pending compilation');
  assert.equal(confirmed.knowledge[0].sourceHypothesisId, 'HYP-0001');
  assert.match(confirmed.knowledge[0].body, /EV-0001 BUG-1/);
  assert.match(confirmed.knowledge[0].body, /Ada/);
  assert.match(confirmed.knowledge[0].body, /Steps: Restore the limit/);
  assert.match(confirmed.knowledge[0].body, /Version: not recorded/);
  assert.match(confirmed.knowledge[0].body, /Scope: not recorded/);
  assert.equal(again.knowledge.length, 1);
  assert.equal(confirmed.gaps.find((gap) => gap.kind === 'human_confirmation').status, 'Filled');
  assert.equal(again.audit.length, confirmed.audit.length);
  assert.equal(recordDiagnostic(confirmed).hypotheses[0].status, 'Confirmed');
  assert.equal(submitReview(confirmed).hypotheses[0].status, 'Confirmed');
  assert.equal(JSON.stringify(confirmed.relationships).includes('caused_by'), false);
});

test('gap retrieval stays pending until a person records it and does not confirm a hypothesis', () => {
  let state = openProblem(null, { problemId: 'PRB-7', summary: 'API timeout' });
  state = recordEvidence(state, { evidenceType: 'incident', sourceObjectId: 'INC-1', summary: 'Timeout incident' });
  state = proposeHypothesis(state, { title: 'Pool exhaustion', supportingEvidenceIds: ['EV-0001'] });
  const staged = stageGapHits(state, {
    gapId: 'GAP-search-knowledge',
    hits: [
      { evidenceType: 'knowledge', sourceObjectId: 'page:99', summary: 'Timeout runbook' },
      { evidenceType: 'pull_request', sourceObjectId: 'PR-1', summary: 'Pool change' },
    ],
  });

  assert.equal(staged.hypotheses[0].status, 'Proposed');
  assert.equal(staged.evidence.some((item) => item.sourceObjectId === 'page:99'), false);
  assert.equal(staged.gapHits.length, 1);
  assert.equal(staged.gapHits[0].decision, 'pending');
  assert.equal(staged.gapHits[0].evidenceType, 'knowledge');

  const declined = decideGapHit(staged, { hitId: staged.gapHits[0].id, accept: false });
  assert.equal(declined.evidence.some((item) => item.sourceObjectId === 'page:99'), false);
  assert.equal(declined.gapHits[0].decision, 'declined');
  assert.equal(declined.hypotheses[0].status, 'Proposed');

  const accepted = decideGapHit(staged, { hitId: staged.gapHits[0].id, accept: true });
  assert.equal(accepted.evidence.some((item) => item.sourceObjectId === 'page:99'), true);
  assert.equal(accepted.gapHits[0].decision, 'accepted');
  assert.equal(accepted.hypotheses[0].status, 'Proposed');
  assert.equal(accepted.gaps.find((gap) => gap.id === 'GAP-search-knowledge').status, 'Filled');
});

test('an agent run resumes the same approval and does not confirm a hypothesis', () => {
  let state = openProblem(null, { problemId: 'PRB-7', summary: 'API timeout' });
  state = recordEvidence(state, { evidenceType: 'incident', sourceObjectId: 'INC-1', summary: 'Timeout incident' });
  state = proposeHypothesis(state, { title: 'Pool exhaustion', supportingEvidenceIds: ['EV-0001'] });
  const hits = [
    { evidenceType: 'knowledge', sourceObjectId: 'page:99', summary: 'Timeout runbook' },
    { evidenceType: 'knowledge', sourceObjectId: 'page:100', summary: 'Other runbook' },
  ];
  const started = startAgentRun(state, { hitsByGap: { 'GAP-search-knowledge': hits } });
  const run = started.agentRuns[0];
  const first = started.gapHits.find((hit) => hit.sourceObjectId === 'page:99');
  const second = started.gapHits.find((hit) => hit.sourceObjectId === 'page:100');

  assert.equal(run.status, 'awaiting_approval');
  assert.equal(started.evidence.some((item) => item.sourceObjectId === 'page:99'), false);
  assert.equal(started.hypotheses[0].status, 'Proposed');

  const resumed = startAgentRun(started, {
    hitsByGap: { 'GAP-search-knowledge': [{ evidenceType: 'knowledge', sourceObjectId: 'page:101', summary: 'Extra' }] },
  });
  assert.equal(resumed.agentRuns.length, 1);
  assert.equal(resumed.gapHits.some((hit) => hit.sourceObjectId === 'page:101'), false);

  const approved = decideAgentHit(started, { runId: run.id, hitId: first.id, accept: true });
  assert.equal(approved.agentRuns[0].status, 'awaiting_approval');
  assert.equal(approved.evidence.some((item) => item.sourceObjectId === 'page:99'), true);
  assert.equal(approved.evidence.some((item) => item.sourceObjectId === 'page:100'), false);
  assert.equal(approved.hypotheses[0].status, 'Proposed');

  const finished = decideAgentHit(approved, { runId: run.id, hitId: second.id, accept: false });
  assert.equal(finished.agentRuns[0].status, 'completed');
  assert.equal(finished.gapHits.find((hit) => hit.id === second.id).decision, 'declined');
  assert.equal(finished.hypotheses[0].status, 'Proposed');
});

test('missing version and environment stay a supplement until a person supplies them', () => {
  const opened = openProblem(null, {
    problemId: 'PRB-7',
    summary: 'API timeout',
    description: 'HTTP 504 while submitting orders',
    ticketKey: 'SD-9',
    context: [
      { label: 'field.organization', value: 'Acme' },
      { label: 'caused_by', value: 'pool' },
    ],
  });

  assert.equal(opened.understanding.find((item) => item.label === 'ticket.error').value, '504');
  assert.equal(opened.understanding.find((item) => item.label === 'ticket.error').basis, 'ticket.observedText');
  assert.equal(opened.context.length, 1);
  assert.equal(opened.context[0].basis, 'problem.readFromField');
  assert.equal(opened.gaps.find((gap) => gap.id === 'GAP-version').status, 'Open');
  assert.equal(opened.gaps.find((gap) => gap.id === 'GAP-version').kind, 'request_information');
  assert.throws(() => stageGapHits(opened, { gapId: 'GAP-version', hits: [] }), /open gap was not found/);
  assert.equal(JSON.stringify(opened).includes('caused_by'), false);

  const supplied = supplyField(supplyField(opened, { label: 'ticket.version', value: '3.2.1' }), {
    label: 'ticket.environment',
    value: 'production',
  });
  assert.equal(supplied.understanding.find((item) => item.label === 'ticket.version').basis, 'problem.suppliedByPerson');
  assert.equal(supplied.gaps.find((gap) => gap.id === 'GAP-version').status, 'Filled');
  assert.equal(supplied.gaps.find((gap) => gap.id === 'GAP-environment').status, 'Filled');
  assert.equal(supplyField(supplied, { label: 'ticket.version', value: '9.9.9' }).understanding.filter((item) => item.label === 'ticket.version').length, 1);
  assert.throws(() => supplyField(opened, { label: 'ticket.symptom', value: 'other' }), /version or environment/);
});

test('a problem closes only after published knowledge and a failed index keeps the draft in review', () => {
  let state = openProblem(null, { problemId: 'PRB-7', summary: 'Timeouts' });
  state.knowledge = [{ id: 'KNW-0001', title: 'Pool exhaustion', status: 'Pending review', body: 'Confirmed by Ada.' }];
  assert.throws(() => closeProblem(state), /published knowledge is required/);
  state.knowledge[0].status = 'Published';
  const closed = closeProblem(state);
  assert.equal(closed.status, 'Closed');
  assert.equal(closeProblem(closed).status, 'Closed');

  state.actions = [
    {
      id: 'ACT-0001',
      actionType: 'publish_knowledge',
      target: 'KNW-0001',
      status: 'Executed',
      resultRef: 'KNW-0001',
    },
  ];
  const reverted = revertPublication(state, 'KNW-0001');
  assert.equal(reverted.knowledge[0].status, 'Pending review');
  assert.equal(reverted.actions[0].status, 'Failed');
  assert.equal(reverted.status, 'AwaitingInformation');
});
