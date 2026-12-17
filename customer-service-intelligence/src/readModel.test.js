import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { invokeService } from '@forge/api';
import * as sampleData from './sampleData.js';
import { handler } from './index.js';
import { createMemoryProblemStore, openProblem, proposeHypothesis, recordEvidence } from './investigationState.js';
import { createMemoryObjectStore } from './objectStore.js';
import { SERVICE_KEY, compileScheduledKnowledge, createReadHandlers } from './readModel.js';

const root = path.dirname(fileURLToPath(import.meta.url));

function unavailable(name = 'INVALID_CONTAINER_SERVICE_ERR') {
  const error = new Error('Invalid service key provided: "csi"');
  error.name = name;
  return error;
}

function handlersWith(invokeService) {
  return createReadHandlers({
    invokeService,
    sampleData,
    now: () => '2026-12-16T10:00:00.000Z',
  });
}

function labeledSampleWorkspace() {
  return {
    ...sampleData.getServiceWorkspace(),
    source: { kind: 'sample', reason: 'jsm_not_connected' },
    audit: [
      {
        action: 'read_workspace',
        outcome: 'denied',
        reason: 'jsm_not_connected',
        at: '2026-12-16T10:00:00.000Z',
      },
    ],
  };
}

test('container read is forwarded with the service key and returned unchanged', async () => {
  const serviceWorkspace = {
    metrics: [{ key: 'open', label: 'Open tickets', value: 1, tone: 'default' }],
    tickets: [],
    insight: { title: 'From container', summary: 'Live queue', suggestion: 'Review' },
  };
  let call;
  const handlers = handlersWith(async (serviceKey, options) => {
    call = { serviceKey, options };
    return { ok: true, status: 200, json: async () => serviceWorkspace };
  });

  const workspace = await handlers.getServiceWorkspace();

  assert.equal(call.serviceKey, SERVICE_KEY);
  assert.equal(SERVICE_KEY, 'csi');
  assert.deepEqual(call.options, { method: 'GET', path: '/v1/workspace' });
  assert.deepEqual(workspace.metrics, serviceWorkspace.metrics);
  assert.deepEqual(workspace.tickets, serviceWorkspace.tickets);
  assert.deepEqual(workspace.insight, serviceWorkspace.insight);
  assert.deepEqual(workspace.source, { kind: 'sample', reason: 'jsm_not_connected' });
});

test('each resolver keeps its container path', async () => {
  const calls = [];
  const handlers = handlersWith(async (serviceKey, options) => {
    calls.push({ serviceKey, path: options.path, method: options.method });
    return { ok: true, status: 200, json: async () => ({ found: true, from: options.path }) };
  });

  await handlers.getServiceWorkspace();
  await handlers.getTicketIntelligence({ payload: { ticketKey: 'JSM-1030' } });
  await handlers.getProblemResolution({ payload: { problemId: 'PRB-00112' } });
  await handlers.getCustomer360({ payload: { customerId: 'acme' } });
  const knowledge = await handlers.getKnowledgeIntelligence();

  assert.deepEqual(calls, [
    { serviceKey: 'csi', path: '/v1/workspace', method: 'GET' },
    { serviceKey: 'csi', path: '/v1/tickets/JSM-1030', method: 'GET' },
    { serviceKey: 'csi', path: '/v1/problems/PRB-00112', method: 'GET' },
    { serviceKey: 'csi', path: '/v1/customers/acme', method: 'GET' },
  ]);
  assert.equal(knowledge.compiled, false);
  assert.equal(JSON.stringify(knowledge).includes('2486'), false);
});

test('missing container returns the same sample read model', async () => {
  const handlers = handlersWith(async () => {
    throw unavailable();
  });

  assert.deepEqual(await handlers.getServiceWorkspace(), labeledSampleWorkspace());
  const sampleTicket = sampleData.getTicketIntelligence('JSM-1024');
  assert.equal(sampleTicket.ticket.evidence.some((item) => item.title === 'Code change'), true);
  assert.deepEqual(await handlers.getTicketIntelligence({ payload: { ticketKey: 'JSM-1024' } }), {
    ...sampleTicket,
    ticket: {
      ...sampleTicket.ticket,
      evidence: sampleTicket.ticket.evidence.filter((item) => item.title !== 'Code change'),
    },
    source: { kind: 'sample', reason: 'jsm_not_connected' },
    audit: [
      {
        action: 'read_ticket',
        outcome: 'denied',
        reason: 'jsm_not_connected',
        at: '2026-12-16T10:00:00.000Z',
      },
    ],
  });
  assert.equal(
    (await handlers.getTicketIntelligence({ payload: { ticketKey: 'JSM-1024' } })).ticket.conclusion
      .status,
    'Hypothesis under review',
  );
  assert.deepEqual(await handlers.getProblemResolution({ payload: { problemId: 'PRB-00128' } }), {
    ...sampleData.getProblemResolution('PRB-00128'),
    source: { kind: 'sample', reason: 'jsm_not_connected' },
  });
  assert.deepEqual(await handlers.getProblemResolution({ payload: { problemId: 'PRB-9999' } }), {
    ...sampleData.getProblemResolution('PRB-9999'),
    source: { kind: 'sample', reason: 'jsm_not_connected' },
  });
  assert.deepEqual(await handlers.getCustomer360({ payload: { customerId: 'missing' } }), {
    ...sampleData.getCustomer360('missing'),
    source: { kind: 'sample', reason: 'jsm_not_connected' },
  });
  assert.deepEqual(await handlers.getKnowledgeIntelligence(), sampleData.getKnowledgeIntelligence());
});

test('forge api not ready also keeps the sample read model', async () => {
  const handlers = handlersWith(async () => {
    throw unavailable('API_NOT_READY_ERR');
  });

  assert.deepEqual(await handlers.getServiceWorkspace(), labeledSampleWorkspace());
});

test('a container http error is not replaced by sample data', async () => {
  const handlers = handlersWith(async () => ({
    ok: false,
    status: 503,
    json: async () => ({ status: 'unavailable' }),
  }));

  await assert.rejects(handlers.getServiceWorkspace(), /503/);
});

test('unexpected container failures are not replaced by sample data', async () => {
  const handlers = handlersWith(async () => {
    throw new Error('connection reset');
  });

  await assert.rejects(handlers.getServiceWorkspace(), /connection reset/);
  const knowledge = await handlers.getKnowledgeIntelligence();
  assert.equal(knowledge.compiled, false);
  assert.equal(JSON.stringify(knowledge).includes('2486'), false);
});

test('installed invokeService outside Forge keeps the sample read model', async () => {
  const handlers = handlersWith(invokeService);
  assert.deepEqual(await handlers.getServiceWorkspace(), labeledSampleWorkspace());
});

test('resolver entry returns the sample when the container is absent', async () => {
  const result = await handler({
    call: { functionKey: 'getProblemResolution', payload: { problemId: 'PRB-00128' } },
    context: {},
  });

  assert.deepEqual(result, {
    ...sampleData.getProblemResolution('PRB-00128'),
    source: { kind: 'sample', reason: 'jsm_not_connected' },
  });
  assert.equal(result.problem.hypotheses[0].likelihood, 'More likely');
  assert.equal(result.problem.hypotheses[0].status, undefined);
});

test('pages call resolvers and do not request the container', async () => {
  const frontend = path.join(root, 'frontend');
  const files = (await readdir(frontend)).filter((name) => name.endsWith('.jsx'));
  assert.ok(files.length > 0);
  for (const name of files) {
    const source = await readFile(path.join(frontend, name), 'utf8');
    assert.doesNotMatch(source, /invokeService/);
    assert.doesNotMatch(source, /\/v1\//);
  }
});

const fixedNow = () => '2026-12-16T10:00:00.000Z';
const installed = { id: 'install-1' };

function counted(reader) {
  let calls = 0;
  return {
    calls: () => calls,
    readQueue: async () => {
      calls += 1;
      return reader();
    },
  };
}

function countedQueue({ open = 0, high = 0, unassigned = 0, sla = 0, issues = [] } = {}) {
  let calls = 0;
  return {
    calls: () => calls,
    count: async (jql) => {
      calls += 1;
      if (jql.includes('breached')) return sla;
      if (jql.includes('priority')) return high;
      if (jql.includes('assignee')) return unassigned;
      return open;
    },
    search: async () => {
      calls += 1;
      return issues;
    },
  };
}

test('workspace without an installation stays sample and does not call jsm', async () => {
  const jsm = counted(() => ({ metrics: [{ key: 'open', value: 3 }] }));
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw unavailable();
    },
    sampleData,
    now: fixedNow,
    jsm,
  });

  const workspace = await handlers.getServiceWorkspace();

  assert.equal(jsm.calls(), 0);
  assert.deepEqual(workspace.metrics, sampleData.getServiceWorkspace().metrics);
  assert.deepEqual(workspace.source, { kind: 'sample', reason: 'jsm_not_connected' });
  assert.deepEqual(workspace.audit, [
    {
      action: 'read_workspace',
      outcome: 'denied',
      reason: 'jsm_not_connected',
      at: '2026-12-16T10:00:00.000Z',
    },
  ]);
});

test('an explicit queue revoke keeps the sample label', async () => {
  const jira = countedQueue();
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw unavailable();
    },
    sampleData,
    now: fixedNow,
    jira,
  });

  const workspace = await handlers.getServiceWorkspace({
    context: { installation: installed, access: { 'jsm.queue': false } },
  });

  assert.equal(jira.calls(), 0);
  assert.deepEqual(workspace.source, { kind: 'sample', reason: 'permission_denied' });
  assert.equal(workspace.audit[0].outcome, 'denied');
  assert.equal(workspace.audit[0].reason, 'permission_denied');
});

test('a container that claims a live queue is relabeled while unauthorized', async () => {
  const handlers = createReadHandlers({
    invokeService: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        metrics: [{ key: 'open', value: 9 }],
        tickets: [],
        source: { kind: 'jsm', reason: 'queue' },
      }),
    }),
    sampleData,
    now: fixedNow,
  });

  const workspace = await handlers.getServiceWorkspace();

  assert.equal(workspace.metrics[0].value, 9);
  assert.deepEqual(workspace.source, { kind: 'sample', reason: 'jsm_not_connected' });
  assert.equal(workspace.audit[0].outcome, 'denied');
});

test('an installation reads the jsm queue and records the allow', async () => {
  const jira = countedQueue({ open: 3, high: 1, unassigned: 0, sla: 2 });
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container should not supply an authorized queue');
    },
    sampleData,
    now: fixedNow,
    jira,
  });

  const workspace = await handlers.getServiceWorkspace({
    context: { installation: installed },
  });

  assert.ok(jira.calls() > 0);
  assert.equal(workspace.metrics[0].value, 3);
  assert.equal(workspace.metrics.find((metric) => metric.key === 'sla').value, 2);
  assert.deepEqual(workspace.source, { kind: 'jsm' });
  assert.deepEqual(workspace.audit, [
    {
      action: 'read_workspace',
      outcome: 'allowed',
      at: '2026-12-16T10:00:00.000Z',
    },
  ]);
});

test('an authorized queue failure is not replaced by sample data', async () => {
  const handlers = createReadHandlers({
    invokeService: async () => ({
      ok: true,
      status: 200,
      json: async () => sampleData.getServiceWorkspace(),
    }),
    sampleData,
    now: fixedNow,
    jira: {
      count: async () => {
        throw new Error('queue failed');
      },
      search: async () => [],
    },
  });

  await assert.rejects(
    handlers.getServiceWorkspace({
      context: { installation: installed, access: { 'jsm.queue': true } },
    }),
    /queue failed/,
  );
});

test('an installation builds customer and report figures from the queue and stored problems', async () => {
  const problemStore = createMemoryProblemStore();
  await problemStore.save({
    id: 'PRB-7',
    summary: 'Timeouts',
    status: 'Investigation',
    tickets: ['SD-1'],
    steps: [],
    hypotheses: [{ id: 'HYP-0001', status: 'Under Investigation', title: 'Pool' }],
    evidence: [{ id: 'EV-1', evidenceType: 'incident', sourceObjectId: 'INC-1', summary: 'Timeout incident' }],
    knowledge: [{ id: 'KNW-1', title: 'Runbook', status: 'Pending review' }],
    plans: [],
    actions: [],
    audit: [],
    tasks: [],
    recommendedActions: [],
  });
  let containerCalls = 0;
  const handlers = createReadHandlers({
    invokeService: async () => {
      containerCalls += 1;
      throw new Error('container is not the customer record');
    },
    sampleData,
    problemStore,
    jira: {
      async count(jql) {
        if (String(jql).includes('breached')) return 2;
        if (String(jql).includes('priority')) return 1;
        if (String(jql).includes('assignee')) return 0;
        return 4;
      },
      async search() {
        return [{ key: 'SD-1', summary: 'Timeout', priority: 'High', status: 'Open', project: 'Support' }];
      },
    },
  });
  const context = { installation: installed };
  const customer = await handlers.getCustomer360({ context, payload: { customerId: 'acme' } });
  const report = await handlers.getManagementReport({ context });

  assert.equal(containerCalls, 0);
  assert.equal(customer.found, false);
  assert.equal(customer.reason, 'no_organization');
  assert.equal(customer.customer, undefined);
  assert.equal(report.metrics.find((metric) => metric.key === 'sla').value, 2);
  assert.equal(report.findings[0].basis, 'customer.basisBreached');
  assert.equal(report.findings[0].count, 2);
  assert.equal(report.knowledgeStatuses[0].status, 'Pending review');
  assert.equal(report.findings.at(-1).confirmed, 0);
  assert.doesNotMatch(JSON.stringify(report), /probability|%/);
});

test('an organization field names the customer and a reporter is not turned into a company', async () => {
  const handlers = createReadHandlers({
    sampleData,
    problemStore: createMemoryProblemStore(),
    jira: {
      async count() {
        return 1;
      },
      async search() {
        return [
          {
            key: 'SD-1',
            summary: 'Timeout',
            priority: 'High',
            project: 'Support',
            organization: { id: 'org-1', name: 'Northwind' },
            reporter: { accountId: 'acct-1', name: 'Ada' },
          },
          { key: 'SD-2', summary: 'Login', priority: 'Low', project: 'Support' },
        ];
      },
    },
  });
  const named = await handlers.getCustomer360({
    context: { installation: installed },
    payload: { customerId: 'org-1' },
  });
  const directory = await handlers.getCustomer360({
    context: { installation: installed },
    payload: { customerId: 'acct-1' },
  });

  assert.equal(named.customer.name, 'Northwind');
  assert.equal(named.customer.segment, 'customer.segmentOrganization');
  assert.equal(directory.found, false);
  assert.equal(directory.customers.some((item) => item.name === 'Ada'), false);
  assert.equal(directory.customers.some((item) => item.name === 'Northwind'), true);
});

test('an installation reads the ticket, similar tickets, and confluence without a conclusion', async () => {
  const searches = [];
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container should not supply an installed ticket');
    },
    sampleData,
    now: fixedNow,
    jira: {
      issue: async () => ({
        key: 'SD-9',
        summary: 'Payment timeout',
        priority: 'High',
        description: 'Payments time out.',
        project: 'Support',
        status: 'Open',
        issueType: 'Incident',
      }),
      search: async (jql) => {
        searches.push(jql);
        return [{ key: 'SD-2', summary: 'Earlier timeout', priority: 'High', status: 'Closed' }];
      },
      confluence: async (cql) => {
        searches.push(cql);
        return [{ title: 'Timeout runbook' }];
      },
    },
  });

  const result = await handlers.getTicketIntelligence({
    payload: { ticketKey: 'SD-9' },
    context: { installation: installed },
  });

  assert.equal(result.source.kind, 'jsm');
  assert.equal(result.ticket.conclusion, undefined);
  assert.equal(result.ticket.evidence.length, 2);
  assert.match(searches[0], /key != SD-9/);
  assert.match(searches[1], /type = page/);
  assert.deepEqual(
    result.audit.map((entry) => entry.action),
    ['read_ticket', 'read_similar_tickets', 'read_confluence'],
  );
  assert.equal(result.audit.every((entry) => entry.outcome === 'allowed'), true);
});

test('a forbidden ticket is not replaced by the sample analysis', async () => {
  const handlers = createReadHandlers({
    invokeService: async () => ({
      ok: true,
      status: 200,
      json: async () => sampleData.getTicketIntelligence('JSM-1024'),
    }),
    sampleData,
    now: fixedNow,
    jira: {
      issue: async () => {
        const error = new Error('forbidden');
        error.status = 403;
        throw error;
      },
    },
  });

  const result = await handlers.getTicketIntelligence({
    payload: { ticketKey: 'SD-9' },
    context: { installation: installed },
  });

  assert.equal(result.found, false);
  assert.equal(result.reason, 'permission_denied');
  assert.equal(result.ticket, undefined);
});

test('an installed problem survives another read with its tickets and task dependency', async () => {
  const problemStore = createMemoryProblemStore();
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the investigation record');
    },
    sampleData,
    problemStore,
  });
  const context = { installation: installed };

  await handlers.openProblem({
    context,
    payload: { problemId: 'PRB-7', summary: 'Timeouts', ticketKey: 'SD-1' },
  });
  await handlers.linkProblemTicket({
    context,
    payload: { problemId: 'PRB-7', ticketKey: 'SD-2' },
  });
  await handlers.recordProblemDiagnostic({ context, payload: { problemId: 'PRB-7' } });
  const reviewed = await handlers.recordProblemReview({ context, payload: { problemId: 'PRB-7' } });
  const loaded = await handlers.getProblemResolution({ context, payload: { problemId: 'PRB-7' } });

  assert.equal(loaded.source.kind, 'sql');
  assert.deepEqual(loaded.problem.tickets, ['SD-1', 'SD-2']);
  assert.equal(loaded.problem.hypotheses.length, 0);
  assert.equal(loaded.problem.tasks[1].dependsOnTaskId, 'TSK-0001');
  assert.deepEqual(loaded.problem.tasks, reviewed.problem.tasks);
});

test('a failed solution keeps the hypothesis unconfirmed and resumes the investigation', async () => {
  const problemStore = createMemoryProblemStore();
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the investigation record');
    },
    sampleData,
    problemStore,
  });
  const context = { installation: installed };
  const problemId = 'PRB-7';

  await handlers.openProblem({ context, payload: { problemId, summary: 'Timeouts' } });
  await handlers.recordProblemEvidence({
    context,
    payload: { problemId, evidenceType: 'bug', sourceObjectId: 'BUG-1', summary: 'Pool change' },
  });
  await handlers.recordProblemEvidence({
    context,
    payload: { problemId, evidenceType: 'incident', sourceObjectId: 'INC-4', summary: 'Timeout incident' },
  });
  await handlers.proposeProblemHypothesis({
    context,
    payload: {
      problemId,
      title: 'Pool exhaustion',
      supportingEvidenceIds: ['EV-0001'],
      contradictingEvidenceIds: ['EV-0002'],
    },
  });
  await assert.rejects(
    () =>
      handlers.proposeProblemSolution({
        context,
        payload: { problemId, hypothesisId: 'HYP-0001', summary: 'Restore the limit' },
      }),
    /validation criteria is required/,
  );
  await handlers.proposeProblemSolution({
    context,
    payload: {
      problemId,
      hypothesisId: 'HYP-0001',
      summary: 'Restore the limit',
      validationCriteria: 'Timeout rate stays under 1% for 30 minutes',
    },
  });
  const failed = await handlers.recordProblemValidation({
    context,
    payload: { problemId, planId: 'PLN-0001', result: 'Failed' },
  });
  const loaded = await handlers.getProblemResolution({ context, payload: { problemId } });

  assert.equal(loaded.problem.status, 'Investigation');
  assert.equal(loaded.problem.hypotheses[0].status, 'Under Investigation');
  assert.equal(loaded.problem.plans[0].validationStatus, 'Failed');
  assert.deepEqual(
    loaded.problem.evidence.map((item) => item.evidenceType),
    ['bug', 'incident'],
  );
  assert.equal(failed.problem.hypotheses[0].status, 'Under Investigation');
});

test('an approved bug link is written once and a draft stays unpublished', async () => {
  let links = 0;
  let drafts = 0;
  const problemStore = createMemoryProblemStore();
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the investigation record');
    },
    sampleData,
    problemStore,
    actionWriter: {
      async linkBug() {
        links += 1;
        return { id: 'SD-1|BUG-1' };
      },
      async createDraft() {
        drafts += 1;
        return { id: '99' };
      },
    },
  });
  const context = { installation: installed };
  const problemId = 'PRB-7';
  await handlers.openProblem({ context, payload: { problemId, summary: 'Timeouts', ticketKey: 'SD-1' } });
  const draft = await handlers.requestProblemAction({
    context,
    payload: { problemId, actionType: 'confluence_draft', target: 'SUP', summary: 'Timeout runbook' },
  });
  await handlers.requestProblemAction({
    context,
    payload: { problemId, actionType: 'confluence_draft', target: 'SUP', summary: 'Timeout runbook' },
  });
  await handlers.submitProblemKnowledge({ context, payload: { problemId, knowledgeId: 'KNW-0001' } });
  const waiting = await handlers.requestProblemAction({
    context,
    payload: { problemId, actionType: 'link_bug', target: 'SD-1|BUG-1', summary: 'Link the existing bug' },
  });
  await handlers.decideProblemAction({
    context,
    payload: { problemId, actionId: 'ACT-0002', decision: 'approved' },
  });
  await handlers.decideProblemAction({
    context,
    payload: { problemId, actionId: 'ACT-0002', decision: 'approved' },
  });
  const loaded = await handlers.getProblemResolution({ context, payload: { problemId } });

  assert.equal(drafts, 1);
  assert.equal(links, 1);
  assert.equal(draft.problem.knowledge[0].status, 'Pending compilation');
  assert.equal(waiting.problem.status, 'AwaitingApproval');
  assert.equal(loaded.problem.knowledge[0].status, 'Pending review');
  assert.equal(loaded.problem.actions.find((item) => item.actionType === 'link_bug').status, 'Executed');
  assert.equal(loaded.problem.hypotheses.length, 0);
  assert.equal(loaded.problem.status, 'Investigation');
});

test('workspace search reads the stored problem and does not save another copy', async () => {
  let saves = 0;
  const problemStore = createMemoryProblemStore();
  const save = problemStore.save.bind(problemStore);
  problemStore.save = async (state) => {
    saves += 1;
    return save(state);
  };
  await problemStore.save({
    id: 'PRB-7',
    summary: 'Timeouts',
    status: 'Investigation',
    tickets: ['SD-1'],
    steps: [],
    hypotheses: [{ id: 'HYP-0001', title: 'Pool exhaustion', status: 'Under Investigation', supporting: 'Pool timeout' }],
    evidence: [{ id: 'EV-1', evidenceType: 'incident', sourceObjectId: 'INC-1', summary: 'Pool timeout' }],
    knowledge: [],
    plans: [],
    actions: [],
    audit: [],
    tasks: [],
    recommendedActions: [],
  });
  const objectStore = createMemoryObjectStore();
  let puts = 0;
  const put = objectStore.put.bind(objectStore);
  objectStore.put = async (key, body) => {
    puts += 1;
    return put(key, body);
  };
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the investigation record');
    },
    sampleData,
    problemStore,
    objectStore,
  });
  const found = await handlers.searchProblemEvidence({
    context: { installation: installed },
    payload: { problemId: 'PRB-7', query: 'pool timeout' },
  });
  const expanded = await handlers.searchProblemEvidence({
    context: { installation: installed },
    payload: { problemId: 'PRB-7', query: 'exhaustion' },
  });
  const denied = await handlers.searchProblemEvidence({
    payload: { problemId: 'PRB-7', query: 'pool timeout' },
  });

  assert.equal(saves, 1);
  assert.equal(puts, 4);
  assert.ok(await objectStore.get('csi-index-vector-PRB-7'));
  assert.ok(await objectStore.get('csi-index-graph-PRB-7'));
  assert.deepEqual(found.hits.map((hit) => hit.id), ['EV-1', 'HYP-0001']);
  assert.deepEqual(expanded.hits.map((hit) => hit.id), ['HYP-0001', 'EV-1']);
  assert.equal(expanded.hits[0].status, 'Under Investigation');
  assert.equal(found.indexes.find((item) => item.kind === 'vector').storage, 'object-store');
  assert.equal(found.indexes.find((item) => item.kind === 'vector').connected, true);
  assert.equal(found.indexes.find((item) => item.kind === 'graph').storage, 'object-store');
  assert.ok(found.byIndex.vector.some((hit) => hit.id === 'EV-1' && hit.via === 'vector'));
  assert.ok(found.byIndex.graph.some((hit) => hit.id === 'HYP-0001' && hit.status === 'Under Investigation'));
  assert.equal(denied.source.kind, 'sample');
  assert.equal(denied.hits.length, 0);
  assert.equal(denied.indexes.find((item) => item.kind === 'vector').connected, false);
});

test('opening a problem writes the vector and graph indexes', async () => {
  const objectStore = createMemoryObjectStore();
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the investigation record');
    },
    sampleData,
    problemStore: createMemoryProblemStore(),
    objectStore,
  });

  await handlers.openProblem({
    context: { installation: installed },
    payload: { problemId: 'PRB-9', summary: 'Pool timeout', ticketKey: 'SD-1' },
  });
  const denied = await handlers.openProblem({
    payload: { problemId: 'PRB-10', summary: 'Pool timeout', ticketKey: 'SD-2' },
  });

  assert.ok(await objectStore.get('csi-index-vector-PRB-9'));
  assert.ok(await objectStore.get('csi-index-graph-PRB-9'));
  assert.equal(denied.reason, 'jsm_not_connected');
  assert.equal(await objectStore.get('csi-index-vector-PRB-10'), undefined);
});

test('incident intelligence reads stored indexes and does not confirm a hypothesis', async () => {
  const problemStore = createMemoryProblemStore();
  await problemStore.save({
    id: 'PRB-1',
    summary: 'Payment API timeout',
    status: 'Investigation',
    tickets: ['SD-1'],
    steps: [],
    hypotheses: [{ id: 'HYP-1', title: 'Pool exhaustion', status: 'Under Investigation', supporting: 'Pool timeout' }],
    evidence: [
      { id: 'EV-1', evidenceType: 'incident', sourceObjectId: 'INC-1', summary: 'Pool timeout' },
      { id: 'EV-2', evidenceType: 'bug', sourceObjectId: 'BUG-1', summary: 'Pool change' },
    ],
    knowledge: [],
    plans: [],
    actions: [],
    audit: [],
    tasks: [],
    recommendedActions: [],
  });
  await problemStore.save({
    id: 'PRB-2',
    summary: 'Payment API timeout again',
    status: 'Investigation',
    tickets: ['SD-2'],
    steps: [],
    hypotheses: [],
    evidence: [{ id: 'EV-3', evidenceType: 'incident', sourceObjectId: 'INC-1', summary: 'Pool timeout again' }],
    knowledge: [],
    plans: [],
    actions: [],
    audit: [],
    tasks: [],
    recommendedActions: [],
  });
  const objectStore = createMemoryObjectStore();
  let puts = 0;
  const put = objectStore.put.bind(objectStore);
  objectStore.put = async (key, body) => {
    puts += 1;
    return put(key, body);
  };
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the incident record');
    },
    sampleData,
    problemStore,
    objectStore,
    jira: countedQueue({
      issues: [
        { key: 'SD-1', summary: 'Payment API timeout', project: 'Payment API' },
        { key: 'SD-2', summary: 'Payment API timeout again', project: 'Payment API' },
        { key: 'SD-9', summary: 'Login authentication failed', project: 'Identity' },
      ],
    }),
  });

  const live = await handlers.getIncidentIntelligence({ context: { installation: installed } });
  const storedGraph = JSON.parse(await objectStore.get('csi-index-graph-corpus'));
  const sample = await handlers.getIncidentIntelligence({});
  const kept = await problemStore.read('PRB-1');

  assert.equal(live.source.kind, 'jsm');
  assert.equal(live.indexes.find((item) => item.kind === 'vector').connected, true);
  assert.equal(live.indexes.find((item) => item.kind === 'graph').connected, true);
  assert.ok(storedGraph.edges.some((edge) => edge.relation === 'incident_ticket' && edge.to === 'INC-1'));
  assert.equal(live.links.some((link) => link.relation === 'incident_ticket' && link.to === 'INC-1'), true);
  assert.equal(live.duplicates[0].id, 'INC-1');
  assert.equal(JSON.stringify(live).includes('Confirmed'), false);
  assert.equal(kept.hypotheses[0].status, 'Under Investigation');
  assert.equal(puts, 2);
  assert.equal(sample.source.kind, 'sample');
  assert.equal(sample.indexes.find((item) => item.kind === 'vector').connected, false);
  assert.equal(puts, 2);
});

test('incident intelligence stays sample when the queue cannot be read', async () => {
  const objectStore = createMemoryObjectStore();
  let puts = 0;
  objectStore.put = async () => {
    puts += 1;
  };
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the incident record');
    },
    sampleData,
    problemStore: createMemoryProblemStore(),
    objectStore,
    jira: {
      async count() {
        const error = new Error('denied');
        error.status = 403;
        throw error;
      },
      async search() {
        return [];
      },
    },
  });

  const result = await handlers.getIncidentIntelligence({ context: { installation: installed } });

  assert.equal(result.source.reason, 'permission_denied');
  assert.equal(puts, 0);
});

test('incident page calls its resolver', async () => {
  const page = await readFile(path.join(root, 'frontend', 'IncidentIntelligence.jsx'), 'utf8');
  const app = await readFile(path.join(root, 'frontend', 'index.jsx'), 'utf8');
  assert.match(page, /getIncidentIntelligence/);
  assert.match(app, /path === '\/incident-intelligence'/);
  assert.match(app, /<IncidentIntelligence \/>/);
});

test('an uninstalled site does not write a problem', async () => {
  let writes = 0;
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the investigation record');
    },
    sampleData,
    problemStore: {
      async read() {
        writes += 1;
        return null;
      },
      async save() {
        writes += 1;
        return null;
      },
    },
  });

  const result = await handlers.openProblem({ payload: { problemId: 'PRB-7', ticketKey: 'SD-1' } });
  assert.equal(result.reason, 'jsm_not_connected');
  assert.equal(writes, 0);
});

test('workspace page labels sample figures', async () => {
  const source = await readFile(path.join(root, 'frontend', 'ServiceWorkspace.jsx'), 'utf8');
  assert.match(source, /source\?\.kind === 'sample'/);
  assert.match(source, /workspace\.sampleTitle/);
});

test('workspace sample notice is translated', async () => {
  for (const locale of ['en-US.json', 'zh-CN.json']) {
    const messages = JSON.parse(await readFile(path.join(root, '..', 'locales', locale), 'utf8'));
    assert.equal(typeof messages.workspace.sampleTitle, 'string');
    assert.equal(typeof messages.workspace.sample.jsm_not_connected, 'string');
    assert.equal(typeof messages.workspace.sample.permission_denied, 'string');
    assert.equal(typeof messages.workspace.connected, 'string');
    assert.equal(typeof messages.workspace.notConnected, 'string');
    assert.equal(typeof messages.incident.notRootCause, 'string');
    assert.equal(typeof messages.incident.sample.jsm_not_connected, 'string');
    assert.equal(typeof messages.incident.customerUnknown, 'string');
  }
});

test('manifest points the csi service at a versioned image', async () => {
  const manifest = await readFile(path.join(root, '..', 'manifest.yml'), 'utf8');
  assert.match(manifest, /^services:/m);
  assert.match(manifest, /key: csi/);
  assert.match(manifest, /tag: "20261216\.1"/);
  assert.doesNotMatch(manifest, /tag:\s*"?latest"?/);
  assert.match(manifest, /path: \/health/);
  assert.match(manifest, /jira:issuePanel:/);
  assert.match(manifest, /read:jira-work/);
  assert.match(manifest, /write:jira-work/);
  assert.match(manifest, /search:confluence/);
  assert.match(manifest, /read:confluence-content\.all/);
  assert.match(manifest, /address: api\.cloudflare\.com/);
  assert.match(manifest, /address: generativelanguage\.googleapis\.com/);
  assert.match(manifest, /write:confluence-content/);
  assert.match(manifest, /key: knowledge-compile/);
  assert.match(manifest, /index.onKnowledgeSchedule/);
  assert.match(manifest, /confluence:globalPage:/);
  assert.match(manifest, /sql:/);
  assert.match(manifest, /engine: mysql/);
  assert.match(manifest, /objectStore:/);
  assert.match(manifest, /storageClass: standard/);
  assert.match(manifest, /write:servicedesk-request/);
  assert.match(manifest, /read:repository:bitbucket/);
  assert.match(manifest, /read:pullrequest:bitbucket/);
  assert.match(manifest, /read:pipeline:bitbucket/);
  assert.match(manifest, /bitbucket:\s+required: false/);
  assert.match(manifest, /avi:jira:created:issue/);
  assert.match(manifest, /index.onIssueCreated/);
});

test('a bug is not created when a similar bug already exists', async () => {
  const problemStore = createMemoryProblemStore();
  let created = 0;
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the investigation record');
    },
    sampleData,
    problemStore,
    jira: {
      async search() {
        return [{ key: 'BUG-3', summary: 'Pool exhaustion' }];
      },
    },
    actionWriter: {
      async createBug() {
        created += 1;
        return { id: 'BUG-9' };
      },
    },
  });
  const context = { installation: installed };
  await handlers.openProblem({ context, payload: { problemId: 'PRB-7', summary: 'Timeouts', ticketKey: 'SD-1' } });
  const refused = await handlers.requestProblemAction({
    context,
    payload: { problemId: 'PRB-7', actionType: 'create_bug', target: 'SUP', summary: 'Pool exhaustion' },
  });
  const loaded = await handlers.getProblemResolution({ context, payload: { problemId: 'PRB-7' } });

  assert.equal(refused.reason, 'duplicate_bug');
  assert.equal(refused.duplicates[0].key, 'BUG-3');
  assert.equal(created, 0);
  assert.equal(loaded.problem.actions.some((item) => item.actionType === 'create_bug'), false);
  assert.equal(loaded.problem.hypotheses.length, 0);
});

test('an approved bug creation is one write and stays unconfirmed evidence', async () => {
  const problemStore = createMemoryProblemStore();
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the investigation record');
    },
    sampleData,
    now: () => '2026-12-16T10:00:00.000Z',
    problemStore,
    jira: { async search() { return []; } },
    actionWriter: {
      async createBug() {
        return { id: 'BUG-9' };
      },
    },
  });
  const context = { installation: installed };
  await handlers.openProblem({ context, payload: { problemId: 'PRB-7', summary: 'Timeouts', ticketKey: 'SD-1' } });
  const recorded = await handlers.recordProblemEvidence({
    context,
    payload: { problemId: 'PRB-7', evidenceType: 'incident', sourceObjectId: 'INC-1', summary: 'Timeout incident' },
  });
  const waiting = await handlers.requestProblemAction({
    context,
    payload: { problemId: 'PRB-7', actionType: 'create_bug', target: 'SUP', summary: 'Pool exhaustion' },
  });
  const created = await handlers.decideProblemAction({
    context,
    payload: { problemId: 'PRB-7', actionId: waiting.problem.actions.at(-1).id, decision: 'approved' },
  });

  assert.equal(recorded.problem.evidence[0].collectedAt, '2026-12-16T10:00:00.000Z');
  assert.equal(recorded.problem.evidence[0].permissionBasis, 'acting_user');
  assert.equal(waiting.problem.status, 'AwaitingApproval');
  assert.equal(created.problem.actions.find((item) => item.actionType === 'create_bug').status, 'Executed');
  assert.equal(created.problem.evidence.some((item) => item.sourceObjectId === 'BUG-9'), true);
  assert.equal(created.problem.hypotheses.length, 0);
  assert.equal(JSON.stringify(created.problem.relationships).includes('caused_by'), false);
});

test('confirmation is stored only through the confirm action', async () => {
  const problemStore = createMemoryProblemStore();
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the investigation record');
    },
    sampleData,
    problemStore,
  });
  const context = { installation: installed };
  const problemId = 'PRB-7';
  await handlers.openProblem({ context, payload: { problemId, summary: 'Timeouts', ticketKey: 'SD-1' } });
  await handlers.recordProblemEvidence({
    context,
    payload: { problemId, evidenceType: 'bug', sourceObjectId: 'BUG-1', summary: 'Pool change' },
  });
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
  await handlers.recordProblemValidation({ context, payload: { problemId, planId: 'PLN-0001', result: 'Passed' } });
  const reviewed = await handlers.recordProblemReview({ context, payload: { problemId } });
  const confirmed = await handlers.confirmProblemHypothesis({
    context,
    payload: {
      problemId,
      hypothesisId: 'HYP-0001',
      confirmer: 'Ada',
      basis: 'Timeout rate stayed under 1% for 30 minutes.',
    },
  });

  assert.equal(reviewed.problem.hypotheses[0].status, 'Proposed');
  assert.equal(confirmed.problem.hypotheses[0].status, 'Confirmed');
  assert.equal(confirmed.problem.hypotheses[0].confirmer, 'Ada');
  assert.equal(confirmed.problem.status, 'Investigation');
});

test('installed knowledge compiles stored problems instead of the container sample', async () => {
  const problemStore = createMemoryProblemStore();
  await problemStore.save({
    id: 'PRB-7',
    summary: '升级到 3.2.1 后出现超时',
    status: 'Investigation',
    tickets: ['SD-9'],
    steps: [],
    hypotheses: [
      {
        id: 'HYP-1',
        title: '连接池耗尽',
        status: 'Confirmed',
        confirmer: 'Ada',
        confirmationBasis: '错误率下降',
      },
    ],
    evidence: [{ id: 'EV-1', sourceObjectId: 'SD-9', summary: '升级到 3.2.1 后 HTTP 504。见 SD-9。' }],
    knowledge: [],
    plans: [],
    actions: [],
    audit: [],
    tasks: [],
    recommendedActions: [],
  });
  const objectStore = createMemoryObjectStore();
  let containerCalls = 0;
  const handlers = createReadHandlers({
    invokeService: async () => {
      containerCalls += 1;
      return { ok: true, status: 200, json: async () => ({ metrics: [{ value: 2486 }] }) };
    },
    sampleData,
    problemStore,
    objectStore,
    jira: {
      confluence: async () => [{ id: '99', title: '超时排查', url: '/wiki/99' }],
    },
  });
  const context = { installation: installed };

  const before = await handlers.getKnowledgeIntelligence({ context });
  const view = await handlers.compileKnowledge({ context });
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));
  const searched = await handlers.searchWiki({ context, payload: { query: '504', pageId: 'sources/PRB-7' } });
  assert.equal(before.compiled, false);
  assert.equal(before.source.reason, 'not_compiled');

  assert.equal(containerCalls, 0);
  assert.equal(view.compiled, true);
  assert.equal(view.engine.synthesis, 'rules');
  assert.equal(view.engine.denseEmbedder, false);
  assert.equal(view.engine.indexes.includes('bm25'), true);
  assert.equal(JSON.stringify(view).includes('2486'), false);
  assert.equal(view.updates.some((item) => item.pageId === 'syntheses/PRB-7'), true);
  assert.equal(view.updates.some((item) => item.pageId === 'sources/confluence-99'), true);
  assert.equal(view.updates.some((item) => item.pageId === 'claims/PRB-7/EV-1'), true);
  assert.equal(view.trigger, 'manual');
  assert.equal(stored.raw.find((item) => item.id === 'confluence-99').text, '超时排查');
  assert.equal(stored.pages.some((page) => page.pageId === 'entities/SD-9'), true);
  assert.match(stored.pages.find((page) => page.pageId === 'syntheses/PRB-7').body, /确认人：Ada/);
  assert.equal(searched.compiled, true);
  assert.equal(searched.hits[0].sourceRefs.includes('PRB-7'), true);
  assert.equal(searched.expanded.some((page) => page.pageId === 'entities/http-504'), true);
  assert.equal(searched.engine.denseEmbedder, false);
  assert.equal(searched.engine.synthesis, 'rules');
});

test('a supplied model distills the installed synthesis and a citation-free reply stays on rules', async () => {
  const problemStore = createMemoryProblemStore();
  await problemStore.save({
    id: 'PRB-7',
    summary: '升级到 3.2.1 后出现超时',
    status: 'Investigation',
    tickets: [],
    steps: [],
    hypotheses: [],
    evidence: [{ id: 'EV-1', sourceObjectId: 'SD-9', summary: '订单超时' }],
    knowledge: [],
    plans: [],
    actions: [],
    audit: [],
    tasks: [],
    recommendedActions: [],
  });
  const handlers = createReadHandlers({
    sampleData,
    problemStore,
    jira: { confluence: async () => [] },
    model: {
      complete(input) {
        return `整理后的超时记录。[来源: ${input.locator}] [来源: ${input.evidence[0].id}]`;
      },
    },
  });
  const context = { installation: installed };
  const cited = await handlers.compileKnowledge({ context });
  assert.equal(cited.engine.synthesis, 'model');

  const refused = createReadHandlers({
    sampleData,
    problemStore,
    jira: { confluence: async () => [] },
    model: { complete: () => '没有引用的整理。' },
  });
  const rules = await refused.compileKnowledge({ context });
  assert.equal(rules.engine.synthesis, 'rules');
});

test('search can route a cited answer and write-back stores that inference', async () => {
  const problemStore = createMemoryProblemStore();
  await problemStore.save({
    id: 'PRB-7',
    summary: '升级到 3.2.1 后出现 HTTP 504',
    status: 'Investigation',
    tickets: [],
    steps: [],
    hypotheses: [],
    evidence: [{ id: 'EV-1', sourceObjectId: 'SD-9', summary: '订单超时' }],
    knowledge: [],
    plans: [],
    actions: [],
    audit: [],
    tasks: [],
    recommendedActions: [],
  });
  const objectStore = createMemoryObjectStore();
  const handlers = createReadHandlers({
    sampleData,
    problemStore,
    objectStore,
    jira: { confluence: async () => [] },
    model: {
      async route(input) {
        const cite = input.allowedCitations.includes('PRB-7') ? 'PRB-7' : input.allowedCitations[0];
        return { action: 'answer', text: `超时见原文。[来源: ${cite}]` };
      },
    },
  });
  const context = { installation: installed };
  await handlers.compileKnowledge({ context });
  const searched = await handlers.searchWiki({ context, payload: { query: '504' } });
  assert.equal(searched.answer.status, 'unconfirmed');
  assert.match(searched.answer.text, /\[来源: PRB-7\]/);
  const saved = await handlers.writeBackKnowledge({ context, payload: { text: searched.answer.text } });
  assert.equal(saved.writeBackAccepted, true);
  assert.equal(saved.updates.some((item) => item.pageId.startsWith('syntheses/query-')), true);
  const refused = await handlers.writeBackKnowledge({ context, payload: { text: '没有来源。' } });
  assert.equal(refused.writeBackAccepted, false);
});

test('manual compile reads confluence body and queue issues, and a later read can hide confluence', async () => {
  const problemStore = createMemoryProblemStore();
  await problemStore.save({
    id: 'PRB-7',
    summary: '升级到 3.2.1 后出现超时',
    status: 'Investigation',
    tickets: ['SD-9'],
    steps: [],
    hypotheses: [],
    evidence: [{ id: 'EV-1', evidenceType: 'pull_request', sourceObjectId: 'PR-9', summary: 'Config commit' }],
    knowledge: [],
    plans: [],
    actions: [],
    audit: [],
    tasks: [],
    recommendedActions: [],
  });
  const objectStore = createMemoryObjectStore();
  const visibleIssues = new Set(['SD-9']);
  const handlers = createReadHandlers({
    sampleData,
    problemStore,
    objectStore,
    jira: {
      issueDocuments: async () => [{ key: 'SD-9', summary: '升级超时', description: 'HTTP 504', project: 'Support' }],
      search: async () => [...visibleIssues].map((key) => ({ key })),
      confluence: async () => [{ id: '99', title: '超时排查', url: '/wiki/99' }],
      confluencePage: async () => ({ id: '99', text: '连接池耗尽后出现 HTTP 504。' }),
    },
  });
  const context = { installation: installed };
  const view = await handlers.compileKnowledge({ context });
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));
  visibleIssues.clear();
  const hidden = await handlers.getKnowledgeIntelligence({
    context: { installation: installed, access: { 'jsm.queue': true } },
  });

  assert.match(stored.raw.find((item) => item.id === 'confluence-99').text, /连接池耗尽/);
  assert.equal(view.updates.some((item) => item.pageId === 'sources/SD-9'), true);
  assert.equal(view.updates.some((item) => item.pageId === 'sources/pr-PR-9'), true);
  assert.equal(view.engine.ontology.includes('project'), true);
  assert.equal(view.engine.bitbucket, 'recorded_evidence');
  assert.equal(hidden.updates.some((item) => item.pageId === 'sources/confluence-99'), false);
  assert.equal(hidden.updates.some((item) => item.pageId === 'sources/SD-9'), false);
  assert.equal(hidden.updates.some((item) => item.pageId === 'syntheses/PRB-7'), true);
});

test('an uploaded source is compiled, and the hourly run keeps the last confluence page', async () => {
  const problemStore = createMemoryProblemStore();
  await problemStore.save({
    id: 'PRB-7',
    summary: '升级到 3.2.1 后出现超时',
    status: 'Investigation',
    tickets: [],
    steps: [],
    hypotheses: [],
    evidence: [],
    knowledge: [],
    plans: [],
    actions: [],
    audit: [],
    tasks: [],
    recommendedActions: [],
  });
  const objectStore = createMemoryObjectStore();
  const handlers = createReadHandlers({
    sampleData,
    problemStore,
    objectStore,
    now: () => '2026-12-17T01:00:00.000Z',
    jira: { confluence: async () => [{ id: '99', title: '超时排查', url: '/wiki/99' }] },
  });
  const context = { installation: installed };
  const uploaded = await handlers.submitKnowledgeSource({
    context,
    payload: { title: '现场记录', text: '池超时需要扩容' },
  });
  await problemStore.save({
    id: 'PRB-7',
    summary: '连接池已扩容',
    status: 'Investigation',
    tickets: [],
    steps: [],
    hypotheses: [],
    evidence: [],
    knowledge: [],
    plans: [],
    actions: [],
    audit: [],
    tasks: [],
    recommendedActions: [],
  });
  const scheduled = await compileScheduledKnowledge({
    context,
    problemStore,
    objectStore,
    now: () => '2026-12-17T02:00:00.000Z',
  });
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));

  assert.equal(uploaded.updates.some((item) => item.title === '现场记录'), true);
  assert.equal(scheduled.trigger, 'schedule');
  assert.equal(stored.raw.some((item) => item.id === 'confluence-99'), true);
  assert.match(stored.raw.find((item) => item.id === 'PRB-7').text, /连接池已扩容/);
  assert.equal(stored.raw.some((item) => item.source === 'upload'), true);
});

test('a gap search keeps hits pending until a person records one and does not confirm a hypothesis', async () => {
  const problemStore = createMemoryProblemStore();
  let state = openProblem(null, { problemId: 'PRB-7', summary: 'Payment timeout' });
  state = recordEvidence(state, { evidenceType: 'incident', sourceObjectId: 'INC-1', summary: 'Timeout incident' });
  state = proposeHypothesis(state, { title: 'Pool exhaustion', supportingEvidenceIds: ['EV-0001'] });
  await problemStore.save(state);
  const handlers = createReadHandlers({
    sampleData,
    problemStore,
    jira: {
      search: async (jql) => (String(jql).includes('Bug') ? [{ key: 'BUG-9', summary: 'Pool timeout' }] : []),
      confluence: async () => [],
    },
  });
  const context = { installation: installed };
  const searched = await handlers.searchProblemGap({
    context,
    payload: { problemId: 'PRB-7', gapId: 'GAP-check-bug' },
  });
  const hit = searched.problem.gapHits[0];

  assert.equal(searched.problem.hypotheses[0].status, 'Proposed');
  assert.equal(searched.problem.evidence.some((item) => item.sourceObjectId === 'BUG-9'), false);
  assert.equal(hit.sourceObjectId, 'BUG-9');
  assert.equal(hit.decision, 'pending');

  const accepted = await handlers.decideProblemGap({
    context,
    payload: { problemId: 'PRB-7', hitId: hit.id, accept: true },
  });
  const reloaded = await problemStore.read('PRB-7');

  assert.equal(accepted.problem.evidence.some((item) => item.sourceObjectId === 'BUG-9'), true);
  assert.equal(accepted.problem.hypotheses[0].status, 'Proposed');
  assert.equal(reloaded.gapHits[0].decision, 'accepted');
  assert.equal(reloaded.hypotheses[0].status, 'Proposed');
});

test('an agent run is resumed from storage and records a hit only after approval', async () => {
  const problemStore = createMemoryProblemStore();
  let state = openProblem(null, { problemId: 'PRB-7', summary: 'Payment timeout' });
  state = recordEvidence(state, { evidenceType: 'incident', sourceObjectId: 'INC-1', summary: 'Timeout incident' });
  state = proposeHypothesis(state, { title: 'Pool exhaustion', supportingEvidenceIds: ['EV-0001'] });
  await problemStore.save(state);
  const handlers = createReadHandlers({
    sampleData,
    problemStore,
    jira: {
      search: async (jql) => (String(jql).includes('Bug') ? [{ key: 'BUG-9', summary: 'Pool timeout' }] : [{ key: 'SD-3', summary: 'Payment timeout' }]),
      confluence: async () => [{ id: '99', title: 'Timeout runbook', url: 'page:99' }],
    },
  });
  const context = { installation: installed };
  const started = await handlers.runAgent({ context, payload: { problemId: 'PRB-7' } });
  const run = started.problem.agentRuns[0];
  const pending = started.problem.gapHits.filter((hit) => hit.decision === 'pending');

  assert.equal(run.status, 'awaiting_approval');
  assert.equal(pending.length > 0, true);
  assert.equal(started.problem.evidence.some((item) => item.sourceObjectId === 'BUG-9'), false);
  assert.equal(started.problem.hypotheses[0].status, 'Proposed');

  const resumed = await handlers.runAgent({ context, payload: { problemId: 'PRB-7' } });
  assert.equal(resumed.problem.agentRuns.length, 1);
  assert.equal(resumed.problem.gapHits.filter((hit) => hit.decision === 'pending').length, pending.length);

  const approved = await handlers.decideAgentHit({
    context,
    payload: { problemId: 'PRB-7', runId: run.id, hitId: pending[0].id, accept: true },
  });
  const stored = await problemStore.read('PRB-7');
  assert.equal(approved.problem.hypotheses[0].status, 'Proposed');
  assert.equal(stored.agentRuns[0].id, run.id);
  assert.equal(stored.gapHits.find((hit) => hit.id === pending[0].id).decision, 'accepted');
  assert.equal(stored.hypotheses[0].status, 'Proposed');
});
