import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createMemoryProblemStore } from './investigationState.js';
import { createMemoryObjectStore } from './objectStore.js';
import { createReadHandlers } from './readModel.js';

const installed = { id: 'install-1' };

test('one investigation walks from the ticket text to a knowledge draft', async () => {
  let notes = 0;
  const problemStore = createMemoryProblemStore();
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the investigation record');
    },
    problemStore,
    jira: {
      async search(jql) {
        if (String(jql).includes('issuetype in (Bug, 缺陷)')) {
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
      risk: 'Raising the limit can increase latency',
      executor: 'engineering',
      rollback: 'Restore the previous limit',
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
    payload: { problemId, planId: 'PLN-0001', result: 'Failed', method: 'test_result' },
  });
  assert.equal(failed.problem.hypotheses[0].status, 'Proposed');
  assert.equal(failed.problem.status, 'InResolution');
  const passed = await handlers.recordProblemValidation({
    context,
    payload: { problemId, planId: 'PLN-0001', result: 'Passed', method: 'support_confirmation' },
  });
  const reviewed = await handlers.recordProblemReview({ context, payload: { problemId } });
  assert.equal(passed.problem.hypotheses[0].status, 'Supported');
  assert.equal(reviewed.problem.hypotheses[0].status, 'Supported');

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
  assert.equal(confirmed.problem.status, 'Resolved');
  assert.equal(confirmed.problem.knowledge[0].status, 'Pending compilation');
  assert.match(confirmed.problem.knowledge[0].body, /EV-0001 BUG-3/);
  assert.match(confirmed.problem.knowledge[0].body, /Ada/);
  assert.equal(loaded.problem.knowledge[0].body, confirmed.problem.knowledge[0].body);
  assert.equal(loaded.problem.understanding.find((item) => item.label === 'ticket.version').value, '3.2.1');
  assert.equal(loaded.problem.status, 'Resolved');
});

test('one investigation retrieves wiki knowledge, publishes it, and then closes', async () => {
  const problemStore = createMemoryProblemStore();
  const objectStore = createMemoryObjectStore();
  let failIndex = false;
  const put = objectStore.put.bind(objectStore);
  objectStore.put = async (key, body) => {
    if (failIndex && key === 'csi-wiki-corpus') {
      throw new Error('index down');
    }
    return put(key, body);
  };
  const handlers = createReadHandlers({
    problemStore,
    objectStore,
    jira: { async search() { return []; } },
    actionWriter: { async addNote() { return { id: 'note-1' }; } },
  });
  const context = { installation: installed };
  await problemStore.save({
    id: 'PRB-OLD',
    summary: 'API timeout after upgrade',
    status: 'Closed',
    tickets: [],
    knowledge: [
      {
        id: 'KNW-0009',
        title: 'API timeout after upgrade',
        status: 'Published',
        body: 'Confirmed by Kim. Basis: the pool recovered. Evidence: EV-0009 BUG-1.',
      },
    ],
    hypotheses: [],
    evidence: [],
    relationships: [],
  });
  await handlers.compileKnowledge({ context });

  const problemId = 'PRB-SD-9';
  await handlers.openProblem({
    context,
    payload: {
      problemId,
      ticketKey: 'SD-9',
      summary: 'API timeout after upgrade',
      description: 'HTTP 504 while submitting orders',
      context: [{ label: 'field.organization', value: 'Acme' }],
    },
  });
  await handlers.supplyProblemField({ context, payload: { problemId, label: 'ticket.version', value: '3.2.1' } });
  await handlers.supplyProblemField({ context, payload: { problemId, label: 'ticket.environment', value: 'production' } });

  const staged = await handlers.searchProblemGap({ context, payload: { problemId, gapId: 'GAP-search-knowledge' } });
  const hit = staged.problem.gapHits.find((item) => item.sourceObjectId === 'PRB-OLD:KNW-0009');
  assert.equal(hit.decision, 'pending');
  const recorded = await handlers.decideProblemGap({
    context,
    payload: { problemId, hitId: hit.id, accept: true },
  });
  assert.equal(recorded.problem.evidence[0].evidenceType, 'knowledge');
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
      risk: 'Raising the limit can increase latency',
      executor: 'engineering',
      rollback: 'Restore the previous limit',
    },
  });
  await handlers.requestProblemAction({
    context,
    payload: { problemId, actionType: 'jsm_note', target: 'SD-9', summary: 'Check the pool after 3.2.1' },
  });
  await handlers.decideProblemAction({
    context,
    payload: { problemId, actionId: 'ACT-0001', decision: 'approved' },
  });
  await handlers.recordProblemValidation({
    context,
    payload: { problemId, planId: 'PLN-0001', result: 'Passed', method: 'support_confirmation' },
  });
  const reviewed = await handlers.recordProblemReview({ context, payload: { problemId } });
  assert.equal(reviewed.problem.hypotheses[0].status, 'Supported');
  const confirmed = await handlers.confirmProblemHypothesis({
    context,
    payload: {
      problemId,
      hypothesisId: 'HYP-0001',
      confirmer: 'Ada',
      basis: 'Timeout rate stayed under 1% for 30 minutes.',
    },
  });
  assert.equal(confirmed.problem.knowledge[0].status, 'Pending compilation');
  await handlers.compileKnowledge({ context });
  const beforePublish = JSON.parse(await objectStore.get('csi-wiki-corpus'));
  assert.equal(beforePublish.pages.some((page) => page.pageId === 'sources/PRB-SD-9-KNW-0001'), false);
  await assert.rejects(() => handlers.closeProblem({ context, payload: { problemId } }), /published knowledge is required/);

  await handlers.submitProblemKnowledge({ context, payload: { problemId, knowledgeId: 'KNW-0001' } });
  await handlers.requestProblemAction({
    context,
    payload: { problemId, actionType: 'publish_knowledge', target: 'KNW-0001', summary: 'Pool exhaustion' },
  });
  failIndex = true;
  const failed = await handlers.decideProblemAction({
    context,
    payload: { problemId, actionId: 'ACT-0002', decision: 'approved' },
  });
  assert.equal(failed.problem.knowledge[0].status, 'Pending review');
  assert.equal(failed.problem.status, 'Resolved');
  failIndex = false;
  await handlers.requestProblemAction({
    context,
    payload: { problemId, actionType: 'publish_knowledge', target: 'KNW-0001', summary: 'Pool exhaustion' },
  });
  const published = await handlers.decideProblemAction({
    context,
    payload: { problemId, actionId: 'ACT-0002', decision: 'approved' },
  });
  assert.equal(published.problem.knowledge[0].status, 'Published');
  assert.equal(published.problem.status, 'Resolved');
  const corpus = JSON.parse(await objectStore.get('csi-wiki-corpus'));
  const page = corpus.pages.find((item) => item.pageId === 'sources/PRB-SD-9-KNW-0001');
  assert.match(page.body, /Ada/);
  assert.match(page.body, /EV-0001/);
  assert.equal(page.sourceRefs[0], 'PRB-SD-9:KNW-0001');

  const closed = await handlers.closeProblem({ context, payload: { problemId } });
  assert.equal(closed.problem.status, 'Closed');
  assert.equal(closed.problem.hypotheses[0].status, 'Confirmed');

  const nextId = 'PRB-NEXT';
  await handlers.openProblem({
    context,
    payload: { problemId: nextId, ticketKey: 'SD-10', summary: 'Pool exhaustion' },
  });
  const again = await handlers.searchProblemGap({ context, payload: { problemId: nextId, gapId: 'GAP-search-knowledge' } });
  assert.equal(again.problem.gapHits.some((item) => item.sourceObjectId === 'PRB-SD-9:KNW-0001'), true);
});

test('section five walks from the ticket text to a closed problem', async () => {
  let notes = 0;
  let replies = 0;
  let drafts = 0;
  const problemStore = createMemoryProblemStore();
  const objectStore = createMemoryObjectStore();
  await objectStore.put(
    'csi/governance.json',
    JSON.stringify({ retentionDays: 0, maxSearches: 32, projectKeys: ['SD'] }),
  );
  const handlers = createReadHandlers({
    problemStore,
    objectStore,
    jira: {
      async search(jql) {
        const text = String(jql);
        if (text.includes('issuetype in (Bug, 缺陷)')) {
          return [{ key: 'BUG-3', summary: 'Pool timeout' }];
        }
        if (text.includes('issuetype in (Incident, "[System] Incident")')) {
          return [{ key: 'INC-9', summary: 'Gateway timeout' }];
        }
        if (text.includes('key !=')) {
          return [{ key: 'SD-10', summary: 'Order timeout' }];
        }
        return [];
      },
    },
    bitbucket: {
      async changes() {
        return { pullRequests: [], commits: [], deployments: [] };
      },
    },
    actionWriter: {
      async addNote() {
        notes += 1;
        return { id: 'note-1' };
      },
      async replyCustomer() {
        replies += 1;
        return { id: 'reply-1' };
      },
      async createDraft() {
        drafts += 1;
        return { id: 'draft-1' };
      },
    },
  });
  const context = { installation: installed };
  const problemId = 'PRB-SD-5';

  const opened = await handlers.openProblem({
    context,
    payload: {
      problemId,
      ticketKey: 'SD-5',
      summary: 'API timeout after upgrade',
      description: 'HTTP 504 while submitting orders',
      context: [{ label: 'field.organization', value: 'Acme' }],
    },
  });
  assert.equal(opened.problem.gaps.find((gap) => gap.id === 'GAP-check-incident').status, 'Open');
  assert.equal(opened.problem.understanding.find((item) => item.label === 'ticket.error').value, '504');

  await handlers.supplyProblemField({ context, payload: { problemId, label: 'ticket.version', value: '3.2.1' } });
  await handlers.supplyProblemField({ context, payload: { problemId, label: 'ticket.environment', value: 'production' } });

  const searched = await handlers.searchOpenGaps({ context, payload: { problemId } });
  const bug = searched.problem.gapHits.find((item) => item.sourceObjectId === 'BUG-3');
  const incident = searched.problem.gapHits.find((item) => item.sourceObjectId === 'INC-9');
  const ticket = searched.problem.gapHits.find((item) => item.sourceObjectId === 'SD-10');
  assert.equal(bug.decision, 'pending');
  assert.equal(incident.decision, 'pending');
  assert.equal(ticket.decision, 'pending');
  assert.equal(searched.problem.evidence.some((item) => item.evidenceType === 'pull_request'), false);
  assert.equal(searched.problem.evidence.some((item) => item.evidenceType === 'deployment'), false);

  await handlers.decideProblemGap({ context, payload: { problemId, hitId: bug.id, accept: true } });
  await handlers.decideProblemGap({ context, payload: { problemId, hitId: incident.id, accept: true } });
  const linked = await handlers.decideProblemGap({
    context,
    payload: { problemId, hitId: ticket.id, accept: true },
  });
  assert.deepEqual(linked.problem.tickets, ['SD-5', 'SD-10']);
  assert.equal(
    linked.problem.relationships.some((item) => item.relation === 'correlation' && item.toId === 'BUG-3'),
    true,
  );
  assert.equal(JSON.stringify(linked.problem.relationships).includes('caused_by'), false);

  const refused = await handlers.requestProblemAction({
    context,
    payload: { problemId, actionType: 'create_bug', target: 'SUP', summary: 'API timeout after upgrade' },
  });
  assert.equal(refused.reason, 'duplicate_bug');
  assert.equal(refused.duplicates[0].key, 'BUG-3');

  await handlers.proposeProblemHypothesis({
    context,
    payload: { problemId, title: 'Pool exhaustion', supportingEvidenceIds: ['EV-0001'] },
  });
  await assert.rejects(
    () =>
      handlers.proposeProblemSolution({
        context,
        payload: {
          problemId,
          hypothesisId: 'HYP-0001',
          summary: 'Restore the limit',
          validationCriteria: 'Timeout rate stays under 1% for 30 minutes',
        },
      }),
    /solution risk is required/,
  );
  await handlers.proposeProblemSolution({
    context,
    payload: {
      problemId,
      hypothesisId: 'HYP-0001',
      summary: 'Restore the limit',
      validationCriteria: 'Timeout rate stays under 1% for 30 minutes',
      risk: 'Raising the limit can increase latency',
      executor: 'engineering',
      rollback: 'Restore the previous limit',
    },
  });

  await handlers.requestProblemAction({
    context,
    payload: { problemId, actionType: 'jsm_note', target: 'SD-5', summary: 'Check the pool after 3.2.1' },
  });
  await handlers.decideProblemAction({
    context,
    payload: { problemId, actionId: 'ACT-0001', decision: 'approved' },
  });
  await handlers.decideProblemAction({
    context,
    payload: { problemId, actionId: 'ACT-0001', decision: 'approved' },
  });
  assert.equal(notes, 1);

  const drafted = await handlers.requestProblemAction({
    context,
    payload: { problemId, actionType: 'confluence_draft', target: 'SUP', summary: 'API timeout runbook' },
  });
  assert.equal(drafts, 1);
  assert.equal(drafted.problem.knowledge[0].status, 'Pending compilation');

  const replyRequested = await handlers.requestProblemAction({
    context,
    payload: {
      problemId,
      actionType: 'customer_reply',
      target: 'SD-5',
      summary: 'We are checking the timeout after 3.2.1',
    },
  });
  const reply = replyRequested.problem.actions.find((item) => item.actionType === 'customer_reply');
  await handlers.decideProblemAction({
    context,
    payload: { problemId, actionId: reply.id, decision: 'approved' },
  });
  assert.equal(replies, 1);

  const inconclusive = await handlers.recordProblemValidation({
    context,
    payload: { problemId, planId: 'PLN-0001', result: 'Inconclusive', method: 'customer_confirmation' },
  });
  assert.equal(inconclusive.problem.hypotheses[0].status, 'Proposed');
  await assert.rejects(
    () =>
      handlers.confirmProblemHypothesis({
        context,
        payload: { problemId, hypothesisId: 'HYP-0001', confirmer: 'Ada', basis: 'Still unclear.' },
      }),
    /passed validation/,
  );
  await handlers.recordProblemValidation({
    context,
    payload: { problemId, planId: 'PLN-0001', result: 'Passed', method: 'support_confirmation' },
  });
  const reviewed = await handlers.recordProblemReview({ context, payload: { problemId } });
  assert.equal(reviewed.problem.hypotheses[0].status, 'Supported');

  const confirmed = await handlers.confirmProblemHypothesis({
    context,
    payload: {
      problemId,
      hypothesisId: 'HYP-0001',
      confirmer: 'Ada',
      basis: 'Timeout rate stayed under 1% for 30 minutes.',
    },
  });
  const draft = confirmed.problem.knowledge.find((item) => item.sourceHypothesisId === 'HYP-0001');
  assert.match(draft.body, /EV-0001 BUG-3/);
  assert.match(draft.body, /Steps: Restore the limit/);
  assert.match(draft.body, /Version: 3.2.1/);
  assert.match(draft.body, /Scope: Acme/);
  assert.equal(confirmed.problem.status, 'Resolved');

  await handlers.submitProblemKnowledge({ context, payload: { problemId, knowledgeId: draft.id } });
  const requested = await handlers.requestProblemAction({
    context,
    payload: { problemId, actionType: 'publish_knowledge', target: draft.id, summary: 'Pool exhaustion' },
  });
  const publication = requested.problem.actions.find((item) => item.actionType === 'publish_knowledge');
  const published = await handlers.decideProblemAction({
    context,
    payload: { problemId, actionId: publication.id, decision: 'approved' },
  });
  assert.equal(published.problem.knowledge.find((item) => item.id === draft.id).status, 'Published');
  const closed = await handlers.closeProblem({ context, payload: { problemId } });
  assert.equal(closed.problem.status, 'Closed');
  assert.equal(closed.problem.hypotheses[0].status, 'Confirmed');
});

test('open gap search keeps going when bitbucket fails and still records later hits', async () => {
  const problemStore = createMemoryProblemStore();
  const handlers = createReadHandlers({
    problemStore,
    jira: {
      async search(jql) {
        if (String(jql).includes('issuetype in (Bug, 缺陷)')) {
          return [{ key: 'BUG-3', summary: 'Pool timeout' }];
        }
        return [];
      },
    },
    bitbucket: {
      async changes() {
        const error = new Error('bitbucket returned 500');
        error.status = 500;
        throw error;
      },
    },
  });
  const context = { installation: installed };
  const problemId = 'PRB-SD-9';
  await handlers.openProblem({
    context,
    payload: { problemId, ticketKey: 'SD-9', summary: 'API timeout' },
  });

  const searched = await handlers.searchOpenGaps({ context, payload: { problemId } });
  assert.equal(searched.found, true);
  assert.equal(searched.problem.gapHits.some((item) => item.sourceObjectId === 'BUG-3'), true);
  assert.equal(searched.problem.gapHits.some((item) => item.evidenceType === 'pull_request'), false);

  const change = await handlers.searchProblemGap({
    context,
    payload: { problemId, gapId: 'GAP-check-change' },
  });
  assert.equal(change.found, true);
  assert.equal(change.problem.gapHits.some((item) => item.gapId === 'GAP-check-change' && item.decision === 'pending'), false);
});
