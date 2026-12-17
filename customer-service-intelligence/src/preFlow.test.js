import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createMemoryProblemStore } from './investigationState.js';
import { createReadHandlers } from './readModel.js';
import * as sampleData from './sampleData.js';

const installed = { id: 'install-1' };

test('one investigation walks from the ticket text to a knowledge draft', async () => {
  let notes = 0;
  const problemStore = createMemoryProblemStore();
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the investigation record');
    },
    sampleData,
    problemStore,
    jira: {
      async search(jql) {
        if (String(jql).includes('issuetype = Bug')) {
          return [{ key: 'BUG-3', summary: 'Pool timeout' }];
        }
        return [];
      },
    },
    actionWriter: {
      async addNote() {
        notes += 1;
        return { id: 'note-1' };
      },
    },
  });
  const context = { installation: installed };
  const problemId = 'PRB-SD-9';

  const opened = await handlers.openProblem({
    context,
    payload: {
      problemId,
      ticketKey: 'SD-9',
      summary: 'API timeout after upgrade',
      description: 'HTTP 504 while submitting orders',
      context: [
        { label: 'field.organization', value: 'Acme' },
        { label: 'caused_by', value: 'pool' },
      ],
    },
  });
  assert.equal(opened.problem.understanding.find((item) => item.label === 'ticket.error').basis, 'ticket.observedText');
  assert.equal(opened.problem.context[0].value, 'Acme');
  assert.equal(opened.problem.context.length, 1);
  assert.equal(opened.problem.gaps.find((gap) => gap.id === 'GAP-version').status, 'Open');
  assert.equal(opened.problem.hypotheses.length, 0);
  assert.equal(JSON.stringify(opened.problem.relationships).includes('caused_by'), false);
  await assert.rejects(
    () => handlers.searchProblemGap({ context, payload: { problemId, gapId: 'GAP-version' } }),
    /open gap was not found/,
  );

  await handlers.supplyProblemField({ context, payload: { problemId, label: 'ticket.version', value: '3.2.1' } });
  const supplied = await handlers.supplyProblemField({
    context,
    payload: { problemId, label: 'ticket.environment', value: 'production' },
  });
  assert.equal(
    supplied.problem.understanding.find((item) => item.label === 'ticket.version').basis,
    'problem.suppliedByPerson',
  );
  assert.equal(supplied.problem.gaps.find((gap) => gap.id === 'GAP-environment').status, 'Filled');

  const staged = await handlers.searchProblemGap({ context, payload: { problemId, gapId: 'GAP-check-bug' } });
  const hit = staged.problem.gapHits.find((item) => item.sourceObjectId === 'BUG-3');
  assert.equal(hit.decision, 'pending');
  assert.equal(staged.problem.evidence.some((item) => item.sourceObjectId === 'BUG-3'), false);

  const recorded = await handlers.decideProblemGap({
    context,
    payload: { problemId, hitId: hit.id, accept: true },
  });
  assert.equal(recorded.problem.evidence[0].sourceObjectId, 'BUG-3');
  assert.equal(recorded.problem.relationships.some((item) => item.relation === 'correlation' && item.toId === 'BUG-3'), true);
  assert.equal(recorded.problem.hypotheses.length, 0);

  await handlers.proposeProblemHypothesis({
    context,
    payload: { problemId, title: 'Pool exhaustion', supportingEvidenceIds: ['EV-0001'] },
  });
  await handlers.proposeProblemSolution({
    context,
    payload: {
      problemId,
      hypothesisId: 'HYP-0001',
      summary: 'Restore the limit',
      validationCriteria: 'Timeout rate stays under 1% for 30 minutes',
    },
  });
  const waiting = await handlers.requestProblemAction({
    context,
    payload: { problemId, actionType: 'jsm_note', target: 'SD-9', summary: 'Check the pool after 3.2.1' },
  });
  assert.equal(waiting.problem.status, 'AwaitingApproval');
  await handlers.decideProblemAction({
    context,
    payload: { problemId, actionId: 'ACT-0001', decision: 'approved' },
  });
  await handlers.decideProblemAction({
    context,
    payload: { problemId, actionId: 'ACT-0001', decision: 'approved' },
  });
  assert.equal(notes, 1);

  const failed = await handlers.recordProblemValidation({
    context,
    payload: { problemId, planId: 'PLN-0001', result: 'Failed' },
  });
  assert.equal(failed.problem.hypotheses[0].status, 'Proposed');
  assert.equal(failed.problem.status, 'Investigation');
  const passed = await handlers.recordProblemValidation({
    context,
    payload: { problemId, planId: 'PLN-0001', result: 'Passed' },
  });
  const reviewed = await handlers.recordProblemReview({ context, payload: { problemId } });
  assert.equal(passed.problem.hypotheses[0].status, 'Proposed');
  assert.equal(reviewed.problem.hypotheses[0].status, 'Proposed');

  const confirmed = await handlers.confirmProblemHypothesis({
    context,
    payload: {
      problemId,
      hypothesisId: 'HYP-0001',
      confirmer: 'Ada',
      basis: 'Timeout rate stayed under 1% for 30 minutes.',
    },
  });
  const loaded = await handlers.getProblemResolution({ context, payload: { problemId } });

  assert.equal(confirmed.problem.hypotheses[0].status, 'Confirmed');
  assert.equal(confirmed.problem.status, 'Investigation');
  assert.equal(confirmed.problem.knowledge[0].status, 'Pending compilation');
  assert.match(confirmed.problem.knowledge[0].body, /EV-0001 BUG-3/);
  assert.match(confirmed.problem.knowledge[0].body, /Ada/);
  assert.equal(loaded.problem.knowledge[0].body, confirmed.problem.knowledge[0].body);
  assert.equal(loaded.problem.understanding.find((item) => item.label === 'ticket.version').value, '3.2.1');
  assert.equal(loaded.problem.status, 'Investigation');
});
