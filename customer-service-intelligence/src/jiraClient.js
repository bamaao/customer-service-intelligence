import api, { route } from '@forge/api';
import { adfToText } from './queue.js';

export function permissionDenied(error) {
  return error?.status === 401 || error?.status === 403;
}

function productError(response) {
  const error = new Error(`atlassian returned ${response.status}`);
  error.status = response.status;
  return error;
}

async function readJson(response) {
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw productError(response);
  }
  return response.json();
}

export function normalizeIssue(issue) {
  const fields = issue?.fields ?? {};
  return {
    key: issue?.key ?? '',
    summary: fields.summary ?? '',
    priority: fields.priority?.name ?? '',
    status: fields.status?.name ?? '',
    description: adfToText(fields.description).trim(),
    issueType: fields.issuetype?.name ?? '',
    project: fields.project?.name ?? '',
  };
}

export function normalizePages(body) {
  return (body?.results ?? [])
    .map((item) => ({ title: item.content?.title || item.title || '' }))
    .filter((item) => item.title);
}

export function createJiraClient({
  requestJira = (...args) => api.asUser().requestJira(...args),
  requestConfluence = (...args) => api.asUser().requestConfluence(...args),
  route: urlRoute = route,
} = {}) {
  return {
    async count(jql) {
      const response = await requestJira(urlRoute`/rest/api/3/search/approximate-count`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ jql }),
      });
      const body = await readJson(response);
      return body?.count ?? 0;
    },
    async search(jql, maxResults) {
      const response = await requestJira(
        urlRoute`/rest/api/3/search/jql?jql=${jql}&maxResults=${maxResults}&fields=summary,priority,status`,
        { headers: { Accept: 'application/json' } },
      );
      const body = await readJson(response);
      return (body?.issues ?? []).map(normalizeIssue);
    },
    async issue(key) {
      const response = await requestJira(
        urlRoute`/rest/api/3/issue/${key}?fields=summary,description,priority,status,issuetype,project`,
        { headers: { Accept: 'application/json' } },
      );
      const body = await readJson(response);
      return body ? normalizeIssue(body) : null;
    },
    async confluence(cql, limit) {
      const response = await requestConfluence(
        urlRoute`/wiki/rest/api/search?cql=${cql}&limit=${limit}`,
        { headers: { Accept: 'application/json' } },
      );
      const body = await readJson(response);
      return normalizePages(body);
    },
  };
}
