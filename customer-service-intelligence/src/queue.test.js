import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  bugJql,
  incidentJql,
  buildLiveTicket,
  confluenceCql,
  openJql,
  slaJql,
  searchTerms,
  JIRA_SEARCH_MAX_RESULTS,
  loadLiveWorkspace,
  observeTicket,
  ticketSlaRisk,
  WORKSPACE_ROWS_PER_PAGE,
  similarJql,
  workspaceFromCounts,
} from './queue.js';

test('queue counts become workspace metrics and leave out a failed sla query', () => {
  const withSla = workspaceFromCounts({
    open: 4,
    high: 1,
    unassigned: 2,
    sla: 1,
    issues: [{ key: 'SD-1', summary: 'Timeout', priority: 'High', status: 'Open' }],
  });
  assert.deepEqual(
    withSla.metrics.map((metric) => metric.key),
    ['open', 'high', 'sla', 'unassigned'],
  );
  assert.equal(withSla.metrics[0].value, 4);
  assert.equal(withSla.tickets[0].key, 'SD-1');
  assert.equal(withSla.insight, null);

  const withoutSla = workspaceFromCounts({
    open: 4,
    high: 1,
    unassigned: 2,
    sla: null,
    issues: [],
  });
  assert.deepEqual(
    withoutSla.metrics.map((metric) => metric.key),
    ['open', 'high', 'unassigned'],
  );
});

test('similar and confluence queries quote the summary and keep the issue key out', () => {
  assert.equal(
    similarJql('SD-9', 'API "timeout" windows', '', ['SD']),
    'project = SD AND text ~ "API timeout windows" AND key != SD-9 ORDER BY updated DESC',
  );
  assert.equal(
    similarJql('SD-9', 'API "timeout" windows', '', ['ITS', 'ITO']),
    'project in (ITS, ITO) AND text ~ "API timeout windows" AND key != SD-9 ORDER BY updated DESC',
  );
  assert.equal(similarJql('SD-9', 'API "timeout" windows'), null);
  assert.equal(confluenceCql('API "timeout" windows'), 'type = page AND text ~ "API timeout windows"');
  assert.equal(similarJql('not a key', 'timeout windows'), null);
  assert.equal(similarJql('SD-9', 'a'), null);
});

test('a live ticket keeps search results as evidence and has no conclusion', () => {
  const ticket = buildLiveTicket({
    issue: {
      key: 'SD-9',
      summary: 'API timeout',
      priority: 'High',
      description: 'Payments time out.',
      project: 'Support',
      status: 'Open',
      issueType: 'Incident',
    },
    similar: [{ key: 'SD-2', summary: 'Earlier timeout' }],
    pages: [{ title: 'Timeout runbook' }],
  });

  assert.equal(ticket.found, true);
  assert.equal(ticket.ticket.conclusion, undefined);
  assert.deepEqual(ticket.ticket.understanding, [
    { label: 'ticket.symptom', value: 'API timeout', basis: 'ticket.observedText' },
  ]);
  assert.equal(ticket.ticket.evidence[0].title, 'ticket.similarTickets');
  assert.equal(ticket.ticket.evidence[0].locator, 'SD-2');
  assert.match(ticket.ticket.evidence[0].detail, /SD-2/);
  assert.equal(ticket.ticket.evidence[1].title, 'ticket.confluencePages');
  assert.equal(ticket.ticket.evidence[1].detail, 'Timeout runbook');
});

test('ticket text yields observations and not a conclusion', () => {
  const observed = observeTicket({
    summary: '升级到 3.2.1 之后订单超时',
    description: 'HTTP 504 in production. SD-12 is a different ticket.',
  });

  assert.deepEqual(observed, [
    { label: 'ticket.symptom', value: '升级到 3.2.1 之后订单超时', basis: 'ticket.observedText' },
    { label: 'ticket.version', value: '3.2.1', basis: 'ticket.observedText' },
    { label: 'ticket.error', value: '504', basis: 'ticket.observedText' },
    { label: 'ticket.environment', value: 'production', basis: 'ticket.observedText' },
  ]);
  assert.equal(bugJql('Pool exhaustion'), 'issuetype in (Bug, 缺陷) AND text ~ "Pool exhaustion" ORDER BY updated DESC');
  assert.equal(bugJql('a'), null);
  assert.equal(
    incidentJql('API timeout', '', ['SD']),
    'project = SD AND issuetype in (Incident, "[System] Incident") AND text ~ "API timeout" ORDER BY updated DESC',
  );
  assert.equal(incidentJql('API timeout'), null);
  assert.equal(incidentJql('a'), null);
});

test('order 504 searches keep version and error and ignore the customer name', () => {
  const contoso = '订单API 升级到 3.2.1 后，Contoso 订单提交返回 504';
  const northwind = '订单API 升级到 3.2.1 后，订单提交出现 504，订单失败';

  assert.deepEqual(searchTerms(contoso), ['订单API', '3.2.1', '504']);
  assert.equal(
    similarJql('ITS-6268', contoso, '', ['ITS']),
    'project = ITS AND text ~ "订单API 3.2.1 504" AND key != ITS-6268 ORDER BY updated DESC',
  );
  assert.equal(
    bugJql(northwind),
    'issuetype in (Bug, 缺陷) AND text ~ "订单API 3.2.1 504" ORDER BY updated DESC',
  );
  assert.equal(
    incidentJql(northwind, '', ['ITS']),
    'project = ITS AND issuetype in (Incident, "[System] Incident") AND text ~ "订单API 3.2.1 504" ORDER BY updated DESC',
  );
});

test('queue queries stay inside the specified jira projects', async () => {
  assert.equal(openJql(['ITS']), 'project = ITS AND resolution is EMPTY');
  assert.equal(openJql(['ITS', 'ITO']), 'project in (ITS, ITO) AND resolution is EMPTY');
  assert.equal(openJql([]), null);
  assert.doesNotMatch(openJql(['ITS']), /projectType = service_desk/);
  const calls = [];
  const jira = {
    count: async (jql) => {
      calls.push(jql);
      return 1;
    },
    search: async (jql) => {
      calls.push(jql);
      return [];
    },
  };

  await loadLiveWorkspace(jira, ['ITO']);
  assert.equal(calls.every((jql) => jql.includes('project = ITO')), true);
  assert.equal(calls.some((jql) => jql.includes('projectType = service_desk')), false);

  const idle = [];
  await loadLiveWorkspace(
    {
      count: async (jql) => {
        idle.push(jql);
        return 1;
      },
      search: async (jql) => {
        idle.push(jql);
        return [];
      },
    },
    [],
  );
  assert.deepEqual(idle, []);
});

test('sla field errors are omitted and other queue errors propagate', async () => {
  const open = openJql(['SD']);
  const high = `${open} AND priority in (High, Highest)`;
  const sla = `${open} AND "Time to resolution" = breached()`;
  assert.equal(slaJql(['SD']), sla);
  assert.doesNotMatch(sla, /probability|predict/i);
  const calls = [];
  const jira = {
    count: async (jql) => {
      calls.push(jql);
      if (jql === sla) {
        const error = new Error('bad jql');
        error.status = 400;
        throw error;
      }
      if (jql === high) return 2;
      if (jql.includes('assignee')) return 1;
      return 5;
    },
    search: async () => [],
  };

  const workspace = await loadLiveWorkspace(jira, ['SD']);
  assert.equal(calls.includes(open), true);
  assert.equal(workspace.metrics.find((metric) => metric.key === 'sla'), undefined);
  assert.equal(workspace.metrics[0].value, 5);

  const forbidden = {
    count: async () => {
      const error = new Error('nope');
      error.status = 403;
      throw error;
    },
    search: async () => [],
  };
  await assert.rejects(loadLiveWorkspace(forbidden, ['SD']), (error) => error.status === 403);
});

test('ticket SLA risk is a counted rule, not a probability', () => {
  const risk = ticketSlaRisk({
    issue: { priority: 'High', status: 'Waiting for support' },
    sla: { breached: true, remainingMillis: 0 },
  });
  assert.equal(risk.prediction, false);
  assert.equal(risk.level, 'breached');
  assert.equal(risk.reasons.includes('ticket.basisSlaBreached'), true);
  assert.equal(JSON.stringify(risk).includes('probability'), false);
  const ticket = buildLiveTicket({
    issue: { key: 'SD-1', summary: 'Timeout', priority: 'High', status: 'Open' },
    comments: [{ id: '1', author: 'Ada', body: 'Still failing' }],
    sla: { breached: false, remainingMillis: 60 * 60 * 1000 },
  });
  assert.equal(ticket.ticket.comments[0].body, 'Still failing');
  assert.equal(ticket.ticket.slaRisk.level, 'watch');
  const localized = ticketSlaRisk({
    issue: { priority: '严重', status: '等待支持', assignee: { accountId: 'acct-1' } },
  });
  assert.equal(localized.level, 'watch');
  assert.equal(localized.reasons.includes('ticket.basisHigh'), true);
  assert.equal(localized.reasons.includes('ticket.basisWaiting'), true);
});

test('the workspace keeps every search page for the numbered table', async () => {
  const seen = [];
  const jira = {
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
  };

  const workspace = await loadLiveWorkspace(jira, ['SD']);

  assert.equal(WORKSPACE_ROWS_PER_PAGE, 20);
  assert.equal(JIRA_SEARCH_MAX_RESULTS, 5000);
  assert.equal(seen[0].maxResults, 5000);
  assert.equal(seen[0].nextPageToken, undefined);
  assert.equal(seen[1].nextPageToken, 'cursor-2');
  assert.deepEqual(workspace.tickets.map((ticket) => ticket.key), ['SD-1', 'SD-21']);
  assert.equal(workspace.page, undefined);
});
