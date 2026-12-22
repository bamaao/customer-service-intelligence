import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { handler } from './index.js';
import { createMemoryProblemStore, openProblem, proposeHypothesis, recordEvidence } from './investigationState.js';
import { createMemoryObjectStore } from './objectStore.js';
import { SERVICE_KEY, createReadHandlers, handleConfluencePageEvent, ingestQueuedKnowledge, runScheduledLint } from './readModel.js';
import { createRovoActions } from './rovoActions.js';
import { createMemoryWikiIndex } from './wikiIndex.js';

const root = path.dirname(fileURLToPath(import.meta.url));

function unavailable(name = 'INVALID_CONTAINER_SERVICE_ERR') {
  const error = new Error('Invalid service key provided: "csi"');
  error.name = name;
  return error;
}

function handlersWith() {
  return createReadHandlers({
    now: () => '2026-12-16T10:00:00.000Z',
  });
}

function emptyWorkspace(reason = 'jsm_not_connected') {
  return {
    found: false,
    reason,
    metrics: [],
    tickets: [],
    insight: null,
    source: { kind: 'unavailable', reason },
    audit: [
      {
        action: 'read_workspace',
        outcome: 'denied',
        reason,
        at: '2026-12-16T10:00:00.000Z',
      },
    ],
  };
}

test('an uninstalled site does not invent a queue', async () => {
  const handlers = handlersWith();
  const workspace = await handlers.getServiceWorkspace();
  assert.equal(SERVICE_KEY, 'csi');
  assert.deepEqual(workspace, emptyWorkspace());
  assert.equal(JSON.stringify(workspace).includes('JSM-1024'), false);
});

test('uninstalled ticket, problem, and customer reads stay empty', async () => {
  const handlers = handlersWith();
  const ticket = await handlers.getTicketIntelligence({ payload: { ticketKey: 'JSM-1024' } });
  const problem = await handlers.getProblemResolution({ payload: { problemId: 'PRB-00128' } });
  const missing = await handlers.getProblemResolution({ payload: { problemId: 'PRB-9999' } });
  const customer = await handlers.getCustomer360({ payload: { customerId: 'missing' } });
  const knowledge = await handlers.getKnowledgeIntelligence();

  assert.equal(ticket.found, false);
  assert.equal(ticket.ticket, undefined);
  assert.deepEqual(ticket.source, { kind: 'unavailable', reason: 'jsm_not_connected' });
  assert.equal(problem.found, false);
  assert.equal(problem.problem, undefined);
  assert.deepEqual(problem.source, { kind: 'unavailable', reason: 'jsm_not_connected' });
  assert.deepEqual(missing.source, { kind: 'unavailable', reason: 'jsm_not_connected' });
  assert.equal(customer.found, false);
  assert.deepEqual(customer.customers, []);
  assert.equal(knowledge.compiled, false);
  assert.equal(JSON.stringify(knowledge).includes('2486'), false);
});

test('a missing ticket key does not fall back to an example ticket', async () => {
  const handlers = handlersWith();
  const ticket = await handlers.getTicketIntelligence({});
  assert.equal(ticket.found, false);
  assert.equal(ticket.reason, 'ticket_key_required');
  assert.equal(ticket.ticket, undefined);
});

test('an installed problem page without an id lists saved investigations', async () => {
  const problemStore = createMemoryProblemStore();
  await problemStore.save({
    id: 'PRB-SD-1',
    summary: 'Payment API timeout',
    status: 'Investigation',
    tickets: ['SD-1'],
    evidence: [],
    hypotheses: [],
    knowledge: [],
  });
  const handlers = createReadHandlers({ problemStore });
  const page = await handlers.getProblemResolution({
    context: { installation: installed },
    payload: {},
  });

  assert.equal(page.found, false);
  assert.equal(page.reason, 'problem_id_required');
  assert.deepEqual(page.problems, [
    { id: 'PRB-SD-1', summary: 'Payment API timeout', status: 'Investigation' },
  ]);
  assert.equal(JSON.stringify(page).includes('PRB-00128'), false);
});

test('deleting a saved investigation removes it from the problem directory', async () => {
  const problemStore = createMemoryProblemStore();
  await problemStore.save({
    id: 'PRB-ITS-6267',
    summary: '订单API 504',
    status: 'Investigation',
    tickets: ['ITS-6267'],
    evidence: [],
    hypotheses: [],
    knowledge: [],
  });
  await problemStore.save({
    id: 'PRB-CFS-4',
    summary: 'Cloudflare HTTP 500',
    status: 'Investigation',
    tickets: ['CFS-4'],
    evidence: [],
    hypotheses: [],
    knowledge: [],
  });
  const objectStore = createMemoryObjectStore();
  await objectStore.put('csi-index-vector-PRB-ITS-6267', '{}');
  const handlers = createReadHandlers({ problemStore, objectStore });
  const deleted = await handlers.deleteProblem({
    context: { installation: installed, access: { 'jsm.queue': true } },
    payload: { problemId: 'PRB-ITS-6267' },
  });
  const page = await handlers.getProblemResolution({
    context: { installation: installed, access: { 'jsm.queue': true } },
    payload: {},
  });

  assert.equal(deleted.deleted, true);
  assert.equal(await problemStore.read('PRB-ITS-6267'), null);
  assert.equal(await objectStore.get('csi-index-vector-PRB-ITS-6267'), undefined);
  assert.deepEqual(page.problems.map((item) => item.id), ['PRB-CFS-4']);
});

test('resolver entry does not invent a problem when the site is not installed', async () => {
  const result = await handler({
    call: { functionKey: 'getProblemResolution', payload: { problemId: 'PRB-00128' } },
    context: {},
  });

  assert.equal(result.found, false);
  assert.equal(result.problem, undefined);
  assert.deepEqual(result.source, { kind: 'unavailable', reason: 'jsm_not_connected' });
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

async function savedProjects(objectStore = createMemoryObjectStore(), projectKeys = ['SD']) {
  await objectStore.put(
    'csi/governance.json',
    JSON.stringify({ retentionDays: 0, maxSearches: 32, projectKeys }),
  );
  return objectStore;
}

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
  const queries = [];
  return {
    calls: () => calls,
    queries: () => queries,
    count: async (jql) => {
      calls += 1;
      queries.push(jql);
      if (jql.includes('breached')) return sla;
      if (jql.includes('priority')) return high;
      if (jql.includes('assignee')) return unassigned;
      return open;
    },
    search: async (jql) => {
      calls += 1;
      queries.push(jql);
      return issues;
    },
  };
}

test('workspace without an installation stays empty and does not call jsm', async () => {
  const jsm = counted(() => ({ metrics: [{ key: 'open', value: 3 }] }));
  const handlers = createReadHandlers({
    now: fixedNow,
    jsm,
  });

  const workspace = await handlers.getServiceWorkspace();

  assert.equal(jsm.calls(), 0);
  assert.deepEqual(workspace.metrics, []);
  assert.deepEqual(workspace.tickets, []);
  assert.deepEqual(workspace.source, { kind: 'unavailable', reason: 'jsm_not_connected' });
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
    now: fixedNow,
    jira,
  });

  const workspace = await handlers.getServiceWorkspace({
    context: { installation: installed, access: { 'jsm.queue': false } },
  });

  assert.equal(jira.calls(), 0);
  assert.deepEqual(workspace.source, { kind: 'unavailable', reason: 'permission_denied' });
  assert.equal(workspace.audit[0].outcome, 'denied');
  assert.equal(workspace.audit[0].reason, 'permission_denied');
});

test('an unauthorized workspace ignores invented queue figures', async () => {
  const handlers = createReadHandlers({
    now: fixedNow,
  });

  const workspace = await handlers.getServiceWorkspace();

  assert.deepEqual(workspace.metrics, []);
  assert.deepEqual(workspace.source, { kind: 'unavailable', reason: 'jsm_not_connected' });
  assert.equal(workspace.audit[0].outcome, 'denied');
});

test('an installed workspace does not pull tickets until projects are saved', async () => {
  const jira = countedQueue({ open: 3, high: 1, unassigned: 0, sla: 2 });
  const handlers = createReadHandlers({
    now: fixedNow,
    jira,
    objectStore: createMemoryObjectStore(),
  });

  const workspace = await handlers.getServiceWorkspace({
    context: { installation: installed },
  });

  assert.equal(jira.calls(), 0);
  assert.deepEqual(workspace, emptyWorkspace('projects_not_configured'));
});

test('an installation reads the jsm queue and records the allow', async () => {
  const jira = countedQueue({ open: 3, high: 1, unassigned: 0, sla: 2 });
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container should not supply an authorized queue');
    },
    now: fixedNow,
    jira,
    objectStore: await savedProjects(createMemoryObjectStore(), ['ITS']),
  });

  const workspace = await handlers.getServiceWorkspace({
    context: { installation: installed },
  });

  assert.ok(jira.calls() > 0);
  assert.equal(jira.queries().every((jql) => jql.includes('project = ITS')), true);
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

test('workspace queue stays inside the saved jira projects', async () => {
  const objectStore = createMemoryObjectStore();
  const queries = [];
  const handlers = createReadHandlers({
    now: fixedNow,
    objectStore,
    jira: {
      count: async (jql) => {
        queries.push(jql);
        return 1;
      },
      search: async (jql) => {
        queries.push(jql);
        return [{ key: 'ITO-1', summary: 'Ops', priority: 'Medium', status: 'Open' }];
      },
    },
  });
  const context = { installation: installed };
  await handlers.setGovernance({ context, payload: { projectKeys: ['ITO'] } });
  const workspace = await handlers.getServiceWorkspace({ context });
  assert.equal(queries.length > 0, true);
  assert.equal(queries.every((jql) => jql.includes('project = ITO')), true);
  assert.equal(queries.some((jql) => /projectType = service_desk|project = ITS/.test(jql)), false);
  assert.equal(workspace.tickets[0].key, 'ITO-1');
});

test('workspace follows the jira continuation until the queue is complete', async () => {
  const seen = [];
  const handlers = createReadHandlers({
    now: fixedNow,
    objectStore: await savedProjects(),
    jira: {
      count: async () => 80,
      searchPage: async (_jql, options) => {
        seen.push(options);
        if (!options.nextPageToken) {
          return {
            issues: [{ key: 'SD-1', summary: 'First', priority: 'High', status: 'Open' }],
            nextPageToken: 'cursor-2',
            isLast: false,
          };
        }
        return {
          issues: [{ key: 'SD-21', summary: 'Later', priority: 'Medium', status: 'Open' }],
          nextPageToken: null,
          isLast: true,
        };
      },
    },
  });

  const workspace = await handlers.getServiceWorkspace({
    context: { installation: installed },
  });

  assert.equal(seen[0].maxResults, 5000);
  assert.equal(seen[1].nextPageToken, 'cursor-2');
  assert.deepEqual(workspace.tickets.map((ticket) => ticket.key), ['SD-1', 'SD-21']);
  assert.equal(workspace.source.kind, 'jsm');
});

test('an authorized queue failure is not replaced by sample data', async () => {
  const handlers = createReadHandlers({
    now: fixedNow,
    objectStore: await savedProjects(),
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
    problemStore,
    objectStore: await savedProjects(),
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
    problemStore: createMemoryProblemStore(),
    objectStore: await savedProjects(),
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
  assert.equal(named.customer.sla[0].count, 1);
  assert.equal(named.customer.trends.find((item) => item.key === 'open').count, 1);
});

test('customer sla counts only that customer tickets that breached resolution time', async () => {
  const handlers = createReadHandlers({
    problemStore: createMemoryProblemStore(),
    objectStore: await savedProjects(),
    jira: {
      async count() {
        return 2;
      },
      async search(jql) {
        if (String(jql).includes('breached')) {
          return [{ key: 'SD-1' }, { key: 'SD-9' }];
        }
        return [
          {
            key: 'SD-1',
            summary: 'Timeout',
            priority: 'High',
            project: 'Support',
            organization: { id: 'org-1', name: 'Northwind' },
          },
          {
            key: 'SD-2',
            summary: 'Login',
            priority: 'Low',
            project: 'Support',
            organization: { id: 'org-1', name: 'Northwind' },
          },
        ];
      },
    },
  });
  const customer = await handlers.getCustomer360({
    context: { installation: installed },
    payload: { customerId: 'org-1' },
  });
  const report = await handlers.getManagementReport({ context: { installation: installed } });
  assert.equal(customer.customer.sla[0].count, 1);
  assert.equal(customer.customer.trends.find((item) => item.key === 'open').count, 2);
  assert.equal(report.trends.find((item) => item.key === 'open').count, 2);
});

test('an installation reads the ticket, similar tickets, and confluence without a conclusion', async () => {
  const searches = [];
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container should not supply an installed ticket');
    },
    now: fixedNow,
    objectStore: await savedProjects(),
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
        if (String(jql).includes('issuetype in')) {
          return [];
        }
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
  assert.match(searches[0], /project = SD/);
  assert.match(searches[0], /key != SD-9/);
  assert.equal(searches.some((query) => String(query).includes('type = page')), true);
  assert.deepEqual(
    result.audit.map((entry) => entry.action),
    ['read_ticket', 'read_similar_tickets', 'read_bugs', 'read_incidents', 'read_confluence'],
  );
  assert.equal(result.audit.every((entry) => entry.outcome === 'allowed'), true);
  assert.equal(result.ticket.slaRisk.prediction, false);
  assert.equal(result.ticket.slaRisk.level, 'watch');
});

test('ticket intelligence keeps comments and a rule-based sla risk', async () => {
  const handlers = createReadHandlers({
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
      search: async () => [],
      confluence: async () => [],
      comments: async () => [{ id: '1', author: 'Ada', body: 'Still failing' }],
      sla: async () => ({ breached: true, remainingMillis: 0 }),
    },
  });
  const result = await handlers.getTicketIntelligence({
    payload: { ticketKey: 'SD-9' },
    context: { installation: installed },
  });
  assert.equal(result.ticket.comments[0].body, 'Still failing');
  assert.equal(result.ticket.slaRisk.level, 'breached');
  assert.equal(result.ticket.slaRisk.basis, 'ticket.slaRuleBasis');
  assert.equal(JSON.stringify(result.ticket.slaRisk).includes('probability'), false);
});

test('ticket intelligence skips similar and incident search until projects are saved', async () => {
  const searches = [];
  const handlers = createReadHandlers({
    now: fixedNow,
    objectStore: createMemoryObjectStore(),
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
        return [{ key: 'SD-2', summary: 'Earlier timeout' }];
      },
      confluence: async () => [],
    },
  });

  const result = await handlers.getTicketIntelligence({
    payload: { ticketKey: 'SD-9' },
    context: { installation: installed },
  });

  assert.equal(result.found, true);
  assert.equal(searches.some((query) => String(query).includes('key != SD-9')), false);
  assert.equal(searches.some((query) => String(query).includes('[System] Incident')), false);
  assert.equal(result.ticket.evidence.some((item) => item.title === 'ticket.similarTickets'), false);
});

test('ticket intelligence shows bugs, incidents, knowledge, organization, and the linked problem', async () => {
  const problemStore = createMemoryProblemStore();
  const linked = openProblem(null, {
    problemId: 'PRB-ITS-6267',
    ticketKey: 'ITS-6267',
    summary: '订单API 升级到 3.2.1 后，订单提交出现 504，订单失败',
  });
  linked.tickets = ['ITS-6267', 'ITS-6268'];
  await problemStore.save(linked);
  const searches = [];
  const handlers = createReadHandlers({
    now: fixedNow,
    problemStore,
    objectStore: await savedProjects(createMemoryObjectStore(), ['ITS']),
    jira: {
      issue: async () => ({
        key: 'ITS-6268',
        summary: '订单API 升级到 3.2.1 后，Contoso 订单提交返回 504',
        description: 'Contoso 在 3.2.1 上提交订单返回 HTTP 504。',
        project: 'IT Support',
        status: 'Waiting for support',
        issueType: '[System] Incident',
        organization: { id: '5', name: 'Contoso' },
      }),
      search: async (jql) => {
        searches.push(jql);
        if (String(jql).includes('issuetype in (Bug, 缺陷)')) {
          return [{ key: 'PLAT-33510', summary: '订单 API 504' }];
        }
        if (String(jql).includes('issuetype in (Incident, "[System] Incident")')) {
          return [{ key: 'ITS-6265', summary: '历史 504 事件' }];
        }
        return [{ key: 'ITS-6267', summary: 'Northwind 订单 504' }];
      },
      confluence: async (cql) => {
        searches.push(cql);
        return [{ id: '5603329', title: '订单 API 504 排查' }];
      },
    },
  });

  const result = await handlers.getTicketIntelligence({
    payload: { ticketKey: 'ITS-6268' },
    context: { installation: installed },
  });

  assert.equal(result.ticket.problemId, 'PRB-ITS-6267');
  assert.equal(
    result.ticket.context.some((item) => item.label === 'field.organization' && item.value === 'Contoso'),
    true,
  );
  assert.deepEqual(
    result.ticket.evidence.map((item) => item.title),
    ['ticket.similarTickets', 'ticket.bugs', 'ticket.incidents', 'ticket.confluencePages'],
  );
  assert.match(result.ticket.evidence[1].detail, /PLAT-33510/);
  assert.match(result.ticket.evidence[2].detail, /ITS-6265/);
  assert.equal(searches.some((query) => query.includes('issuetype in (Bug, 缺陷)')), true);
  assert.equal(searches.some((query) => query.includes('[System] Incident')), true);
});

test('ticket intelligence offers the matching open problem and does not invent a new one', async () => {
  const problemStore = createMemoryProblemStore();
  await problemStore.save(
    openProblem(null, {
      problemId: 'PRB-ITS-6267',
      ticketKey: 'ITS-6267',
      summary: '订单API 升级到 3.2.1 后，订单提交出现 504，订单失败',
      description: 'Northwind 在 3.2.1 上提交订单返回 HTTP 504。',
    }),
  );
  const handlers = createReadHandlers({
    now: fixedNow,
    problemStore,
    jira: {
      issue: async () => ({
        key: 'ITS-6268',
        summary: '订单API 升级到 3.2.1 后，Contoso 订单提交返回 504',
        description: 'Contoso 在 3.2.1 上提交订单返回 HTTP 504。',
        project: 'IT Support',
        status: 'Waiting for support',
        issueType: '[System] Incident',
        organization: { id: '5', name: 'Contoso' },
      }),
      search: async () => [],
      confluence: async () => [],
    },
  });

  const result = await handlers.getTicketIntelligence({
    payload: { ticketKey: 'ITS-6268' },
    context: { installation: installed },
  });

  assert.equal(result.ticket.problemId, undefined);
  assert.equal(result.ticket.candidateProblemId, 'PRB-ITS-6267');
});

test('a forbidden ticket is not replaced by the sample analysis', async () => {
  const handlers = createReadHandlers({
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
  const timeline = await handlers.getProblemTimeline({ context, payload: { problemId: 'PRB-7' } });
  assert.equal(timeline.found, true);
  assert.equal(timeline.timeline.length, loaded.problem.audit.length);
  assert.equal(timeline.timeline[0].action, loaded.problem.audit[0].action);
});

test('a failed solution keeps the hypothesis unconfirmed and resumes the investigation', async () => {
  const problemStore = createMemoryProblemStore();
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the investigation record');
    },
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
      risk: 'Raising the limit can increase latency',
      executor: 'engineering',
      rollback: 'Restore the previous limit',
    },
  });
  const failed = await handlers.recordProblemValidation({
    context,
    payload: { problemId, planId: 'PLN-0001', result: 'Failed', method: 'test_result' },
  });
  const loaded = await handlers.getProblemResolution({ context, payload: { problemId } });

  assert.equal(loaded.problem.status, 'AwaitingInformation');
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
  assert.equal(loaded.problem.status, 'InResolution');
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
  assert.equal(denied.source.kind, 'unavailable');
  assert.equal(denied.hits.length, 0);
  assert.equal(denied.indexes.find((item) => item.kind === 'vector').connected, false);
});

test('opening a problem writes the vector and graph indexes', async () => {
  const objectStore = createMemoryObjectStore();
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the investigation record');
    },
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
  const objectStore = await savedProjects();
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
  assert.equal(sample.source.kind, 'unavailable');
  assert.deepEqual(sample.clusters, []);
  assert.deepEqual(sample.indexes, []);
  assert.equal(JSON.stringify(sample).includes('JSM-1024'), false);
  assert.equal(puts, 2);
});

test('incident intelligence stays sample when the queue cannot be read', async () => {
  const objectStore = await savedProjects();
  let puts = 0;
  objectStore.put = async () => {
    puts += 1;
  };
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the incident record');
    },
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

test('the sidebar lists the workspace pages', async () => {
  const app = await readFile(path.join(root, 'frontend', 'index.jsx'), 'utf8');
  const nav = app.slice(app.indexOf('const NAV_ITEMS'), app.indexOf('const shellStyles'));
  assert.match(nav, /\/service-workspace/);
  assert.match(nav, /\/customer-360/);
  assert.match(nav, /\/ticket-intelligence/);
  assert.match(nav, /\/problem-resolution/);
  assert.match(nav, /\/knowledge-base/);
  assert.match(nav, /\/admin/);
  assert.doesNotMatch(nav, /\/incident-intelligence|\/analytics-reports|\/agent-workspace/);
});

test('admin page selects jira projects instead of typing keys', async () => {
  const source = await readFile(path.join(root, 'frontend', 'AdminConsole.jsx'), 'utf8');
  assert.match(source, /CheckboxGroup/);
  assert.match(source, /data\.projects/);
  assert.doesNotMatch(source, /setProjectKeys/);
});

test('ticket and problem pages list real records when opened without an id', async () => {
  const ticket = await readFile(path.join(root, 'frontend', 'TicketIntelligence.jsx'), 'utf8');
  const problem = await readFile(path.join(root, 'frontend', 'ProblemResolution.jsx'), 'utf8');
  assert.match(ticket, /if \(!ticketKey\)/);
  assert.match(ticket, /getServiceWorkspace/);
  assert.match(ticket, /\/ticket-intelligence\/\$\{encodeURIComponent\(ticket\.key\)\}/);
  assert.match(problem, /problem\.directory/);
  assert.match(problem, /\/problem-resolution\/\$\{encodeURIComponent\(item\.id\)\}/);
});

test('incident page calls its resolver', async () => {
  const page = await readFile(path.join(root, 'frontend', 'IncidentIntelligence.jsx'), 'utf8');
  const app = await readFile(path.join(root, 'frontend', 'index.jsx'), 'utf8');
  assert.match(page, /getIncidentIntelligence/);
  assert.match(page, /incident\.clusterGroup/);
  assert.match(page, /cluster\.terms/);
  assert.match(page, /incident\.selfLink/);
  assert.match(page, /incident\.componentsNote/);
  assert.match(app, /path === '\/incident-intelligence'/);
  assert.match(app, /<IncidentIntelligence \/>/);
});

test('an uninstalled site does not write a problem', async () => {
  let writes = 0;
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the investigation record');
    },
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

test('workspace page explains a missing site instead of showing sample figures', async () => {
  const source = await readFile(path.join(root, 'frontend', 'ServiceWorkspace.jsx'), 'utf8');
  assert.match(source, /source\?\.kind === 'unavailable'/);
  assert.match(source, /workspace\.blockedTitle/);
  assert.match(source, /projects_not_configured/);
  assert.match(source, /navigate\('\/admin'\)/);
  assert.doesNotMatch(source, /JSM-1024/);
});

test('workspace blocked notice is translated', async () => {
  for (const locale of ['en-US.json', 'zh-CN.json']) {
    const messages = JSON.parse(await readFile(path.join(root, '..', 'locales', locale), 'utf8'));
    assert.equal(typeof messages.workspace.blockedTitle, 'string');
    assert.equal(typeof messages.workspace.blocked.jsm_not_connected, 'string');
    assert.equal(typeof messages.workspace.blocked.permission_denied, 'string');
    assert.equal(typeof messages.workspace.blocked.projects_not_configured, 'string');
    assert.equal(typeof messages.workspace.openAdmin, 'string');
    assert.equal(typeof messages.nav.admin, 'string');
    assert.equal(typeof messages.admin.projects, 'string');
    assert.equal(typeof messages.workspace.connected, 'string');
    assert.equal(typeof messages.workspace.notConnected, 'string');
    assert.equal(typeof messages.incident.notRootCause, 'string');
    assert.equal(typeof messages.incident.sample.jsm_not_connected, 'string');
    assert.equal(typeof messages.incident.customerUnknown, 'string');
    assert.equal(typeof messages.problem.relation.similarity, 'string');
    assert.equal(typeof messages.problem.relation.dependency, 'string');
    assert.equal(typeof messages.problem.relation.affected_by, 'string');
    assert.equal(typeof messages.problem.validationNeedsReview, 'string');
    assert.equal(typeof messages['Requires Human Review'], 'string');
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
  assert.match(manifest, /jiraServiceManagement:queuePage:/);
  assert.match(manifest, /customerServiceManagement:queuePage:/);
  assert.match(manifest, /rovo:agent:/);
  assert.match(manifest, /actionVerb: GET/);
  assert.match(manifest, /index.rovoReadTicket/);
  assert.match(manifest, /index.rovoReadProblem/);
  assert.match(manifest, /index.rovoSearchWiki/);
  assert.match(manifest, /read:jira-work/);
  assert.match(manifest, /write:jira-work/);
  assert.match(manifest, /search:confluence/);
  assert.match(manifest, /read:confluence-content\.all/);
  assert.match(manifest, /read:page:confluence/);
  assert.match(manifest, /address: api\.cloudflare\.com/);
  assert.match(manifest, /address: generativelanguage\.googleapis\.com/);
  assert.match(manifest, /write:confluence-content/);
  assert.match(manifest, /write:page:confluence/);
  assert.match(manifest, /read:space:confluence/);
  assert.match(manifest, /key: knowledge-lint/);
  assert.match(manifest, /index.onKnowledgeLint/);
  assert.doesNotMatch(manifest, /key: knowledge-compile/);
  assert.match(manifest, /queue: wiki-ingest/);
  assert.match(manifest, /index.onWikiIngest/);
  assert.match(manifest, /timeoutSeconds: 900/);
  assert.match(manifest, /confluence:globalPage:/);
  assert.match(manifest, /sql:/);
  assert.match(manifest, /engine: mysql/);
  assert.match(manifest, /objectStore:/);
  assert.match(manifest, /storageClass: standard/);
  assert.match(manifest, /write:servicedesk-request/);
  assert.doesNotMatch(manifest, /:(repository|pullrequest|pipeline):bitbucket/);
  assert.match(manifest, /bitbucket:\s+required: false/);
  assert.match(manifest, /avi:jira:created:issue/);
  assert.match(manifest, /index.onIssueCreated/);
  assert.match(manifest, /avi:confluence:updated:page/);
  assert.match(manifest, /avi:confluence:trashed:page/);
  assert.match(manifest, /avi:confluence:deleted:page/);
  assert.match(manifest, /avi:confluence:restored:page/);
  assert.match(manifest, /read:confluence-content\.summary/);
  assert.match(manifest, /index.onConfluencePageEvent/);
});

test('a confluence event for a page that is not in the library is ignored', async () => {
  const objectStore = createMemoryObjectStore();
  let pageCalls = 0;
  const result = await handleConfluencePageEvent({
    event: {
      eventType: 'avi:confluence:updated:page',
      content: { id: '5603329' },
    },
    context: { installation: installed },
    objectStore,
    jira: {
      confluencePage: async () => {
        pageCalls += 1;
        return { id: '5603329', title: '手册', text: '新正文', url: '/wiki/5603329' };
      },
    },
  });
  assert.equal(result.ignored, true);
  assert.equal(pageCalls, 0);
  assert.equal(await objectStore.get('csi-wiki-corpus'), undefined);
});

test('a bug is not created when a similar bug already exists', async () => {
  const problemStore = createMemoryProblemStore();
  let created = 0;
  const handlers = createReadHandlers({
    invokeService: async () => {
      throw new Error('container is not the investigation record');
    },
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
      risk: 'Raising the limit can increase latency',
      executor: 'engineering',
      rollback: 'Restore the previous limit',
    },
  });
  await handlers.recordProblemValidation({
    context,
    payload: { problemId, planId: 'PLN-0001', result: 'Passed', method: 'support_confirmation' },
  });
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

  assert.equal(reviewed.problem.hypotheses[0].status, 'Supported');
  assert.equal(confirmed.problem.hypotheses[0].status, 'Confirmed');
  assert.equal(confirmed.problem.hypotheses[0].confirmer, 'Ada');
  assert.equal(confirmed.problem.status, 'Resolved');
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
  assert.equal(view.updates.some((item) => item.pageId === 'sources/confluence-99'), false);
  assert.equal(view.updates.some((item) => item.pageId === 'claims/PRB-7/EV-1'), true);
  assert.equal(view.trigger, 'manual');
  assert.equal(stored.raw.some((item) => item.id === 'confluence-99'), false);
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
  const wikiIndex = createMemoryWikiIndex();
  const handlers = createReadHandlers({
    problemStore,
    objectStore,
    wikiIndex,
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
  assert.equal((await wikiIndex.zeroInbound()).some((pageId) => pageId.startsWith('syntheses/query-')), true);
  const refused = await handlers.writeBackKnowledge({ context, payload: { text: '没有来源。' } });
  assert.equal(refused.writeBackAccepted, false);
});

test('manual compile keeps saved investigations, and a chosen confluence page can be fetched then hidden', async () => {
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
  let issueCalls = 0;
  let listCalls = 0;
  let pageCalls = 0;
  const handlers = createReadHandlers({
    problemStore,
    objectStore,
    enqueueIngest: async () => {},
    jira: {
      issueDocuments: async () => {
        issueCalls += 1;
        return [{ key: 'SD-9', summary: '升级超时', description: 'HTTP 504', project: 'Support' }];
      },
      search: async () => [],
      confluence: async (cql) => (String(cql).includes('id in') ? [] : []),
      confluenceSearch: async (cql, options) => {
        listCalls += 1;
        assert.match(cql, /title ~ "超时"/);
        assert.equal(options.limit, 25);
        assert.equal(options.start, 0);
        return {
          pages: [
            { id: '99', title: '超时排查', url: '/wiki/99', excerpt: '连接池' },
            { id: '100', title: '另一篇超时', url: '/wiki/100' },
          ],
          start: 0,
          limit: 25,
          total: 2,
          hasMore: false,
        };
      },
      confluencePage: async (id) => {
        pageCalls += 1;
        assert.equal(id, '99');
        return { id: '99', title: '超时排查', text: '连接池耗尽后出现 HTTP 504。', url: '/wiki/99' };
      },
    },
  });
  const context = { installation: installed };
  const compiled = await handlers.compileKnowledge({ context });
  const listed = await handlers.previewConfluence({ context, payload: { query: '超时' } });
  const fetched = await handlers.fetchConfluencePage({ context, payload: { id: '99' } });
  await handlers.addSavedKnowledge({ context });
  await ingestQueuedKnowledge({ context, problemStore, objectStore });
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));
  const hidden = await handlers.getKnowledgeIntelligence({
    context: { installation: installed, access: { 'jsm.queue': true } },
  });

  assert.equal(issueCalls, 0);
  assert.equal(listCalls, 1);
  assert.equal(pageCalls, 1);
  assert.equal(compiled.updates.some((item) => item.pageId === 'sources/SD-9'), false);
  assert.equal(compiled.updates.some((item) => item.pageId === 'sources/pr-PR-9'), true);
  assert.equal(compiled.engine.bitbucket, 'recorded_evidence');
  assert.equal(listed.confluenceCandidates.map((page) => page.id).join(','), '99,100');
  assert.equal(listed.confluenceList.total, 2);
  assert.equal(listed.confluenceList.hasMore, false);
  assert.equal(fetched.savedDocuments.find((item) => item.id === 'confluence-99').status, 'saved');
  assert.match(fetched.savedDocuments.find((item) => item.id === 'confluence-99').objectKey, /^knowledge-base\/raw\/confluence-99\.md$/);
  assert.match(stored.raw.find((item) => item.id === 'confluence-99').text, /连接池耗尽/);
  assert.equal(stored.raw.some((item) => item.id === 'confluence-100'), false);
  assert.equal(hidden.updates.some((item) => item.pageId === 'sources/confluence-99'), false);
  assert.equal(hidden.updates.some((item) => item.pageId === 'syntheses/PRB-7'), true);
});

test('an uploaded source is compiled, and the daily lint does not compile again', async () => {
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
    problemStore,
    objectStore,
    now: () => '2026-12-17T01:00:00.000Z',
    enqueueIngest: async () => {},
    jira: {
      confluence: async () => [{ id: '99', title: '超时排查', url: '/wiki/99' }],
      confluencePage: async () => ({ id: '99', title: '超时排查', text: '连接池耗尽后出现 HTTP 504。', url: '/wiki/99' }),
    },
  });
  const context = { installation: installed };
  const compiled = await handlers.compileKnowledge({ context });
  await handlers.fetchConfluencePage({ context, payload: { id: '99' } });
  const uploaded = await handlers.submitKnowledgeSource({
    context,
    payload: { title: '现场记录', text: '池超时需要扩容' },
  });
  const savedCorpus = JSON.parse(await objectStore.get('csi-wiki-corpus'));
  assert.equal(savedCorpus.compiledAt, compiled.compiledAt);
  assert.equal(savedCorpus.raw.some((item) => item.source === 'upload'), false);
  assert.equal(savedCorpus.raw.some((item) => item.id === 'confluence-99'), false);
  await handlers.addSavedKnowledge({ context });
  await ingestQueuedKnowledge({
    context,
    problemStore,
    objectStore,
    now: () => '2026-12-17T01:00:00.000Z',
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
  const scheduled = await runScheduledLint({
    context,
    objectStore,
    now: () => '2026-12-17T02:00:00.000Z',
  });
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));

  assert.equal(uploaded.ingestPending, false);
  assert.equal(uploaded.savedDocuments.find((item) => item.title === '现场记录').status, 'saved');
  assert.match(uploaded.savedDocuments.find((item) => item.title === '现场记录').objectKey, /^knowledge-base\/raw\/.+\.md$/);
  assert.match(await objectStore.get(uploaded.savedDocuments.find((item) => item.title === '现场记录').objectKey), /池超时需要扩容/);
  assert.match(uploaded.savedDocuments.find((item) => item.title === '现场记录').excerpt, /池超时需要扩容/);
  assert.equal(uploaded.lintSchedule.hour, 2);
  assert.equal(scheduled.ran, true);
  assert.equal(stored.trigger, 'upload');
  assert.equal(stored.raw.some((item) => item.id === 'confluence-99'), true);
  assert.match(stored.raw.find((item) => item.id === 'PRB-7').text, /升级到 3.2.1/);
  assert.equal(stored.raw.some((item) => item.source === 'upload'), true);
});

test('semantic lint stays off the compile, and the daily run follows the selected UTC hour', async () => {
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
  let audits = 0;
  const model = {
    async audit() {
      audits += 1;
      return { findings: [{ kind: 'overlap', pageIds: ['sources/PRB-7'], note: '两页都在说超时。' }] };
    },
  };
  const context = { installation: installed };
  const handlers = createReadHandlers({
    problemStore,
    objectStore,
    model,
    now: () => '2026-12-17T10:00:00.000Z',
  });
  const compiled = await handlers.compileKnowledge({ context });
  const compiledAt = compiled.compiledAt;

  assert.equal(audits, 0);
  assert.equal(compiled.engine.lint.findings.length, 0);
  assert.equal(compiled.lintSchedule.hour, 2);
  assert.equal(compiled.lintSchedule.lastAt, null);

  const tooEarly = await runScheduledLint({
    context,
    objectStore,
    model,
    now: () => '2026-12-17T01:00:00.000Z',
  });
  const onTime = await runScheduledLint({
    context,
    objectStore,
    model,
    now: () => '2026-12-17T02:00:00.000Z',
  });
  const again = await runScheduledLint({
    context,
    objectStore,
    model,
    now: () => '2026-12-17T02:30:00.000Z',
  });
  const manual = await handlers.lintKnowledge({ context });
  const rejected = await handlers.setKnowledgeLintHour({ context, payload: { hour: 25 } });
  const moved = await handlers.setKnowledgeLintHour({ context, payload: { hour: 1 } });
  const nextDay = await runScheduledLint({
    context,
    objectStore,
    model,
    now: () => '2026-12-18T01:00:00.000Z',
  });
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));

  assert.equal(tooEarly.ran, false);
  assert.equal(onTime.ran, true);
  assert.equal(again.ran, false);
  assert.equal(manual.engine.lint.findings[0].note, '两页都在说超时。');
  assert.equal(manual.lintSchedule.lastTrigger, 'manual');
  assert.equal(manual.compiledAt, compiledAt);
  assert.equal(stored.compiledAt, compiledAt);
  assert.equal(stored.trigger, 'manual');
  assert.equal(rejected.lintHourRejected, true);
  assert.equal(rejected.lintSchedule.hour, 2);
  assert.equal(moved.lintSchedule.hour, 1);
  assert.equal(nextDay.ran, true);
  assert.equal(audits, 3);
});

test('compile leaves saved leftover uploads out and still compiles processing sources', async () => {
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
  await objectStore.put(
    'csi-wiki-uploads',
    JSON.stringify({
      generation: 'leftover',
      documents: [
        {
          id: 'upload-leftover',
          source: 'text',
          title: '先前留下的测试文档',
          text: '这是测试残留，不应进入本次编译',
          locator: 'text:leftover',
          status: 'saved',
        },
        {
          id: 'upload-unstamped',
          source: 'text',
          title: '没有状态的遗留测试文档',
          text: '旧上传没有状态，也不应进入本次编译',
          locator: 'text:unstamped',
        },
        {
          id: 'upload-ready',
          source: 'text',
          title: '订单 API 504 排查',
          text: '先核对 3.2.1 的连接池',
          locator: 'text:ready',
          status: 'processing',
        },
      ],
    }),
  );
  const handlers = createReadHandlers({
    problemStore,
    objectStore,
    now: () => '2026-12-19T05:00:00.000Z',
  });

  await handlers.compileKnowledge({ context: { installation: installed } });
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));

  assert.equal(stored.raw.some((item) => item.id === 'PRB-7'), true);
  assert.equal(stored.raw.some((item) => item.id === 'upload-ready'), true);
  assert.equal(stored.raw.some((item) => item.id === 'upload-leftover'), false);
  assert.equal(stored.raw.some((item) => item.id === 'upload-unstamped'), false);
});

test('a compile keeps an upload that arrives after the first read', async () => {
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
  const late = {
    id: 'upload-late',
    source: 'upload',
    title: '迟到的现场记录',
    text: '定时任务开始后才保存的原文',
    locator: 'upload:late',
    status: 'processing',
  };
  let reads = 0;
  const originalGet = objectStore.get.bind(objectStore);
  objectStore.get = async (key) => {
    if (key === 'csi-wiki-uploads') {
      reads += 1;
      if (reads >= 3) {
        return JSON.stringify({ generation: 'late', documents: [late] });
      }
      return undefined;
    }
    return originalGet(key);
  };

  const handlers = createReadHandlers({
    problemStore,
    objectStore,
    now: () => '2026-12-17T02:00:00.000Z',
  });
  const scheduled = await handlers.compileKnowledge({ context: { installation: installed } });
  const stored = JSON.parse(await originalGet('csi-wiki-corpus'));

  assert.equal(stored.raw.some((item) => item.id === 'upload-late'), true);
  assert.equal(stored.raw.some((item) => item.id === 'PRB-7'), true);
  assert.match(scheduled.rawDocuments.find((item) => item.title === '迟到的现场记录').excerpt, /定时任务开始后才保存/);
});

test('an upload overwritten by another writer is merged back into the list and the corpus', async () => {
  const objectStore = createMemoryObjectStore();
  const handlers = createReadHandlers({
    objectStore,
    now: () => '2026-12-17T01:00:00.000Z',
    enqueueIngest: async () => {},
    jira: { confluence: async () => [] },
  });
  const originalPut = objectStore.put.bind(objectStore);
  let interfered = false;
  objectStore.put = async (key, body, contentType) => {
    await originalPut(key, body, contentType);
    if (!interfered && key === 'csi-wiki-uploads') {
      interfered = true;
      await originalPut(
        key,
        JSON.stringify({
          generation: 'other-writer',
          documents: [
            {
              id: 'upload-other',
              source: 'upload',
              title: '另一份记录',
              text: '日志超时',
              locator: 'upload:other',
            },
          ],
        }),
      );
    }
  };

  const uploaded = await handlers.submitKnowledgeSource({
    context: { installation: installed },
    payload: { title: '现场记录', text: '池超时需要扩容' },
  });
  const saved = JSON.parse(await objectStore.get('csi-wiki-uploads'));
  await handlers.addSavedKnowledge({ context: { installation: installed } });
  await ingestQueuedKnowledge({
    context: { installation: installed },
    objectStore,
    now: () => '2026-12-17T01:00:00.000Z',
  });
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));

  assert.equal(interfered, true);
  assert.equal(saved.documents.some((item) => item.title === '现场记录'), true);
  assert.equal(saved.documents.some((item) => item.id === 'upload-other'), true);
  assert.equal(stored.raw.some((item) => item.title === '现场记录'), true);
  assert.equal(stored.raw.some((item) => item.id === 'upload-other'), true);
  assert.equal(uploaded.savedDocuments.some((item) => item.title === '另一份记录'), true);
});

test('a source stays failed when processing cannot be queued, and retry starts it again', async () => {
  const objectStore = createMemoryObjectStore();
  let queued = 0;
  const handlers = createReadHandlers({
    objectStore,
    now: () => '2026-12-17T01:00:00.000Z',
    enqueueIngest: async () => {
      queued += 1;
      if (queued === 1) {
        throw new Error('queue down');
      }
    },
  });
  const context = { installation: installed };
  const saved = await handlers.submitKnowledgeSource({
    context,
    payload: { title: '现场记录', text: '池超时需要扩容' },
  });
  const savedItem = saved.savedDocuments.find((item) => item.title === '现场记录');
  const failed = await handlers.addSavedKnowledge({ context });
  const retried = await handlers.addSavedKnowledge({ context });

  assert.equal(saved.ingestPending, false);
  assert.equal(savedItem.status, 'saved');
  assert.equal(failed.savedDocuments.find((item) => item.id === savedItem.id).status, 'failed');
  assert.equal(retried.ingestPending, true);
  assert.equal(retried.savedDocuments.find((item) => item.id === savedItem.id).status, 'processing');
  assert.equal(queued, 2);
});

test('choosing a file does not submit it', async () => {
  const source = await readFile(path.join(root, 'frontend', 'KnowledgeIntelligence.jsx'), 'utf8');
  const picker = source.slice(source.indexOf('<FilePicker'), source.indexOf('/>', source.indexOf('<FilePicker')) + 2);
  assert.match(source, /setSelectedFile/);
  assert.match(source, /addSavedKnowledge/);
  assert.match(source, /previewConfluence/);
  assert.match(source, /fetchConfluencePage/);
  assert.match(source, /deleteKnowledgeSource/);
  assert.match(source, /entryMode === 'upload'/);
  assert.match(source, /entryMode === 'confluence'/);
  assert.match(source, /addSavedKnowledge', \{ id: document.id \}/);
  assert.match(source, /<Tabs/);
  assert.match(source, /knowledge\.tab\.sources/);
  assert.match(source, /knowledge\.tab\.lint/);
  assert.doesNotMatch(picker, /submitKnowledgeSource/);
  assert.doesNotMatch(source, /knowledge\.savedStore/);
  assert.doesNotMatch(source, /document\.objectKey/);
});

test('text ingest body is a tall resizable editor', async () => {
  const source = await readFile(path.join(root, 'frontend', 'KnowledgeIntelligence.jsx'), 'utf8');
  const editor = source.slice(source.indexOf('name="knowledge-upload"'), source.indexOf('/>', source.indexOf('name="knowledge-upload"')) + 2);
  assert.match(source, /labelFor="knowledge-upload"/);
  assert.match(editor, /minimumRows=\{16\}/);
  assert.match(editor, /resize="vertical"/);
  assert.match(editor, /maxHeight="480px"/);
  assert.match(editor, /isMonospaced/);
  assert.doesNotMatch(editor, /label=\{text\('knowledge\.uploadBody'\)\}/);
});

test('knowledge copy talks about ingest, query, and lint', async () => {
  const zh = JSON.parse(await readFile(path.join(root, '..', 'locales', 'zh-CN.json'), 'utf8'));
  const en = JSON.parse(await readFile(path.join(root, '..', 'locales', 'en-US.json'), 'utf8'));
  const values = (value) =>
    value && typeof value === 'object' ? Object.values(value).flatMap(values) : [String(value ?? '')];
  const zhKnowledge = values(zh.knowledge).join('\n');
  const enKnowledge = values(en.knowledge).join('\n');
  assert.equal(zh.knowledge.compiled, '已导入');
  assert.equal(zh.knowledge.notCompiled, '尚未导入');
  assert.equal(zh.knowledge.pageActive, '已导入');
  assert.equal(zh.knowledge.searchTitle, '在已导入页面里搜索');
  assert.equal(zh['Pending compilation'], '待提交审核');
  assert.doesNotMatch(zhKnowledge, /编译/);
  assert.doesNotMatch(enKnowledge, /compil/i);
  assert.doesNotMatch(zh['Knowledge Compilation'], /编译/);
});

test('library page has no compile action, and lint sits on its own row', async () => {
  const source = await readFile(path.join(root, 'frontend', 'KnowledgeIntelligence.jsx'), 'utf8');
  const lint = source.slice(source.indexOf("invoke('lintKnowledge')") - 180, source.indexOf("knowledge.lintSchedule") + 40);
  assert.doesNotMatch(source, /invoke\('compileKnowledge'\)/);
  assert.doesNotMatch(source, /knowledge\.compileHint/);
  assert.doesNotMatch(source, /knowledge\.compile'/);
  assert.doesNotMatch(source, /清除非 Cloudflare/);
  assert.match(lint, /<Inline[\s\S]*knowledge\.lintNow[\s\S]*<\/Inline>/);
  assert.match(source, /labelFor="knowledge-lint-hour"/);
  assert.match(source, /inputId="knowledge-lint-hour"/);
  assert.doesNotMatch(source, /label=\{text\('knowledge\.lintHour'\)\}/);
});

test('adding one saved source leaves the other saved sources waiting', async () => {
  const objectStore = createMemoryObjectStore();
  const handlers = createReadHandlers({
    objectStore,
    now: () => '2026-12-19T06:10:00.000Z',
    enqueueIngest: async () => {},
  });
  const context = { installation: installed };
  await handlers.submitKnowledgeSource({
    context,
    payload: { title: '现场记录', text: '池超时需要扩容' },
  });
  await handlers.submitKnowledgeSource({
    context,
    payload: { title: '另一份记录', text: '先核对版本' },
  });
  const before = await handlers.getKnowledgeIntelligence({ context });
  const first = before.savedDocuments.find((item) => item.title === '现场记录');
  const second = before.savedDocuments.find((item) => item.title === '另一份记录');
  const added = await handlers.addSavedKnowledge({ context, payload: { id: first.id } });

  assert.equal(added.savedDocuments.find((item) => item.id === first.id).status, 'processing');
  assert.equal(added.savedDocuments.find((item) => item.id === second.id).status, 'saved');
});

test('deleting one compiled source keeps the rest and does not ingest it again', async () => {
  const objectStore = createMemoryObjectStore();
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
  let ingests = 0;
  const handlers = createReadHandlers({
    problemStore,
    objectStore,
    now: () => '2026-12-17T01:00:00.000Z',
    enqueueIngest: async () => {},
    model: {
      async ingest() {
        ingests += 1;
        return { revisions: [] };
      },
    },
    jira: {
      confluence: async () => [{ id: '99', title: '超时排查', url: '/wiki/99' }],
      confluencePage: async () => ({ id: '99', title: '超时排查', text: '连接池耗尽。', url: '/wiki/99' }),
    },
  });
  const context = { installation: installed };
  await handlers.submitKnowledgeSource({ context, payload: { title: '现场记录', text: '池超时需要扩容', kind: 'text' } });
  await handlers.submitKnowledgeSource({ context, payload: { title: '另一份记录', text: '日志超时', kind: 'text' } });
  await handlers.fetchConfluencePage({ context, payload: { id: '99' } });
  await handlers.addSavedKnowledge({ context });
  await ingestQueuedKnowledge({
    context,
    problemStore,
    objectStore,
    model: { async ingest() { ingests += 1; return { revisions: [] }; } },
    now: () => '2026-12-17T01:00:00.000Z',
  });
  const compiled = JSON.parse(await objectStore.get('csi-wiki-corpus'));
  const removed = compiled.raw.find((item) => item.title === '现场记录');
  const kept = compiled.raw.find((item) => item.title === '另一份记录');
  const removedKey = `knowledge-base/raw/${removed.id}.md`;
  assert.equal(ingests, 4);
  assert.equal(await objectStore.get(removedKey) === undefined, false);

  const deleted = await handlers.deleteKnowledgeSource({ context, payload: { id: removed.id } });
  assert.equal(deleted.sourceDeleted, removed.id);
  assert.equal(deleted.ingestQueued, true);
  await ingestQueuedKnowledge({
    context,
    problemStore,
    objectStore,
    model: { async ingest() { ingests += 1; return { revisions: [] }; } },
    now: () => '2026-12-17T01:00:00.000Z',
    trigger: 'delete',
  });
  const after = JSON.parse(await objectStore.get('csi-wiki-corpus'));
  assert.equal(after.trigger, 'delete');
  assert.equal(after.raw.some((item) => item.id === removed.id), false);
  assert.equal(after.raw.some((item) => item.id === kept.id), true);
  assert.equal(after.raw.some((item) => item.id === 'confluence-99'), true);
  assert.equal(await objectStore.get(removedKey), undefined);

  await handlers.compileKnowledge({ context });
  const recompiled = JSON.parse(await objectStore.get('csi-wiki-corpus'));
  assert.equal(recompiled.raw.some((item) => item.id === removed.id), false);
  assert.equal(recompiled.raw.some((item) => item.id === 'confluence-99'), true);
  assert.equal(ingests, 4);

  await handlers.submitKnowledgeSource({ context, payload: { title: '尚未加入', text: '先放着', kind: 'text' } });
  const pending = JSON.parse(await objectStore.get('csi-wiki-uploads')).documents.find((item) => item.title === '尚未加入');
  const pendingKey = `knowledge-base/raw/${pending.id}.md`;
  const savedOnly = await handlers.deleteKnowledgeSource({ context, payload: { id: pending.id } });
  assert.equal(ingests, 4);
  assert.equal(savedOnly.savedDocuments.some((item) => item.id === pending.id), false);
  assert.equal(await objectStore.get(pendingKey), undefined);
  assert.equal(JSON.parse(await objectStore.get('csi-wiki-corpus')).compiledAt, recompiled.compiledAt);

  const keptInvestigation = await handlers.deleteKnowledgeSource({ context, payload: { id: 'PRB-7' } });
  assert.equal(keptInvestigation.deleteRejected, 'kept');
  assert.equal(JSON.parse(await objectStore.get('csi-wiki-corpus')).raw.some((item) => item.id === 'PRB-7'), true);
});

test('an unreadable pdf stays off the wiki and the page is told to paste the text', async () => {
  const objectStore = createMemoryObjectStore();
  const handlers = createReadHandlers({
    objectStore,
    now: () => '2026-12-17T01:00:00.000Z',
    jira: { confluence: async () => [] },
  });
  const result = await handlers.submitKnowledgeSource({
    context: { installation: installed },
    payload: {
      kind: 'upload',
      file: { name: 'scan.pdf', type: 'application/pdf', data: Buffer.from('%PDF').toString('base64') },
    },
  });

  assert.equal(result.uploadRejected, 'pdf_unreadable');
  assert.equal(result.compiled, false);
  assert.equal(await objectStore.get('csi-wiki-uploads'), undefined);
});

test('an upload request over the 500KB front-end limit is refused and not stored', async () => {
  const objectStore = createMemoryObjectStore();
  const handlers = createReadHandlers({
    objectStore,
    now: () => '2026-12-17T01:00:00.000Z',
    jira: { confluence: async () => [] },
  });
  const payload = {
    kind: 'upload',
    file: { name: 'big.pdf', type: 'application/pdf', data: Buffer.alloc(380 * 1000, 1).toString('base64') },
  };
  assert.ok(new TextEncoder().encode(JSON.stringify(payload)).length > 500 * 1000);
  const result = await handlers.submitKnowledgeSource({
    context: { installation: installed },
    payload,
  });

  assert.equal(result.uploadRejected, 'payload_too_large');
  assert.equal(await objectStore.get('csi-wiki-uploads'), undefined);
});

test('a gap search keeps hits pending until a person records one and does not confirm a hypothesis', async () => {
  const problemStore = createMemoryProblemStore();
  let state = openProblem(null, { problemId: 'PRB-7', summary: 'Payment timeout' });
  state = recordEvidence(state, { evidenceType: 'incident', sourceObjectId: 'INC-1', summary: 'Timeout incident' });
  state = proposeHypothesis(state, { title: 'Pool exhaustion', supportingEvidenceIds: ['EV-0001'] });
  await problemStore.save(state);
  const handlers = createReadHandlers({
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

test('a fetched confluence page and a monitor note compile without calling Bitbucket, and a hidden page drops its concept', async () => {
  const problemStore = createMemoryProblemStore();
  await problemStore.save({
    id: 'PRB-7',
    summary: '升级到 3.2.1 后出现超时',
    status: 'Investigation',
    tickets: ['SD-9'],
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
  let repositoryCalls = 0;
  const handlers = createReadHandlers({
    problemStore,
    objectStore,
    now: () => '2026-12-17T04:00:00.000Z',
    enqueueIngest: async () => {},
    jira: {
      confluence: async () => [{ id: '99', title: '超时排查', url: '/wiki/99' }],
      confluencePage: async () => ({ id: '99', title: '超时排查', text: '服务：结算 见 SD-9', url: '/wiki/99' }),
    },
    bitbucket: {
      async changes() {
        repositoryCalls += 1;
        return {
          pullRequests: [{ sourceObjectId: 'acme/app#4', summary: 'Fix timeout' }],
          commits: [],
          deployments: [],
        };
      },
    },
  });
  const context = { installation: installed };
  const uploaded = await handlers.submitKnowledgeSource({
    context,
    payload: { kind: 'monitor', title: '连接池告警', text: '症状：超时' },
  });
  await handlers.fetchConfluencePage({ context, payload: { id: '99' } });
  await handlers.addSavedKnowledge({ context });
  const compiled = await handlers.compileKnowledge({ context });
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));
  const hidden = await handlers.getKnowledgeIntelligence({
    context: { installation: installed, access: { 'jsm.queue': true } },
  });

  assert.match(uploaded.savedDocuments.find((item) => item.title === '连接池告警').excerpt, /症状：超时/);
  assert.equal(repositoryCalls, 0);
  assert.equal(compiled.engine.bitbucket, 'not_connected');
  assert.equal(stored.raw.some((item) => item.source === 'monitor'), true);
  assert.equal(stored.pages.some((page) => page.pageId.startsWith('sources/bb-pull_request-')), false);
  assert.equal(stored.pages.some((page) => page.pageId === 'concepts/service-结算'), true);
  assert.equal(hidden.updates.some((item) => item.pageId === 'concepts/service-结算'), false);
  assert.equal(hidden.updates.some((item) => item.pageId === 'syntheses/PRB-7'), true);
});

test('a manual compile keeps a fetched confluence page saved and out of the corpus', async () => {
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
    problemStore,
    objectStore,
    now: () => '2026-12-19T06:00:00.000Z',
    jira: {
      confluencePage: async () => ({
        id: '5603329',
        title: 'API Gateway 504 排查手册',
        text: '订单 API 返回 HTTP 504。',
        url: '/wiki/5603329',
      }),
    },
  });
  const context = { installation: installed };

  await handlers.compileKnowledge({ context });
  const fetched = await handlers.fetchConfluencePage({ context, payload: { id: '5603329' } });
  const compiled = await handlers.compileKnowledge({ context });
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));
  const uploads = JSON.parse(await objectStore.get('csi-wiki-uploads'));

  assert.equal(fetched.savedDocuments.find((item) => item.id === 'confluence-5603329').status, 'saved');
  assert.equal(compiled.savedDocuments.find((item) => item.id === 'confluence-5603329').status, 'saved');
  assert.equal(stored.raw.some((item) => item.id === 'confluence-5603329'), false);
  assert.equal(uploads.documents.some((item) => item.id === 'confluence-5603329'), true);
});

test('compile marks corpus uploads compiled so a leftover already in the wiki can be deleted', async () => {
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
  await objectStore.put(
    'csi-wiki-uploads',
    JSON.stringify({
      generation: 'stuck',
      documents: [
        {
          id: 'upload-leftover',
          source: 'upload',
          title: '先前留下的测试文档',
          text: '这是测试残留',
          locator: 'upload:leftover',
          status: 'processing',
        },
      ],
    }),
  );
  await objectStore.put(
    'csi-wiki-corpus',
    JSON.stringify({
      compiledAt: '2026-12-19T04:52:31.024Z',
      trigger: 'upload',
      raw: [
        {
          id: 'upload-leftover',
          source: 'upload',
          title: '先前留下的测试文档',
          text: '这是测试残留',
          locator: 'upload:leftover',
        },
      ],
      pages: [],
      hashes: {},
    }),
  );
  const handlers = createReadHandlers({
    problemStore,
    objectStore,
    now: () => '2026-12-19T06:00:00.000Z',
  });
  const context = { installation: installed };

  const compiled = await handlers.compileKnowledge({ context });
  const uploads = JSON.parse(await objectStore.get('csi-wiki-uploads'));
  const deleted = await handlers.deleteKnowledgeSource({ context, payload: { id: 'upload-leftover' } });
  const after = JSON.parse(await objectStore.get('csi-wiki-corpus'));

  assert.equal(uploads.documents.find((item) => item.id === 'upload-leftover').status, 'compiled');
  assert.equal(compiled.deleteRejected, undefined);
  assert.equal(deleted.sourceDeleted, 'upload-leftover');
  assert.equal(after.raw.some((item) => item.id === 'upload-leftover'), false);
});

test('fetching a confluence page already in the library says it is already there', async () => {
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
    problemStore,
    objectStore,
    now: () => '2026-12-19T07:30:00.000Z',
    enqueueIngest: async () => {},
    jira: {
      confluencePage: async () => ({
        id: '5603329',
        title: 'API Gateway 504 排查手册',
        text: '订单 API 返回 HTTP 504。',
        url: '/wiki/5603329',
      }),
    },
  });
  const context = { installation: installed };

  await handlers.fetchConfluencePage({ context, payload: { id: '5603329' } });
  await handlers.addSavedKnowledge({ context, payload: { id: 'confluence-5603329' } });
  await ingestQueuedKnowledge({ context, problemStore, objectStore });
  const again = await handlers.fetchConfluencePage({ context, payload: { id: '5603329' } });
  const source = await readFile(path.join(root, 'frontend', 'KnowledgeIntelligence.jsx'), 'utf8');
  const zh = JSON.parse(await readFile(path.join(root, '..', 'locales', 'zh-CN.json'), 'utf8'));

  assert.equal(again.confluenceAlreadyInLibrary, true);
  assert.equal(again.confluenceFetched, 'confluence-5603329');
  assert.equal(again.savedDocuments.some((item) => item.id === 'confluence-5603329'), false);
  assert.match(source, /confluenceFetched === `confluence-\$\{page\.id\}`/);
  assert.match(source, /knowledge\.confluenceAlreadyInLibrary/);
  assert.match(source, /knowledge\.confluenceInLibrary/);
  assert.equal(zh.knowledge.confluenceAlreadyInLibrary, '这一篇已经在知识库里。正文没有变化，所以没有再放进等待加入的资料。');
  assert.equal(zh.knowledge.confluenceInLibrary, '已在知识库');
});

test('fetching a new confluence page does not say it is already in the library', async () => {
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
    problemStore,
    objectStore,
    now: () => '2026-12-19T07:30:00.000Z',
    jira: {
      confluencePage: async () => ({
        id: '5603329',
        title: 'API Gateway 504 排查手册',
        text: '订单 API 返回 HTTP 504。',
        url: '/wiki/5603329',
      }),
    },
  });
  const context = { installation: installed };
  const fetched = await handlers.fetchConfluencePage({ context, payload: { id: '5603329' } });

  assert.equal(fetched.confluenceAlreadyInLibrary, false);
  assert.equal(fetched.savedDocuments.find((item) => item.id === 'confluence-5603329').status, 'saved');
});

test('fetching an in-library confluence page whose text changed queues ingest', async () => {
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
  let pageText = '订单 API 返回 HTTP 504。';
  let queuedTrigger = '';
  const handlers = createReadHandlers({
    problemStore,
    objectStore,
    now: () => '2026-12-19T08:00:00.000Z',
    enqueueIngest: async (trigger) => {
      queuedTrigger = trigger || 'upload';
    },
    jira: {
      confluencePage: async () => ({
        id: '5603329',
        title: 'API Gateway 504 排查手册',
        text: pageText,
        url: '/wiki/5603329',
      }),
    },
  });
  const context = { installation: installed };
  await handlers.fetchConfluencePage({ context, payload: { id: '5603329' } });
  await handlers.addSavedKnowledge({ context, payload: { id: 'confluence-5603329' } });
  await ingestQueuedKnowledge({ context, problemStore, objectStore });

  pageText = '订单 API 返回 HTTP 504。先核对 Gateway 超时。';
  queuedTrigger = '';
  const again = await handlers.fetchConfluencePage({ context, payload: { id: '5603329' } });
  assert.equal(again.confluenceAlreadyInLibrary, false);
  assert.equal(again.ingestQueued, true);
  assert.equal(queuedTrigger, 'confluence');
  assert.equal(
    JSON.parse(await objectStore.get('csi-wiki-uploads')).documents.find((item) => item.id === 'confluence-5603329').status,
    'processing',
  );
});

test('an updated confluence page with the same title and text is not ingested again', async () => {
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
  let queued = 0;
  const handlers = createReadHandlers({
    problemStore,
    objectStore,
    now: () => '2026-12-19T08:00:00.000Z',
    enqueueIngest: async () => {
      queued += 1;
    },
    jira: {
      confluencePage: async () => ({
        id: '5603329',
        title: 'API Gateway 504 排查手册',
        text: '订单 API 返回 HTTP 504。',
        url: '/wiki/5603329',
      }),
    },
  });
  const context = { installation: installed };
  await handlers.fetchConfluencePage({ context, payload: { id: '5603329' } });
  await handlers.addSavedKnowledge({ context, payload: { id: 'confluence-5603329' } });
  await ingestQueuedKnowledge({ context, problemStore, objectStore });
  const before = JSON.parse(await objectStore.get('csi-wiki-corpus'));

  const result = await handleConfluencePageEvent({
    event: { eventType: 'avi:confluence:updated:page', content: { id: '5603329' } },
    context,
    objectStore,
    problemStore,
    jira: {
      confluencePage: async () => ({
        id: '5603329',
        title: 'API Gateway 504 排查手册',
        text: '订单 API 返回 HTTP 504。',
        url: '/wiki/5603329',
      }),
    },
    enqueueIngest: async () => {
      queued += 1;
    },
  });
  const after = JSON.parse(await objectStore.get('csi-wiki-corpus'));

  assert.equal(result.unchanged, true);
  assert.equal(queued, 1);
  assert.equal(after.compiledAt, before.compiledAt);
  assert.equal(after.raw.find((item) => item.id === 'confluence-5603329').text, '订单 API 返回 HTTP 504。');
});

test('an updated confluence page with new text is ingested automatically', async () => {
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
    problemStore,
    objectStore,
    now: () => '2026-12-19T08:00:00.000Z',
    enqueueIngest: async () => {},
    jira: {
      confluencePage: async () => ({
        id: '5603329',
        title: 'API Gateway 504 排查手册',
        text: '订单 API 返回 HTTP 504。',
        url: '/wiki/5603329',
      }),
    },
  });
  const context = { installation: installed };
  await handlers.fetchConfluencePage({ context, payload: { id: '5603329' } });
  await handlers.addSavedKnowledge({ context, payload: { id: 'confluence-5603329' } });
  await ingestQueuedKnowledge({ context, problemStore, objectStore });

  let queued = 0;
  const result = await handleConfluencePageEvent({
    event: { eventType: 'avi:confluence:updated:page', content: { id: '5603329' } },
    context,
    objectStore,
    problemStore,
    now: () => '2026-12-19T08:05:00.000Z',
    jira: {
      confluencePage: async () => ({
        id: '5603329',
        title: 'API Gateway 504 排查手册',
        text: '订单 API 返回 HTTP 504。先核对 Gateway 超时。',
        url: '/wiki/5603329',
      }),
    },
    enqueueIngest: async (trigger) => {
      queued += 1;
      assert.equal(trigger, 'confluence');
    },
  });
  const waiting = JSON.parse(await objectStore.get('csi-wiki-uploads')).documents.find(
    (item) => item.id === 'confluence-5603329',
  );
  assert.equal(result.queued, true);
  assert.equal(queued, 1);
  assert.equal(waiting.status, 'processing');
  assert.match(waiting.text, /先核对 Gateway 超时/);

  await ingestQueuedKnowledge({
    context,
    problemStore,
    objectStore,
    trigger: 'confluence',
    now: () => '2026-12-19T08:05:00.000Z',
  });
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));
  assert.equal(stored.trigger, 'confluence');
  assert.match(stored.raw.find((item) => item.id === 'confluence-5603329').text, /先核对 Gateway 超时/);
  assert.match(await objectStore.get('knowledge-base/raw/confluence-5603329.md'), /先核对 Gateway 超时/);
});

test('a confluence update that cannot be read keeps the previous snapshot', async () => {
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
    problemStore,
    objectStore,
    now: () => '2026-12-19T08:00:00.000Z',
    enqueueIngest: async () => {},
    jira: {
      confluencePage: async () => ({
        id: '5603329',
        title: 'API Gateway 504 排查手册',
        text: '订单 API 返回 HTTP 504。',
        url: '/wiki/5603329',
      }),
    },
  });
  const context = { installation: installed };
  await handlers.fetchConfluencePage({ context, payload: { id: '5603329' } });
  await handlers.addSavedKnowledge({ context, payload: { id: 'confluence-5603329' } });
  await ingestQueuedKnowledge({ context, problemStore, objectStore });

  let queued = 0;
  const failed = await handleConfluencePageEvent({
    event: { eventType: 'avi:confluence:updated:page', content: { id: '5603329' } },
    context,
    objectStore,
    problemStore,
    jira: {
      confluencePage: async () => {
        throw new Error('unavailable');
      },
    },
    enqueueIngest: async () => {
      queued += 1;
    },
  });
  const empty = await handleConfluencePageEvent({
    event: { eventType: 'avi:confluence:updated:page', content: { id: '5603329' } },
    context,
    objectStore,
    problemStore,
    jira: {
      confluencePage: async () => ({ id: '5603329', title: 'API Gateway 504 排查手册', text: '   ', url: '/wiki/5603329' }),
    },
    enqueueIngest: async () => {
      queued += 1;
    },
  });
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));

  assert.equal(failed.kept, true);
  assert.equal(empty.kept, true);
  assert.equal(queued, 0);
  assert.equal(stored.raw.find((item) => item.id === 'confluence-5603329').text, '订单 API 返回 HTTP 504。');
});

test('a confluence update whose ingest cannot be queued keeps the previous corpus', async () => {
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
    problemStore,
    objectStore,
    now: () => '2026-12-19T08:00:00.000Z',
    enqueueIngest: async () => {},
    jira: {
      confluencePage: async () => ({
        id: '5603329',
        title: 'API Gateway 504 排查手册',
        text: '订单 API 返回 HTTP 504。',
        url: '/wiki/5603329',
      }),
    },
  });
  const context = { installation: installed };
  await handlers.fetchConfluencePage({ context, payload: { id: '5603329' } });
  await handlers.addSavedKnowledge({ context, payload: { id: 'confluence-5603329' } });
  await ingestQueuedKnowledge({ context, problemStore, objectStore });

  const result = await handleConfluencePageEvent({
    event: { eventType: 'avi:confluence:updated:page', content: { id: '5603329' } },
    context,
    objectStore,
    problemStore,
    now: () => '2026-12-19T08:05:00.000Z',
    jira: {
      confluencePage: async () => ({
        id: '5603329',
        title: 'API Gateway 504 排查手册',
        text: '订单 API 返回 HTTP 504。先核对 Gateway 超时。',
        url: '/wiki/5603329',
      }),
    },
    enqueueIngest: async () => {
      throw new Error('queue unavailable');
    },
  });
  const waiting = JSON.parse(await objectStore.get('csi-wiki-uploads')).documents.find(
    (item) => item.id === 'confluence-5603329',
  );
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));
  const view = await handlers.getKnowledgeIntelligence({ context });

  assert.equal(result.queued, false);
  assert.equal(waiting.status, 'failed');
  assert.equal(stored.raw.find((item) => item.id === 'confluence-5603329').text, '订单 API 返回 HTTP 504。');
  assert.equal(view.savedDocuments.find((item) => item.id === 'confluence-5603329').status, 'failed');
});

async function ingestLibraryConfluencePage() {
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
    problemStore,
    objectStore,
    now: () => '2026-12-19T08:00:00.000Z',
    enqueueIngest: async () => {},
    jira: {
      confluencePage: async () => ({
        id: '5603329',
        title: 'API Gateway 504 排查手册',
        text: '订单 API 返回 HTTP 504。',
        url: '/wiki/5603329',
      }),
    },
  });
  const context = { installation: installed };
  await handlers.fetchConfluencePage({ context, payload: { id: '5603329' } });
  await handlers.addSavedKnowledge({ context, payload: { id: 'confluence-5603329' } });
  await ingestQueuedKnowledge({ context, problemStore, objectStore });
  return { problemStore, objectStore, handlers, context };
}

test('a trashed confluence page is removed from the library and remembered for restore', async () => {
  const { problemStore, objectStore, context } = await ingestLibraryConfluencePage();
  await handleConfluencePageEvent({
    event: { eventType: 'avi:confluence:trashed:page', content: { id: '5603329' } },
    context,
    objectStore,
    problemStore,
  });
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));

  assert.equal(stored.raw.some((item) => item.id === 'confluence-5603329'), false);
  assert.equal(stored.pages.some((page) => page.pageId === 'sources/confluence-5603329'), false);
  assert.equal(await objectStore.get('knowledge-base/raw/confluence-5603329.md'), undefined);
  assert.deepEqual(JSON.parse(await objectStore.get('csi-wiki-confluence-restore')).pageIds, ['5603329']);
  assert.equal(stored.trigger, 'delete');
});

test('a deleted confluence page is removed from the library and remembered for restore', async () => {
  const { problemStore, objectStore, context } = await ingestLibraryConfluencePage();
  await handleConfluencePageEvent({
    event: { eventType: 'avi:confluence:deleted:page', content: { id: '5603329' } },
    context,
    objectStore,
    problemStore,
  });
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));

  assert.equal(stored.raw.some((item) => item.id === 'confluence-5603329'), false);
  assert.equal(stored.pages.some((page) => page.pageId === 'sources/confluence-5603329'), false);
  assert.equal(await objectStore.get('knowledge-base/raw/confluence-5603329.md'), undefined);
  assert.deepEqual(JSON.parse(await objectStore.get('csi-wiki-confluence-restore')).pageIds, ['5603329']);
  assert.equal(stored.trigger, 'delete');
});

test('a failed confluence delete keeps the source and does not write the restore list', async () => {
  const { problemStore, objectStore, context } = await ingestLibraryConfluencePage();
  const failingStore = {
    get: (key) => objectStore.get(key),
    delete: (key) => objectStore.delete(key),
    put: async (key, body, contentType) => {
      if (key === 'csi-wiki-corpus') {
        throw new Error('corpus write failed');
      }
      return objectStore.put(key, body, contentType);
    },
  };
  const failed = await handleConfluencePageEvent({
    event: { eventType: 'avi:confluence:deleted:page', content: { id: '5603329' } },
    context,
    objectStore: failingStore,
    problemStore,
  });
  const corpus = JSON.parse(await objectStore.get('csi-wiki-corpus'));

  assert.equal(failed.removed, false);
  assert.equal(corpus.raw.some((item) => item.id === 'confluence-5603329'), true);
  assert.equal(await objectStore.get('csi-wiki-confluence-restore'), undefined);
});

test('a restored confluence page on the restore list is fetched and ingested again', async () => {
  const { problemStore, objectStore, context } = await ingestLibraryConfluencePage();
  await handleConfluencePageEvent({
    event: { eventType: 'avi:confluence:deleted:page', content: { id: '5603329' } },
    context,
    objectStore,
    problemStore,
  });

  let queued = 0;
  const result = await handleConfluencePageEvent({
    event: { eventType: 'avi:confluence:restored:page', content: { id: '5603329' } },
    context,
    objectStore,
    problemStore,
    now: () => '2026-12-19T08:10:00.000Z',
    jira: {
      confluencePage: async () => ({
        id: '5603329',
        title: 'API Gateway 504 排查手册',
        text: '订单 API 返回 HTTP 504。',
        url: '/wiki/5603329',
      }),
    },
    enqueueIngest: async (trigger) => {
      queued += 1;
      assert.equal(trigger, 'confluence');
    },
  });
  assert.equal(result.queued, true);
  assert.equal(queued, 1);

  await ingestQueuedKnowledge({
    context,
    problemStore,
    objectStore,
    trigger: 'confluence',
    now: () => '2026-12-19T08:10:00.000Z',
  });
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));
  assert.equal(stored.raw.find((item) => item.id === 'confluence-5603329').text, '订单 API 返回 HTTP 504。');
  assert.deepEqual(JSON.parse(await objectStore.get('csi-wiki-confluence-restore')).pageIds, []);
});

test('a restored confluence page that is not on the restore list is ignored', async () => {
  const objectStore = createMemoryObjectStore();
  let pageCalls = 0;
  const result = await handleConfluencePageEvent({
    event: { eventType: 'avi:confluence:restored:page', content: { id: '5603329' } },
    context: { installation: installed },
    objectStore,
    jira: {
      confluencePage: async () => {
        pageCalls += 1;
        return { id: '5603329', title: '手册', text: '新正文', url: '/wiki/5603329' };
      },
    },
  });
  assert.equal(result.ignored, true);
  assert.equal(pageCalls, 0);
});

test('a restored confluence page that cannot be read stays on the restore list', async () => {
  const { problemStore, objectStore, context } = await ingestLibraryConfluencePage();
  await handleConfluencePageEvent({
    event: { eventType: 'avi:confluence:deleted:page', content: { id: '5603329' } },
    context,
    objectStore,
    problemStore,
  });
  await handleConfluencePageEvent({
    event: { eventType: 'avi:confluence:restored:page', content: { id: '5603329' } },
    context,
    objectStore,
    problemStore,
    jira: {
      confluencePage: async () => {
        throw new Error('unavailable');
      },
    },
    enqueueIngest: async () => {},
  });
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));
  assert.deepEqual(JSON.parse(await objectStore.get('csi-wiki-confluence-restore')).pageIds, ['5603329']);
  assert.equal(stored.raw.some((item) => item.id === 'confluence-5603329'), false);
});

test('ingest queues again when a confluence snapshot changed during the run', async () => {
  const { problemStore, objectStore, context } = await ingestLibraryConfluencePage();
  const uploads = JSON.parse(await objectStore.get('csi-wiki-uploads'));
  await objectStore.put(
    'csi-wiki-uploads',
    JSON.stringify({
      ...uploads,
      documents: uploads.documents.map((document) =>
        document.id === 'confluence-5603329'
          ? { ...document, text: '订单 API 返回 HTTP 504。第二版。', status: 'processing' }
          : document,
      ),
    }),
  );

  let corpusReads = 0;
  const watchingStore = {
    put: (key, body, contentType) => objectStore.put(key, body, contentType),
    delete: (key) => objectStore.delete(key),
    get: async (key) => {
      const value = await objectStore.get(key);
      if (key === 'csi-wiki-corpus') {
        corpusReads += 1;
        if (corpusReads === 2) {
          const current = JSON.parse(await objectStore.get('csi-wiki-uploads'));
          await objectStore.put(
            'csi-wiki-uploads',
            JSON.stringify({
              ...current,
              documents: current.documents.map((document) =>
                document.id === 'confluence-5603329'
                  ? { ...document, text: '订单 API 返回 HTTP 504。第三版。', status: 'processing' }
                  : document,
              ),
            }),
          );
        }
      }
      return value;
    },
  };

  let queued = 0;
  await ingestQueuedKnowledge({
    context,
    problemStore,
    objectStore: watchingStore,
    enqueueIngest: async (trigger) => {
      queued += 1;
      assert.equal(trigger, 'confluence');
    },
  });

  assert.equal(queued, 1);
  assert.equal(
    JSON.parse(await objectStore.get('csi-wiki-uploads')).documents.find((item) => item.id === 'confluence-5603329').status,
    'processing',
  );
});

test('the knowledge library tab is named for the ingested directory', async () => {
  const zh = JSON.parse(await readFile(path.join(root, '..', 'locales', 'zh-CN.json'), 'utf8'));
  const en = JSON.parse(await readFile(path.join(root, '..', 'locales', 'en-US.json'), 'utf8'));
  const source = await readFile(path.join(root, 'frontend', 'KnowledgeIntelligence.jsx'), 'utf8');

  assert.equal(zh.knowledge.tab.library, '知识库');
  assert.equal(en.knowledge.tab.library, 'Knowledge base');
  assert.match(source, /readKnowledgeFile/);
  assert.match(source, /libraryFiles/);
  assert.match(source, /libraryItemStyles/);
  assert.match(source, /libraryItemSelectedStyles/);
  assert.match(source, /libraryOpenStyles/);
  assert.match(source, /libraryOpenSelectedStyles/);
  assert.match(source, /borderColor: 'color.border'/);
  assert.match(source, /borderColor: 'color.border.selected'/);
  assert.match(source, /textAlign: 'start'/);
  assert.match(source, /libraryNavStyles[\s\S]*overflow: 'auto'/);
  assert.match(source, /libraryBodyStyles[\s\S]*overflow: 'auto'/);
  assert.match(source, /libraryNavStyles[\s\S]*maxHeight:/);
  assert.match(source, /libraryBodyStyles[\s\S]*maxHeight:/);
  assert.match(source, /libraryRowStyles/);
  assert.match(source, /minWidth: '0px'/);
  assert.doesNotMatch(source, /knowledge\.rawHeading/);
  assert.doesNotMatch(source, /knowledge\.pipeline/);
  assert.doesNotMatch(source, /knowledge\.updates/);
  assert.doesNotMatch(source, /knowledge\.metricPages/);
});

test('an ingested corpus lists raw sources and wiki files in the library directory', async () => {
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
    problemStore,
    objectStore,
    now: () => '2026-12-19T14:00:00.000Z',
    enqueueIngest: async () => {},
  });
  const context = { installation: installed };
  await handlers.submitKnowledgeSource({
    context,
    payload: { title: '现场记录', text: '池超时需要扩容' },
  });
  await handlers.addSavedKnowledge({ context });
  await ingestQueuedKnowledge({ context, problemStore, objectStore });
  const view = await handlers.getKnowledgeIntelligence({ context });
  const raw = view.libraryFiles.find((item) => item.path === 'knowledge-base/raw/PRB-7.md');
  const upload = view.libraryFiles.find((item) => item.source === 'text' || item.title === '现场记录');

  assert.equal(view.libraryFiles.some((item) => item.path === 'knowledge-base/SCHEMA.md'), true);
  assert.equal(raw.source, 'problem');
  assert.equal(raw.deletable, false);
  assert.equal(upload.deletable, true);
  assert.equal(view.libraryFiles.some((item) => item.path === 'knowledge-base/wiki/index.md'), true);
  assert.equal(view.libraryFiles.some((item) => item.path === 'knowledge-base/wiki/log.md'), true);
  assert.equal(view.libraryFiles.some((item) => item.path === 'knowledge-base/wiki/lint_report.md'), true);
  assert.equal(view.libraryFiles.some((item) => item.path === 'knowledge-base/wiki/sources/PRB-7.md'), true);
});

test('reading a library file returns the stored markdown', async () => {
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
    problemStore,
    objectStore,
    now: () => '2026-12-19T14:05:00.000Z',
  });
  const context = { installation: installed };
  await handlers.compileKnowledge({ context });
  const file = await handlers.readKnowledgeFile({
    context,
    payload: { path: 'knowledge-base/raw/PRB-7.md' },
  });
  const missing = await handlers.readKnowledgeFile({
    context,
    payload: { path: 'knowledge-base/raw/secret.md' },
  });

  assert.equal(file.found, true);
  assert.equal(file.path, 'knowledge-base/raw/PRB-7.md');
  assert.match(file.body, /升级到 3.2.1 后出现超时/);
  assert.equal(missing.found, false);
});

test('a hidden confluence source is omitted from the library directory and cannot be read', async () => {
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
    problemStore,
    objectStore,
    now: () => '2026-12-19T14:10:00.000Z',
    enqueueIngest: async () => {},
    jira: {
      confluence: async () => [{ id: '99', title: '超时排查', url: '/wiki/99' }],
      confluencePage: async () => ({ id: '99', title: '超时排查', text: '连接池耗尽后出现 HTTP 504。', url: '/wiki/99' }),
    },
  });
  const context = { installation: installed };
  await handlers.fetchConfluencePage({ context, payload: { id: '99' } });
  await handlers.addSavedKnowledge({ context, payload: { id: 'confluence-99' } });
  await ingestQueuedKnowledge({ context, problemStore, objectStore });
  const hiddenContext = { installation: installed, access: { 'jsm.queue': true } };
  const hidden = await handlers.getKnowledgeIntelligence({ context: hiddenContext });
  const blocked = await handlers.readKnowledgeFile({
    context: hiddenContext,
    payload: { path: 'knowledge-base/raw/confluence-99.md' },
  });
  const index = await handlers.readKnowledgeFile({
    context: hiddenContext,
    payload: { path: 'knowledge-base/wiki/index.md' },
  });

  assert.equal(hidden.libraryFiles.some((item) => item.path === 'knowledge-base/raw/confluence-99.md'), false);
  assert.equal(hidden.libraryFiles.some((item) => item.path === 'knowledge-base/wiki/sources/confluence-99.md'), false);
  assert.equal(blocked.found, false);
  assert.equal(index.found, true);
  assert.doesNotMatch(index.body, /confluence-99/);
});

test('rovo read actions reuse the existing resolvers and do not confirm a cause', async () => {
  const problemStore = createMemoryProblemStore();
  await problemStore.save(openProblem(null, { problemId: 'PRB-7', summary: 'Timeouts', ticketKey: 'SD-9' }));
  const handlers = createReadHandlers({
    problemStore,
    objectStore: createMemoryObjectStore(),
    jira: {
      issue: async () => ({
        key: 'SD-9',
        summary: 'Payment timeout',
        priority: 'High',
        description: 'Payments time out.',
        project: 'Support',
        status: 'Open',
      }),
      search: async () => [],
      confluence: async () => [],
    },
  });
  const rovo = createRovoActions(handlers);
  const context = { installation: installed };
  const ticket = await rovo.readTicket({ ticketKey: 'SD-9' }, context);
  const problem = await rovo.readProblem({ problemId: 'PRB-7' }, context);
  assert.equal(ticket.ticket.key, 'SD-9');
  assert.equal(problem.problem.id, 'PRB-7');
  assert.equal(problem.problem.hypotheses.every((item) => item.status !== 'Confirmed'), true);
});

test('admin console starts with no jira projects', async () => {
  const handlers = createReadHandlers({
    objectStore: createMemoryObjectStore(),
  });
  const admin = await handlers.getAdminConsole({ context: { installation: installed } });
  assert.deepEqual(admin.governance.projectKeys, []);
  assert.deepEqual(admin.projects, []);
});

test('admin console lists the jira projects that can be pulled', async () => {
  const handlers = createReadHandlers({
    objectStore: createMemoryObjectStore(),
    jira: {
      projects: async () => [
        { key: 'ITS', name: 'IT Support', projectTypeKey: 'service_desk' },
        { key: 'ITO', name: 'IT Ops', projectTypeKey: 'service_desk' },
      ],
    },
  });
  const admin = await handlers.getAdminConsole({ context: { installation: installed } });
  assert.deepEqual(admin.projects, [
    { key: 'ITS', name: 'IT Support', projectTypeKey: 'service_desk' },
    { key: 'ITO', name: 'IT Ops', projectTypeKey: 'service_desk' },
  ]);
});

test('pause, merge, and governance stay on the existing resolvers', async () => {
  const problemStore = createMemoryProblemStore();
  const objectStore = createMemoryObjectStore();
  const handlers = createReadHandlers({ problemStore, objectStore, now: () => '2026-12-21T00:00:00.000Z' });
  const context = { installation: installed };
  await handlers.openProblem({
    context,
    payload: { problemId: 'PRB-21', summary: 'Timeouts', ticketKey: 'SD-21', description: 'HTTP 504 in production on 3.2.1' },
  });
  await handlers.openProblem({
    context,
    payload: { problemId: 'PRB-22', summary: 'Timeouts', ticketKey: 'SD-22' },
  });
  const paused = await handlers.pauseInvestigation({ context, payload: { problemId: 'PRB-21' } });
  assert.equal(paused.problem.investigation.hold, 'paused');
  const resumed = await handlers.resumeInvestigation({ context, payload: { problemId: 'PRB-21' } });
  assert.equal(resumed.problem.investigation.hold, null);
  const merged = await handlers.mergeProblems({
    context,
    payload: { problemId: 'PRB-21', sourceProblemId: 'PRB-22', reason: 'Same 504 on 3.2.1' },
  });
  assert.deepEqual(merged.problem.tickets, ['SD-21', 'SD-22']);
  assert.equal(merged.problem.graph.edges.some((edge) => edge.to === 'SD-22'), true);
  const saved = await handlers.setGovernance({
    context,
    payload: { retentionDays: 30, maxSearches: 4, projectKeys: 'ITS, ITO' },
  });
  assert.equal(saved.governance.maxSearches, 4);
  assert.deepEqual(saved.governance.projectKeys, ['ITS', 'ITO']);
  const admin = await handlers.getAdminConsole({ context });
  assert.equal(admin.governance.retentionDays, 30);
  assert.deepEqual(admin.governance.projectKeys, ['ITS', 'ITO']);
  assert.equal(admin.embedder, false);
  const purged = await handlers.purgeDerivedReports({ context });
  assert.equal(purged.deleted, 0);
});
