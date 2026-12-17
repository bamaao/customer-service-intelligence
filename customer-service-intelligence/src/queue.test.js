import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  HIGH_JQL,
  OPEN_JQL,
  SLA_JQL,
  bugJql,
  buildLiveTicket,
  confluenceCql,
  loadLiveWorkspace,
  observeTicket,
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
    similarJql('SD-9', 'API "timeout" windows'),
    'text ~ "API timeout windows" AND key != SD-9 ORDER BY updated DESC',
  );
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
  assert.equal(bugJql('Pool exhaustion'), 'issuetype = Bug AND text ~ "Pool exhaustion" ORDER BY updated DESC');
  assert.equal(bugJql('a'), null);
});

test('sla field errors are omitted and other queue errors propagate', async () => {
  assert.equal(SLA_JQL, `${OPEN_JQL} AND "Time to resolution" = breached()`);
  assert.doesNotMatch(SLA_JQL, /probability|predict/i);
  const calls = [];
  const jira = {
    count: async (jql) => {
      calls.push(jql);
      if (jql === SLA_JQL) {
        const error = new Error('bad jql');
        error.status = 400;
        throw error;
      }
      if (jql === HIGH_JQL) return 2;
      if (jql.includes('assignee')) return 1;
      return 5;
    },
    search: async () => [],
  };

  const workspace = await loadLiveWorkspace(jira);
  assert.equal(calls.includes(OPEN_JQL), true);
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
  await assert.rejects(loadLiveWorkspace(forbidden), (error) => error.status === 403);
});
