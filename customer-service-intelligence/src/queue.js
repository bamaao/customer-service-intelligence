export const OPEN_JQL = 'projectType = service_desk AND resolution is EMPTY';
export const HIGH_JQL = `${OPEN_JQL} AND priority in (High, Highest)`;
export const UNASSIGNED_JQL = `${OPEN_JQL} AND assignee is EMPTY`;
export const SLA_JQL = `${OPEN_JQL} AND "Time to resolution" = breached()`;
export const QUEUE_LIST_JQL = `${OPEN_JQL} ORDER BY updated DESC`;

const KEY_PATTERN = /^[A-Z][A-Z0-9]+-\d+$/i;

export function searchTerms(summary) {
  return String(summary ?? '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((term) => term.length >= 2 && !/^\d+$/.test(term))
    .slice(0, 5);
}

function escapePhrase(value) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function similarJql(key, summary) {
  if (!KEY_PATTERN.test(String(key ?? ''))) {
    return null;
  }
  const terms = searchTerms(summary);
  if (terms.length === 0) {
    return null;
  }
  return `text ~ "${escapePhrase(terms.join(' '))}" AND key != ${key} ORDER BY updated DESC`;
}

export function confluenceCql(summary) {
  const terms = searchTerms(summary);
  if (terms.length === 0) {
    return null;
  }
  return `type = page AND text ~ "${escapePhrase(terms.join(' '))}"`;
}

export function adfToText(node) {
  if (node == null) {
    return '';
  }
  if (typeof node === 'string') {
    return node;
  }
  if (node.type === 'text') {
    return node.text ?? '';
  }
  if (node.type === 'hardBreak') {
    return '\n';
  }
  const children = Array.isArray(node.content) ? node.content.map(adfToText).join('') : '';
  if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'listItem') {
    return children.endsWith('\n') ? children : `${children}\n`;
  }
  return children;
}

export function workspaceFromCounts({ open, high, unassigned, sla, issues }) {
  const metrics = [
    { key: 'open', label: 'workspace.metricOpen', value: open, tone: 'default' },
    { key: 'high', label: 'workspace.metricHigh', value: high, tone: 'danger' },
  ];
  if (sla != null) {
    metrics.push({ key: 'sla', label: 'workspace.metricSla', value: sla, tone: 'warning' });
  }
  metrics.push({
    key: 'unassigned',
    label: 'workspace.metricUnassigned',
    value: unassigned,
    tone: 'default',
  });
  return {
    metrics,
    tickets: issues.map((issue) => ({
      key: issue.key,
      summary: issue.summary,
      priority: issue.priority || 'Medium',
      status: issue.status || 'Open',
    })),
    insight: null,
  };
}

export function buildLiveTicket({ issue, similar, pages }) {
  const evidence = [];
  if (similar.length > 0) {
    evidence.push({
      title: 'ticket.similarTickets',
      detail: similar.map((item) => `${item.key} · ${item.summary}`).join(' · '),
    });
  }
  if (pages.length > 0) {
    evidence.push({
      title: 'ticket.confluencePages',
      detail: pages.map((page) => page.title).filter(Boolean).join(' · '),
    });
  }
  const context = [
    issue.project ? { label: 'field.project', value: issue.project } : null,
    issue.status ? { label: 'field.status', value: issue.status } : null,
    issue.issueType ? { label: 'field.issueType', value: issue.issueType } : null,
  ].filter(Boolean);
  return {
    found: true,
    ticket: {
      key: issue.key,
      summary: issue.summary,
      ...(issue.priority ? { priority: issue.priority } : {}),
      context,
      description: issue.description ?? '',
      understanding: [],
      evidence,
    },
  };
}

export async function loadQueueFacts(jira) {
  const [open, high, unassigned, sla, issues] = await Promise.all([
    jira.count(OPEN_JQL),
    jira.count(HIGH_JQL),
    jira.count(UNASSIGNED_JQL),
    optionalCount(jira, SLA_JQL),
    jira.search(QUEUE_LIST_JQL, 10),
  ]);
  return { open, high, unassigned, sla, issues };
}

export async function loadLiveWorkspace(jira) {
  return workspaceFromCounts(await loadQueueFacts(jira));
}

async function optionalCount(jira, jql) {
  try {
    return await jira.count(jql);
  } catch (error) {
    if (error?.status === 400) {
      return null;
    }
    throw error;
  }
}
