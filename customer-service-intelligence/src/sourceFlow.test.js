import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createMemoryProblemStore } from './investigationState.js';
import { createReadHandlers } from './readModel.js';
import * as sampleData from './sampleData.js';

const installed = { id: 'install-1' };

test('accepted code and deployment hits stay evidence, and one approved reply is public', async () => {
  const replies = [];
  const problemStore = createMemoryProblemStore();
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the investigation record');
    },
    sampleData,
    problemStore,
    bitbucket: {
      async changes() {
        return {
          pullRequests: [{ evidenceType: 'pull_request', sourceObjectId: 'acme/api#42', summary: 'SD-9 fix · MERGED' }],
          commits: [{ evidenceType: 'commit', sourceObjectId: 'acme/api@abcdef123456', summary: 'SD-9 fix pool' }],
          deployments: [
            {
              evidenceType: 'deployment',
              sourceObjectId: 'acme/api:production:{dep-1}',
              summary: 'production · COMPLETED · 3.2.1',
            },
          ],
        };
      },
    },
    actionWriter: {
      async replyCustomer(payload) {
        replies.push(payload);
        return { id: '15' };
      },
    },
  });
  const context = { installation: installed };
  const problemId = 'PRB-SD-9';
  await handlers.openProblem({
    context,
    payload: { problemId, summary: 'API timeout', ticketKey: 'SD-9' },
  });

  const changes = await handlers.searchProblemGap({ context, payload: { problemId, gapId: 'GAP-check-change' } });
  assert.equal(changes.problem.evidence.length, 0);
  assert.equal(changes.problem.gapHits.filter((hit) => hit.gapId === 'GAP-check-change').length, 2);
  const pull = changes.problem.gapHits.find((hit) => hit.evidenceType === 'pull_request');
  const accepted = await handlers.decideProblemGap({
    context,
    payload: { problemId, hitId: pull.id, accept: true },
  });
  assert.equal(accepted.problem.evidence[0].evidenceType, 'pull_request');
  assert.equal(
    accepted.problem.relationships.some((item) => item.relation === 'correlation' && item.toId === 'acme/api#42'),
    true,
  );
  assert.equal(accepted.problem.hypotheses.length, 0);
  assert.equal(JSON.stringify(accepted.problem).includes('caused_by'), false);

  const deployed = await handlers.searchProblemGap({ context, payload: { problemId, gapId: 'GAP-check-deployment' } });
  const deployment = deployed.problem.gapHits.find((hit) => hit.evidenceType === 'deployment' && hit.decision === 'pending');
  const recorded = await handlers.decideProblemGap({
    context,
    payload: { problemId, hitId: deployment.id, accept: true },
  });
  assert.equal(recorded.problem.evidence.some((item) => item.evidenceType === 'deployment'), true);
  assert.equal(recorded.problem.hypotheses.length, 0);

  const waiting = await handlers.requestProblemAction({
    context,
    payload: { problemId, actionType: 'customer_reply', target: 'SD-9', summary: 'We are investigating the timeout.' },
  });
  assert.equal(waiting.problem.status, 'AwaitingApproval');
  assert.equal(replies.length, 0);
  const posted = await handlers.decideProblemAction({
    context,
    payload: { problemId, actionId: waiting.problem.actions[0].id, decision: 'approved' },
  });
  await handlers.decideProblemAction({
    context,
    payload: { problemId, actionId: waiting.problem.actions[0].id, decision: 'approved' },
  });

  assert.equal(replies.length, 1);
  assert.equal(replies[0].issueKey, 'SD-9');
  assert.equal(replies[0].body, 'We are investigating the timeout.');
  assert.equal(posted.problem.actions[0].resultRef, '15');
  assert.equal(posted.problem.status, 'Investigation');
  assert.equal(posted.problem.hypotheses.length, 0);
  assert.match(posted.problem.audit.at(-1).summary, /public reply/);
});
