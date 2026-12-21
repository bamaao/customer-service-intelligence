import { isHighPriority } from './queue.js';

export function riskFromFacts({ sla, high, unassigned, problems = [] } = {}) {
  const openProblems = problems.filter((item) => item.status !== 'Closed' && item.status !== 'Resolved');
  if (sla > 0) {
    return { label: 'customer.riskBreached', basis: 'customer.basisBreached', count: sla, tone: 'removed' };
  }
  if (high > 0) {
    return { label: 'customer.riskHigh', basis: 'customer.basisHigh', count: high, tone: 'warning' };
  }
  if (unassigned > 0) {
    return { label: 'customer.riskUnassigned', basis: 'customer.basisUnassigned', count: unassigned, tone: 'warning' };
  }
  if (openProblems.length > 0) {
    return {
      label: 'customer.riskInvestigating',
      basis: 'customer.basisInvestigating',
      count: openProblems.length,
      tone: 'inprogress',
    };
  }
  return { label: 'customer.riskClear', basis: 'customer.basisClear', count: 0, tone: 'success' };
}

export function organizationsFromIssues(issues = []) {
  const groups = new Map();
  for (const issue of issues) {
    const organization = issue.organization;
    const id = organization?.id || organization?.name;
    if (!id) {
      continue;
    }
    const current = groups.get(id) || {
      id,
      name: organization.name || id,
      issues: [],
    };
    current.issues.push(issue);
    groups.set(id, current);
  }
  return [...groups.values()];
}

export function reportersFromIssues(issues = []) {
  const groups = new Map();
  for (const issue of issues) {
    const accountId = issue.reporter?.accountId;
    if (!accountId) {
      continue;
    }
    const current = groups.get(accountId) || {
      id: accountId,
      name: issue.reporter.name || accountId,
      issues: [],
    };
    current.issues.push(issue);
    groups.set(accountId, current);
  }
  return [...groups.values()];
}

export function customerFromFacts({
  customerId,
  name,
  segment,
  plan,
  open,
  high,
  unassigned,
  sla,
  issues = [],
  problems = [],
}) {
  const openProblems = problems.filter((item) => item.status !== 'Closed' && item.status !== 'Resolved');
  const risk = riskFromFacts({ sla, high, unassigned, problems });
  return {
    found: true,
    source: { kind: 'jsm' },
    customer: {
      id: customerId || 'service-desk',
      name: name || 'customer.serviceDesk',
      segment: segment || 'customer.segmentQueue',
      plan: plan || 'customer.planVisible',
      status: sla > 0 ? 'At risk' : 'Active',
      statusTone: sla > 0 ? 'warning' : 'success',
      metrics: [
        { key: 'tickets', label: 'customer.metricOpen', value: open },
        { key: 'high', label: 'customer.metricHigh', value: high },
        { key: 'problems', label: 'customer.metricProblems', value: openProblems.length },
      ],
      products: productsFromIssues(issues),
      recentProblems: openProblems.map((item) => ({
        summary: item.summary || item.id,
        problemId: item.id,
      })),
      incidents: openProblems.flatMap((item) =>
        (item.evidence || [])
          .filter((evidence) => evidence.evidenceType === 'incident')
          .map((evidence) => ({
            id: evidence.sourceObjectId,
            summary: evidence.summary,
            problemId: item.id,
          })),
      ),
      sla: slaRows(sla),
      risk,
      trends: trendsFromFacts({ issues, problems }),
    },
  };
}

function trendsFromFacts({ issues = [], problems = [] } = {}) {
  const summaries = issues.map((item) => String(item.summary || '').toLowerCase());
  const repeats = summaries.filter((summary, index) => summary && summaries.indexOf(summary) !== index).length;
  return [
    { key: 'open', label: 'customer.trendOpen', count: issues.length, basis: 'customer.basisTrendOpen' },
    { key: 'problems', label: 'customer.trendProblems', count: problems.length, basis: 'customer.basisTrendProblems' },
    { key: 'repeats', label: 'customer.trendRepeats', count: repeats, basis: 'customer.basisTrendRepeats' },
  ];
}

export function managementFromFacts({ open, high, unassigned, sla, problems = [], issues = [] }) {
  const openProblems = problems.filter((item) => item.status !== 'Closed' && item.status !== 'Resolved');
  const hypotheses = problems.flatMap((item) => item.hypotheses || []);
  const confirmed = hypotheses.filter((item) => item.status === 'Confirmed').length;
  const findings = [riskFromFacts({ sla, high, unassigned, problems })];
  if (sla == null) {
    findings.push({
      label: 'customer.slaUnavailable',
      basis: 'customer.basisSlaMissing',
      count: 0,
      tone: 'default',
    });
  }
  if (hypotheses.length > 0) {
    findings.push({
      label: 'report.hypotheses',
      basis: 'report.basisHypotheses',
      count: hypotheses.length - confirmed,
      confirmed,
      tone: 'inprogress',
    });
  }
  return {
    source: { kind: 'jsm' },
    metrics: [
      { key: 'open', label: 'workspace.metricOpen', value: open },
      { key: 'high', label: 'workspace.metricHigh', value: high },
      { key: 'unassigned', label: 'workspace.metricUnassigned', value: unassigned },
      ...(sla == null ? [] : [{ key: 'sla', label: 'workspace.metricSla', value: sla }]),
      { key: 'problems', label: 'customer.metricProblems', value: openProblems.length },
    ],
    findings,
    problemStatuses: countBy(problems, (item) => item.status || 'Investigating'),
    knowledgeStatuses: countBy(
      problems.flatMap((item) => item.knowledge || []),
      (item) => item.status,
    ),
    trends: trendsFromFacts({ issues, problems }),
  };
}

function productsFromIssues(issues) {
  const groups = new Map();
  for (const issue of issues) {
    const name = issue.project || 'customer.unknownProject';
    const current = groups.get(name) || { name, high: false };
    if (isHighPriority(issue.priority)) {
      current.high = true;
    }
    groups.set(name, current);
  }
  return [...groups.values()].map((item) => ({
    name: item.name,
    version: 'customer.versionUnknown',
    status: item.high ? 'Degraded' : 'Healthy',
    tone: item.high ? 'warning' : 'success',
  }));
}

function slaRows(sla) {
  if (sla == null) {
    return [
      {
        product: 'customer.slaName',
        status: 'customer.slaUnavailable',
        tone: 'neutral',
        basis: 'customer.basisSlaMissing',
        count: 0,
      },
    ];
  }
  if (sla > 0) {
    return [
      {
        product: 'customer.slaName',
        status: 'customer.slaBreached',
        tone: 'warning',
        basis: 'customer.basisBreached',
        count: sla,
      },
    ];
  }
  return [
    {
      product: 'customer.slaName',
      status: 'Met',
      tone: 'success',
      basis: 'customer.basisSlaMet',
      count: 0,
    },
  ];
}

function countBy(items, keyFor) {
  const counts = new Map();
  for (const item of items) {
    const key = keyFor(item);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()].map(([status, count]) => ({ status, count }));
}
