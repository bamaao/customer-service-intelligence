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
    ...(fields.assignee?.accountId
      ? {
          assignee: {
            accountId: fields.assignee.accountId,
            name: fields.assignee.displayName || fields.assignee.accountId,
          },
        }
      : {}),
    ...organizationFrom(fields.organization || fields.customfield_10002),
    ...attachmentsFrom(fields.attachment),
  };
}

function attachmentsFrom(value) {
  const attachments = (Array.isArray(value) ? value : [])
    .map((item) => ({
      id: item?.id ? String(item.id) : '',
      filename: item?.filename || '',
      mimeType: item?.mimeType || '',
      size: Number(item?.size) || 0,
    }))
    .filter((item) => item.id && item.filename);
  return attachments.length ? { attachments } : {};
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
    async projects() {
      const projects = [];
      let startAt = 0;
      for (;;) {
        const response = await requestJira(
          urlRoute`/rest/api/3/project/search?maxResults=50&startAt=${startAt}`,
          { headers: { Accept: 'application/json' } },
        );
        const body = await readJson(response);
        const values = Array.isArray(body?.values) ? body.values : [];
        for (const item of values) {
          if (!item?.key) {
            continue;
          }
          projects.push({
            key: String(item.key).toUpperCase(),
            name: item.name || String(item.key),
            projectTypeKey: item.projectTypeKey || '',
          });
        }
        if (body?.isLast !== false || values.length === 0) {
          break;
        }
        startAt += values.length;
      }
      return projects;
    },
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
      const page = await this.searchPage(jql, { maxResults });
      return page.issues;
    },
    async searchPage(jql, { maxResults, nextPageToken } = {}) {
      const path = nextPageToken
        ? urlRoute`/rest/api/3/search/jql?jql=${jql}&maxResults=${maxResults}&nextPageToken=${nextPageToken}&fields=summary,priority,status,reporter,project,customfield_10002`
        : urlRoute`/rest/api/3/search/jql?jql=${jql}&maxResults=${maxResults}&fields=summary,priority,status,reporter,project,customfield_10002`;
      const response = await requestJira(path, { headers: { Accept: 'application/json' } });
      const body = await readJson(response);
      const issues = (body?.issues ?? []).map(normalizeIssue);
      const token = typeof body?.nextPageToken === 'string' && body.nextPageToken ? body.nextPageToken : null;
      const isLast = typeof body?.isLast === 'boolean' ? body.isLast : !token;
      return { issues, nextPageToken: isLast ? null : token, isLast };
    },
    async issue(key) {
      const response = await requestJira(
        urlRoute`/rest/api/3/issue/${key}?fields=summary,description,priority,status,issuetype,project,reporter,assignee,customfield_10002,attachment`,
        { headers: { Accept: 'application/json' } },
      );
      const body = await readJson(response);
      return body ? normalizeIssue(body) : null;
    },
    async comments(key) {
      const response = await requestJira(urlRoute`/rest/api/3/issue/${key}/comment`, {
        headers: { Accept: 'application/json' },
      });
      const body = await readJson(response);
      return (body?.comments ?? []).map((item) => ({
        id: String(item.id ?? ''),
        author: item.author?.displayName || '',
        body: adfToText(item.body).trim(),
      }));
    },
    async sla(key) {
      try {
        const response = await requestJira(urlRoute`/rest/servicedeskapi/request/${key}/sla`, {
          headers: { Accept: 'application/json' },
        });
        const body = await readJson(response);
        const cycle = (body?.values ?? [])
          .map((item) => item.ongoingCycle || item.completedCycles?.[0])
          .find(Boolean);
        if (!cycle) {
          return null;
        }
        return {
          breached: Boolean(cycle.breached),
          remainingMillis: Number.isFinite(cycle.remainingTime?.millis) ? cycle.remainingTime.millis : null,
        };
      } catch (error) {
        if (error?.status === 400 || error?.status === 401 || error?.status === 403 || error?.status === 404) {
          return null;
        }
        throw error;
      }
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
      const found = await this.confluenceSearch(cql, { limit, start: 0 });
      return found.pages;
    },
    async confluenceSearch(cql, { limit = 25, start = 0 } = {}) {
      const response = await requestConfluence(
        urlRoute`/wiki/rest/api/search?cql=${cql}&limit=${limit}&start=${start}`,
        { headers: { Accept: 'application/json' } },
      );
      const body = await readJson(response);
      const pages = normalizePages(body);
      const offset = Number.isInteger(body?.start) ? body.start : start;
      const total = Number.isInteger(body?.totalSize) ? body.totalSize : null;
      return {
        pages,
        start: offset,
        limit,
        total,
        hasMore: total == null ? pages.length === limit : offset + pages.length < total,
      };
    },
    async confluencePage(id) {
      const classic = await readConfluenceBody(
        requestConfluence,
        urlRoute`/wiki/rest/api/content/${id}?expand=body.storage`,
        id,
      );
      if (classic?.text) {
        return classic;
      }
      return readConfluenceBody(
        requestConfluence,
        urlRoute`/wiki/api/v2/pages/${id}?body-format=storage`,
        id,
      );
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
      return postServiceDeskComment(requestJira, urlRoute, issueKey, text, true);
    },
    async addComment(issueKey, text) {
      return postServiceDeskComment(requestJira, urlRoute, issueKey, text, false);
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
      const spaceResponse = await requestConfluence(urlRoute`/wiki/api/v2/spaces?keys=${spaceKey}`, {
        headers: { Accept: 'application/json' },
      });
      const spaces = await readJson(spaceResponse);
      const spaceId = spaces?.results?.[0]?.id;
      if (!spaceId) {
        throw productError({ status: 404 });
      }
      const response = await requestConfluence(urlRoute`/wiki/api/v2/pages`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spaceId: String(spaceId),
          status: 'draft',
          title,
          body: { representation: 'storage', value: `<p>${safe}</p>` },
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

async function readConfluenceBody(requestConfluence, path, id) {
  try {
    const response = await requestConfluence(path, { headers: { Accept: 'application/json' } });
    const body = await readJson(response);
    if (!body) {
      return null;
    }
    const webui = body?._links?.webui;
    const storage = body.body?.storage?.value || body.body?.value || '';
    return {
      id: String(body.id ?? id),
      title: body.title ?? '',
      text: stripHtml(storage),
      ...(typeof webui === 'string' && webui ? { url: webui } : {}),
    };
  } catch {
    return null;
  }
}

async function postServiceDeskComment(requestJira, urlRoute, issueKey, text, isPublic) {
  const response = await requestJira(urlRoute`/rest/servicedeskapi/request/${issueKey}/comment`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: text, public: isPublic }),
  });
  const body = await readJson(response);
  return { id: String(body?.id ?? '') };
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
