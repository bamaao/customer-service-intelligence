import assert from 'node:assert/strict';
import { test } from 'node:test';

import { customerFromFacts, managementFromFacts, organizationsFromIssues, reportersFromIssues } from './customerReport.js';

const problems = [
  {
    id: 'PRB-7',
    summary: 'Timeouts',
    status: 'Investigation',
    evidence: [{ evidenceType: 'incident', sourceObjectId: 'INC-1', summary: 'Timeout incident' }],
    hypotheses: [{ id: 'HYP-0001', status: 'Under Investigation' }],
    knowledge: [{ id: 'KNW-0001', status: 'Pending review' }],
  },
];

test('a breached SLA is a counted rule, not a probability', () => {
  const view = customerFromFacts({
    customerId: 'acme',
    open: 4,
    high: 1,
    unassigned: 3,
    sla: 2,
    issues: [{ key: 'SD-1', summary: 'Timeout', priority: 'High', status: 'Open', project: 'Support' }],
    problems,
  });
  const report = managementFromFacts({ open: 4, high: 1, unassigned: 3, sla: 2, problems });
  const serialized = JSON.stringify({ view, report });

  assert.equal(view.customer.risk.basis, 'customer.basisBreached');
  assert.equal(view.customer.risk.count, 2);
  assert.equal(view.customer.name, 'customer.serviceDesk');
  assert.equal(view.customer.incidents[0].id, 'INC-1');
  assert.equal(view.customer.products[0].version, 'customer.versionUnknown');
  assert.equal(report.findings[0].basis, 'customer.basisBreached');
  assert.equal(report.problemStatuses[0].count, 1);
  assert.equal(report.knowledgeStatuses[0].status, 'Pending review');
  assert.equal(report.findings.at(-1).confirmed, 0);
  assert.doesNotMatch(serialized, /probability|%|\b0\.\d+/);
});

test('a customer company comes only from an organization field', () => {
  const issues = [
    {
      key: 'SD-1',
      organization: { id: 'org-1', name: 'Northwind' },
      reporter: { accountId: 'acct-1', name: 'Ada' },
    },
    { key: 'SD-2', summary: 'No organization' },
  ];
  assert.deepEqual(
    organizationsFromIssues(issues).map((item) => [item.id, item.name, item.issues.length]),
    [['org-1', 'Northwind', 1]],
  );
  assert.deepEqual(organizationsFromIssues([issues[1]]), []);
});

test('reporters stay separate from the queue and do not inherit its sla count', () => {
  const issues = [
    {
      key: 'SD-1',
      summary: 'Timeout',
      priority: 'High',
      project: 'Support',
      reporter: { accountId: 'acct-1', name: 'Ada' },
    },
    {
      key: 'SD-2',
      summary: 'Login',
      priority: 'Low',
      project: 'Support',
      reporter: { accountId: 'acct-2', name: 'Bao' },
    },
  ];
  assert.deepEqual(
    reportersFromIssues(issues).map((item) => [item.id, item.name, item.issues.length]),
    [
      ['acct-1', 'Ada', 1],
      ['acct-2', 'Bao', 1],
    ],
  );
  assert.deepEqual(reportersFromIssues([{ key: 'SD-3', summary: 'No reporter' }]), []);

  const view = customerFromFacts({
    customerId: 'acct-1',
    name: 'Ada',
    segment: 'customer.segmentReporter',
    open: 1,
    high: 1,
    unassigned: null,
    sla: null,
    issues: [issues[0]],
    problems: [{ ...problems[0], tickets: ['SD-1'] }],
  });
  assert.equal(view.customer.name, 'Ada');
  assert.equal(view.customer.sla[0].basis, 'customer.basisSlaMissing');
  assert.equal(view.customer.recentProblems[0].problemId, 'PRB-7');
  assert.equal(view.customer.trends[0].count, 1);
  assert.equal(JSON.stringify(view).includes('probability'), false);
});

test('a missing SLA field is omitted instead of shown as zero breaches', () => {
  const report = managementFromFacts({ open: 1, high: 0, unassigned: 0, sla: null, problems: [] });
  assert.equal(report.metrics.some((metric) => metric.key === 'sla'), false);
  assert.equal(report.findings[0].basis, 'customer.basisClear');
  assert.equal(report.findings[1].basis, 'customer.basisSlaMissing');
});

test('customer and report trends count open tickets, linked problems, and repeated summaries', () => {
  const issues = [
    { key: 'SD-1', summary: 'Timeout' },
    { key: 'SD-2', summary: 'Timeout' },
    { key: 'SD-3', summary: 'Login' },
  ];
  const view = customerFromFacts({
    customerId: 'org-1',
    name: 'Northwind',
    open: 3,
    high: 0,
    unassigned: 0,
    sla: 1,
    issues,
    problems: [{ ...problems[0], tickets: ['SD-1'] }],
  });
  const report = managementFromFacts({ open: 3, high: 0, unassigned: 0, sla: 1, problems, issues });
  assert.equal(view.customer.trends.find((item) => item.key === 'open').count, 3);
  assert.equal(view.customer.trends.find((item) => item.key === 'problems').count, 1);
  assert.equal(view.customer.trends.find((item) => item.key === 'repeats').count, 1);
  assert.equal(view.customer.trends[0].basis, 'customer.basisTrendOpen');
  assert.equal(report.trends.find((item) => item.key === 'repeats').count, 1);
  assert.equal(JSON.stringify({ view, report }).includes('probability'), false);
});

test('a localized high priority still marks the customer product degraded', () => {
  const view = customerFromFacts({
    customerId: 'org-1',
    name: 'Northwind',
    open: 1,
    high: 1,
    unassigned: 0,
    sla: 0,
    issues: [{ key: 'ITS-6267', summary: '504', priority: '严重', status: '等待支持', project: 'IT Support' }],
    problems: [],
  });
  assert.equal(view.customer.products[0].status, 'Degraded');
});
