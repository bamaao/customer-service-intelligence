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
    ...(fields.reporter?.accountId
      ? {
          reporter: {
            accountId: fields.reporter.accountId,
            name: fields.reporter.displayName || fields.reporter.accountId,
          },
        }
      : {}),
    ...organizationFrom(fields.organization),
  };
}

function organizationFrom(value) {
  const organization = Array.isArray(value) ? value[0] : value;
  const id = organization?.id || organization?.name;
  if (!id) {
    return {};
  }
  return {
    organization: {
      id: String(id),
      name: organization.name || String(id),
    },
  };
}

export function stripHtml(value) {
  return String(value ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizePages(body) {
  return (body?.results ?? [])
    .map((item) => {
      const title = item.content?.title || item.title || '';
      const id = item.content?.id ? String(item.content.id) : '';
      const url = typeof item.url === 'string' ? item.url : '';
      const excerpt = stripHtml(item.excerpt || '');
      return {
        title,
        ...(id ? { id } : {}),
        ...(url ? { url } : {}),
        ...(excerpt ? { excerpt } : {}),
      };
    })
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
        urlRoute`/rest/api/3/search/jql?jql=${jql}&maxResults=${maxResults}&fields=summary,priority,status,reporter`,
        { headers: { Accept: 'application/json' } },
      );
      const body = await readJson(response);
      return (body?.issues ?? []).map(normalizeIssue);
    },
    async issue(key) {
      const response = await requestJira(
        urlRoute`/rest/api/3/issue/${key}?fields=summary,description,priority,status,issuetype,project,reporter`,
        { headers: { Accept: 'application/json' } },
      );
      const body = await readJson(response);
      return body ? normalizeIssue(body) : null;
    },
    async issueDocuments(jql, maxResults) {
      const response = await requestJira(
        urlRoute`/rest/api/3/search/jql?jql=${jql}&maxResults=${maxResults}&fields=summary,description,issuetype,project`,
        { headers: { Accept: 'application/json' } },
      );
      const body = await readJson(response);
      return (body?.issues ?? []).map(normalizeIssue);
    },
    async confluence(cql, limit) {
      const response = await requestConfluence(
        urlRoute`/wiki/rest/api/search?cql=${cql}&limit=${limit}`,
        { headers: { Accept: 'application/json' } },
      );
      const body = await readJson(response);
      return normalizePages(body);
    },
    async confluencePage(id) {
      const response = await requestConfluence(
        urlRoute`/wiki/rest/api/content/${id}?expand=body.storage`,
        { headers: { Accept: 'application/json' } },
      );
      const body = await readJson(response);
      if (!body) {
        return null;
      }
      const webui = body?._links?.webui;
      return {
        id: String(body.id ?? id),
        title: body.title ?? '',
        text: stripHtml(body.body?.storage?.value),
        ...(typeof webui === 'string' && webui ? { url: webui } : {}),
      };
    },
    async linkIssues(outwardKey, inwardKey) {
      const response = await requestJira(urlRoute`/rest/api/3/issueLink`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: { name: 'Relates' },
          inwardIssue: { key: inwardKey },
          outwardIssue: { key: outwardKey },
        }),
      });
      if (!response.ok) {
        throw productError(response);
      }
      return { id: `${outwardKey}|${inwardKey}` };
    },
    async addPublicComment(issueKey, text) {
      const response = await requestJira(urlRoute`/rest/servicedeskapi/request/${issueKey}/comment`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: text, public: true }),
      });
      const body = await readJson(response);
      return { id: String(body?.id ?? '') };
    },
    async addComment(issueKey, text) {
      const response = await requestJira(urlRoute`/rest/api/3/issue/${issueKey}/comment`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          body: {
            type: 'doc',
            version: 1,
            content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
          },
        }),
      });
      const body = await readJson(response);
      return { id: String(body?.id ?? issueKey) };
    },
    async transition(issueKey, statusName) {
      const listed = await requestJira(urlRoute`/rest/api/3/issue/${issueKey}/transitions`, {
        headers: { Accept: 'application/json' },
      });
      const body = await readJson(listed);
      const wanted = statusName.toLowerCase();
      const match = (body?.transitions ?? []).find(
        (item) => item.name?.toLowerCase() === wanted || item.to?.name?.toLowerCase() === wanted,
      );
      if (!match) {
        throw productError({ status: 404 });
      }
      const response = await requestJira(urlRoute`/rest/api/3/issue/${issueKey}/transitions`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ transition: { id: match.id } }),
      });
      if (!response.ok) {
        throw productError(response);
      }
      return { id: String(match.id) };
    },
    async createDraft({ spaceKey, title }) {
      const safe = String(title).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      const response = await requestConfluence(urlRoute`/wiki/rest/api/content`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'page',
          title,
          space: { key: spaceKey },
          status: 'draft',
          body: { storage: { value: `<p>${safe}</p>`, representation: 'storage' } },
        }),
      });
      const body = await readJson(response);
      return { id: String(body?.id ?? '') };
    },
    async createIssue({ projectKey, summary }) {
      const response = await requestJira(urlRoute`/rest/api/3/issue`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            project: { key: projectKey },
            summary,
            issuetype: { name: 'Bug' },
          },
        }),
      });
      const body = await readJson(response);
      return { id: String(body?.key ?? '') };
    },
  };
}

export function createActionWriter(jira) {
  return {
    linkBug: ({ outwardKey, inwardKey }) => jira.linkIssues(outwardKey, inwardKey),
    addNote: ({ issueKey, body }) => jira.addComment(issueKey, body),
    replyCustomer: ({ issueKey, body }) => jira.addPublicComment(issueKey, body),
    changeStatus: ({ issueKey, status }) => jira.transition(issueKey, status),
    createDraft: (draft) => jira.createDraft(draft),
    createBug: ({ projectKey, summary }) => jira.createIssue({ projectKey, summary }),
  };
}
