const PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9]+$/;

export function normalizeProjectKeys(value, fallback = []) {
  const raw = Array.isArray(value) ? value : String(value ?? '').split(/[,\s]+/);
  const keys = [
    ...new Set(
      raw
        .map((item) => String(item ?? '').trim().toUpperCase())
        .filter((key) => PROJECT_KEY_PATTERN.test(key)),
    ),
  ];
  return keys.length > 0 ? keys : [...fallback];
}

export function projectClause(projectKeys = []) {
  const keys = normalizeProjectKeys(projectKeys);
  if (keys.length === 0) {
    return null;
  }
  return keys.length === 1 ? `project = ${keys[0]}` : `project in (${keys.join(', ')})`;
}

function scopedJql(projectKeys, suffix) {
  const clause = projectClause(projectKeys);
  return clause ? `${clause} AND ${suffix}` : null;
}

export function openJql(projectKeys = []) {
  return scopedJql(projectKeys, 'resolution is EMPTY');
}

export function highJql(projectKeys = []) {
  const open = openJql(projectKeys);
  return open ? `${open} AND priority in (High, Highest)` : null;
}

export function unassignedJql(projectKeys = []) {
  const open = openJql(projectKeys);
  return open ? `${open} AND assignee is EMPTY` : null;
}

export function slaJql(projectKeys = []) {
  const open = openJql(projectKeys);
  return open ? `${open} AND "Time to resolution" = breached()` : null;
}

export function queueListJql(projectKeys = []) {
  const open = openJql(projectKeys);
  return open ? `${open} ORDER BY updated DESC` : null;
}

// Rows shown on one table page. The table renders numbered pages from the full queue.
export const WORKSPACE_ROWS_PER_PAGE = 20;
// Ceiling of GET /rest/api/3/search/jql. The call may return fewer rows when fields are requested.
export const JIRA_SEARCH_MAX_RESULTS = 5000;

const KEY_PATTERN = /^[A-Z][A-Z0-9]+-\d+$/i;

export function searchTerms(summary, description = '') {
  const source = String(summary ?? '');
  const text = `${source}\n${description ?? ''}`;
  const version = text.match(/(?:^|[^\d.])v?(\d+\.\d+\.\d+)(?!\d)/i)?.[1];
  const error = (text.match(/\bHTTP\s*([45]\d{2})\b/i) || text.match(/\b([45]\d{2})\b/))?.[1];
  const words = source
    .replace(/v?(\d+\.\d+\.\d+)/gi, ' $1 ')
    .split(/[^\p{L}\p{N}.]+/u)
    .map((term) => term.replace(/^\.+|\.+$/g, ''))
    .filter((term) => /^\d+\.\d+\.\d+$/.test(term) || (term.length >= 2 && !/^\d+$/.test(term)));
  if (version && error) {
    const product = words.find((term) => term !== version && !/^\d+\.\d+\.\d+$/.test(term));
    return [product, version, error].filter(Boolean);
  }
  return words.slice(0, 5);
}

function escapePhrase(value) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function similarJql(key, summary, description = '', projectKeys = []) {
  if (!KEY_PATTERN.test(String(key ?? ''))) {
    return null;
  }
  const terms = searchTerms(summary, description);
  const clause = projectClause(projectKeys);
  if (terms.length === 0 || !clause) {
    return null;
  }
  return `${clause} AND text ~ "${escapePhrase(terms.join(' '))}" AND key != ${key} ORDER BY updated DESC`;
}

export function bugJql(summary, description = '') {
  const terms = searchTerms(summary, description);
  if (terms.length === 0) {
    return null;
  }
  return `issuetype in (Bug, 缺陷) AND text ~ "${escapePhrase(terms.join(' '))}" ORDER BY updated DESC`;
}

export function incidentJql(summary, description = '', projectKeys = []) {
  const terms = searchTerms(summary, description);
  const clause = projectClause(projectKeys);
  if (terms.length === 0 || !clause) {
    return null;
  }
  return `${clause} AND issuetype in (Incident, "[System] Incident") AND text ~ "${escapePhrase(terms.join(' '))}" ORDER BY updated DESC`;
}

export function observeTicket({ summary = '', description = '' } = {}) {
  const observations = [];
  const symptom = String(summary || '').trim();
  if (symptom) {
    observations.push({ label: 'ticket.symptom', value: symptom, basis: 'ticket.observedText' });
  }
  const text = `${summary || ''}\n${description || ''}`;
  const version = text.match(/(?:^|[^\d.])v?(\d+\.\d+\.\d+)(?!\d)/i);
  if (version) {
    observations.push({ label: 'ticket.version', value: version[1], basis: 'ticket.observedText' });
  }
  const http = text.match(/\bHTTP\s*([45]\d{2})\b/i) || text.match(/\b([45]\d{2})\b/);
  if (http) {
    observations.push({ label: 'ticket.error', value: http[1], basis: 'ticket.observedText' });
  }
  const environment = text.match(/\b(production|staging|prod|stage)\b/i);
  if (environment) {
    observations.push({
      label: 'ticket.environment',
      value: environment[1].toLowerCase(),
      basis: 'ticket.observedText',
    });
  }
  return observations;
}

export function confluenceCql(summary, description = '') {
  const terms = searchTerms(summary, description);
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

export function isHighPriority(priority) {
  const value = String(priority || '');
  return /^(High|Highest|Critical)$/i.test(value) || value === '高' || value === '最高' || value === '严重';
}

export function isWaitingStatus(status) {
  return /wait|等待/i.test(String(status || ''));
}

export function ticketSlaRisk({ issue = {}, sla = null } = {}) {
  const reasons = [];
  if (sla?.breached) {
    reasons.push('ticket.basisSlaBreached');
  } else if (Number.isFinite(sla?.remainingMillis) && sla.remainingMillis <= 4 * 60 * 60 * 1000) {
    reasons.push('ticket.basisSlaSoon');
  }
  if (isHighPriority(issue.priority)) {
    reasons.push('ticket.basisHigh');
  }
  if (!issue.assignee) {
    reasons.push('ticket.basisUnassigned');
  }
  if (isWaitingStatus(issue.status)) {
    reasons.push('ticket.basisWaiting');
  }
  return {
    level: reasons.includes('ticket.basisSlaBreached') ? 'breached' : reasons.length ? 'watch' : 'clear',
    reasons,
    basis: 'ticket.slaRuleBasis',
    prediction: false,
    slaAvailable: sla != null,
  };
}

export function buildLiveTicket({ issue, similar = [], bugs = [], incidents = [], pages = [], comments = [], sla = null }) {
  const evidence = [];
  if (similar.length > 0) {
    evidence.push({
      title: 'ticket.similarTickets',
      detail: similar.map((item) => `${item.key} · ${item.summary}`).join(' · '),
      locator: similar.map((item) => item.key).join(', '),
    });
  }
  if (bugs.length > 0) {
    evidence.push({
      title: 'ticket.bugs',
      detail: bugs.map((item) => `${item.key} · ${item.summary}`).join(' · '),
      locator: bugs.map((item) => item.key).join(', '),
    });
  }
  if (incidents.length > 0) {
    evidence.push({
      title: 'ticket.incidents',
      detail: incidents.map((item) => `${item.key} · ${item.summary}`).join(' · '),
      locator: incidents.map((item) => item.key).join(', '),
    });
  }
  if (issue.attachments?.length) {
    evidence.push({
      title: 'ticket.attachments',
      detail: issue.attachments.map((item) => item.filename).join(' · '),
      locator: issue.attachments.map((item) => item.id).join(', '),
    });
  }
  if (pages.length > 0) {
    const locators = pages.map((page) => page.url || (page.id ? `page:${page.id}` : '')).filter(Boolean);
    evidence.push({
      title: 'ticket.confluencePages',
      detail: pages.map((page) => page.title).filter(Boolean).join(' · '),
      ...(locators.length ? { locator: locators.join(' · ') } : {}),
    });
  }
  const context = [
    issue.project ? { label: 'field.project', value: issue.project } : null,
    issue.status ? { label: 'field.status', value: issue.status } : null,
    issue.issueType ? { label: 'field.issueType', value: issue.issueType } : null,
    issue.organization?.name ? { label: 'field.organization', value: issue.organization.name } : null,
  ].filter(Boolean);
  return {
    found: true,
    ticket: {
      key: issue.key,
      summary: issue.summary,
      ...(issue.priority ? { priority: issue.priority } : {}),
      context,
      description: issue.description ?? '',
      understanding: observeTicket(issue),
      evidence,
      comments,
      ...(issue.attachments?.length ? { attachments: issue.attachments } : {}),
      slaRisk: ticketSlaRisk({ issue, sla }),
    },
  };
}

async function listEntireQueue(jira, projectKeys) {
  const issues = [];
  let nextPageToken;
  const listJql = queueListJql(projectKeys);
  if (!listJql) {
    return issues;
  }
  for (;;) {
    const page = typeof jira.searchPage === 'function'
      ? await jira.searchPage(listJql, {
          maxResults: JIRA_SEARCH_MAX_RESULTS,
          ...(nextPageToken ? { nextPageToken } : {}),
        })
      : {
          issues: await jira.search(listJql, JIRA_SEARCH_MAX_RESULTS),
          nextPageToken: null,
          isLast: true,
        };
    const batch = page.issues || [];
    issues.push(...batch);
    if (page.isLast !== false || !page.nextPageToken || batch.length === 0 || page.nextPageToken === nextPageToken) {
      break;
    }
    nextPageToken = page.nextPageToken;
  }
  return issues;
}

export async function loadQueueFacts(jira, projectKeys = []) {
  const keys = normalizeProjectKeys(projectKeys);
  if (keys.length === 0) {
    return { open: 0, high: 0, unassigned: 0, sla: null, issues: [] };
  }
  const [open, high, unassigned, sla, issues] = await Promise.all([
    jira.count(openJql(keys)),
    jira.count(highJql(keys)),
    jira.count(unassignedJql(keys)),
    optionalCount(jira, slaJql(keys)),
    listEntireQueue(jira, keys),
  ]);
  return { open, high, unassigned, sla, issues };
}

export async function loadLiveWorkspace(jira, projectKeys = []) {
  return workspaceFromCounts(await loadQueueFacts(jira, projectKeys));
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
