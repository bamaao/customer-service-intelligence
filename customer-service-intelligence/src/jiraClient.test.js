import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createJiraClient, normalizeIssue } from './jiraClient.js';

function route(strings, ...values) {
  return strings.reduce((url, part, index) => url + part + (values[index] ?? ''), '');
}

function response(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test('jira client reads queue counts, issues, and confluence as the user', async () => {
  const calls = [];
  const client = createJiraClient({
    route,
    requestJira: async (url, options) => {
      calls.push({ url, options });
      if (String(url).includes('approximate-count')) {
        return response(200, { count: 7 });
      }
      if (String(url).includes('/search/jql')) {
        return response(200, {
          issues: [
            {
              key: 'SD-3',
              fields: {
                summary: 'Login failed',
                priority: { name: 'High' },
                status: { name: 'Open' },
              },
            },
          ],
        });
      }
      return response(200, {
        key: 'SD-3',
        fields: {
          summary: 'Login failed',
          priority: { name: 'High' },
          status: { name: 'Open' },
          issuetype: { name: 'Incident' },
          project: { name: 'Support' },
          description: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cannot sign in' }] }],
          },
        },
      });
    },
    requestConfluence: async (url) => {
      calls.push({ url });
      return response(200, { results: [{ content: { title: 'Sign-in runbook' } }] });
    },
  });

  assert.equal(await client.count('projectType = service_desk'), 7);
  const issues = await client.search('projectType = service_desk', 50);
  assert.equal(issues[0].key, 'SD-3');
  assert.equal(issues[0].priority, 'High');
  const issue = await client.issue('SD-3');
  assert.equal(issue.description, 'Cannot sign in');
  assert.equal(issue.project, 'Support');
  assert.equal(issue.reporter, undefined);
  const pages = await client.confluence('type = page AND text ~ "login"', 5);
  assert.deepEqual(pages, [{ title: 'Sign-in runbook' }]);
  assert.equal(calls[0].options.method, 'POST');
  assert.match(calls[1].url, /jql=projectType = service_desk/);
  assert.match(calls[1].url, /fields=summary,priority,status,reporter,project,customfield_10002/);
  assert.match(calls[2].url, /fields=summary,description,priority,status,issuetype,project,reporter,assignee,customfield_10002,attachment/);
  assert.match(calls[3].url, /\/wiki\/rest\/api\/search\?cql=/);
});

test('search page keeps the continuation token until the last page', async () => {
  const calls = [];
  const client = createJiraClient({
    route,
    requestJira: async (url) => {
      calls.push(String(url));
      return response(200, {
        isLast: false,
        nextPageToken: 'cursor-2',
        issues: [{ key: 'SD-51', fields: { summary: 'Later', priority: { name: 'Medium' }, status: { name: 'Open' } } }],
      });
    },
  });

  const page = await client.searchPage('projectType = service_desk', { maxResults: 50, nextPageToken: 'cursor-1' });

  assert.match(calls[0], /nextPageToken=cursor-1/);
  assert.match(calls[0], /maxResults=50/);
  assert.match(calls[0], /fields=summary,priority,status,reporter,project,customfield_10002/);
  assert.equal(page.issues[0].key, 'SD-51');
  assert.deepEqual({ nextPageToken: page.nextPageToken, isLast: page.isLast }, { nextPageToken: 'cursor-2', isLast: false });
});

test('issue documents and confluence page bodies are plain text', async () => {
  const calls = [];
  const client = createJiraClient({
    route,
    requestJira: async (url) => {
      calls.push(String(url));
      return response(200, {
        issues: [
          {
            key: 'SD-3',
            fields: {
              summary: 'Timeout',
              project: { name: 'Support' },
              description: {
                type: 'doc',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'HTTP 504' }] }],
              },
            },
          },
        ],
      });
    },
    requestConfluence: async (url) => {
      calls.push(String(url));
      return response(200, {
        id: '99',
        title: '超时排查',
        body: { storage: { value: '<p>连接池耗尽。</p>' } },
      });
    },
  });

  const issues = await client.issueDocuments('projectType = service_desk', 25);
  const page = await client.confluencePage('99');
  assert.equal(issues[0].description, 'HTTP 504');
  assert.equal(issues[0].project, 'Support');
  assert.match(calls[0], /fields=summary,description,issuetype,project/);
  assert.equal(page.text, '连接池耗尽。');
  assert.match(calls[1], /\/wiki\/rest\/api\/content\/99\?expand=body.storage/);
});

test('missing issues are empty and forbidden responses keep their status', async () => {
  const client = createJiraClient({
    route,
    requestJira: async (url) =>
      String(url).includes('/issue/') ? response(404, {}) : response(403, {}),
    requestConfluence: async () => response(403, {}),
  });

  assert.equal(await client.issue('SD-404'), null);
  await assert.rejects(client.count('x'), (error) => error.status === 403);
  await assert.rejects(client.confluence('type = page', 5), (error) => error.status === 403);
});

test('writes a bug link, a ticket comment, a transition, and a confluence draft', async () => {
  const calls = [];
  const client = createJiraClient({
    route,
    requestJira: async (url, options) => {
      calls.push({ url: String(url), method: options?.method, body: options?.body });
      if (String(url).endsWith('/transitions') && !options?.method) {
        return response(200, { transitions: [{ id: '31', name: 'Done', to: { name: 'Done' } }] });
      }
      if (String(url).endsWith('/comment')) {
        return response(201, { id: '10' });
      }
      return response(204, {});
    },
    requestConfluence: async (url, options) => {
      calls.push({ url: String(url), method: options?.method, body: options?.body });
      if (String(url).includes('/wiki/api/v2/spaces')) {
        return response(200, { results: [{ id: '55', key: 'SUP' }] });
      }
      return response(200, { id: '99' });
    },
  });

  assert.equal((await client.linkIssues('SD-1', 'BUG-1')).id, 'SD-1|BUG-1');
  assert.equal((await client.addComment('SD-1', 'Internal note')).id, '10');
  assert.equal((await client.addPublicComment('SD-1', 'We are investigating')).id, '10');
  assert.equal((await client.transition('SD-1', 'Done')).id, '31');
  assert.equal((await client.createDraft({ spaceKey: 'SUP', title: 'Runbook' })).id, '99');
  assert.equal(calls[0].url, '/rest/api/3/issueLink');
  assert.match(calls[1].url, /\/rest\/servicedeskapi\/request\/SD-1\/comment$/);
  assert.match(calls[1].body, /Internal note/);
  assert.match(calls[1].body, /"public":false/);
  assert.match(calls[2].url, /\/rest\/servicedeskapi\/request\/SD-1\/comment$/);
  assert.match(calls[2].body, /"public":true/);
  assert.match(calls[2].body, /We are investigating/);
  assert.match(calls.find((call) => call.method === 'POST' && String(call.url).endsWith('/transitions')).body, /"id":"31"/);
  assert.match(calls.at(-1).body, /"status":"draft"/);
});

test('creates a confluence draft through the current pages API after the classic endpoint is gone', async () => {
  const calls = [];
  const client = createJiraClient({
    route,
    requestConfluence: async (url, options) => {
      calls.push({ url: String(url), method: options?.method || 'GET', body: options?.body });
      if (String(url).includes('/wiki/rest/api/content') && options?.method === 'POST') {
        return response(410, {
          statusCode: 410,
          message: 'This deprecated endpoint has been removed.',
        });
      }
      if (String(url).includes('/wiki/api/v2/spaces')) {
        return response(200, { results: [{ id: '983054', key: 'ITS' }] });
      }
      if (String(url) === '/wiki/api/v2/pages' && options?.method === 'POST') {
        return response(200, { id: '6291457' });
      }
      return response(404, {});
    },
  });

  assert.equal((await client.createDraft({ spaceKey: 'ITS', title: 'Runbook' })).id, '6291457');
  assert.equal(calls.some((call) => call.method === 'POST' && call.url.includes('/wiki/rest/api/content')), false);
  assert.match(calls.find((call) => call.url.includes('/wiki/api/v2/spaces')).url, /keys=ITS/);
  const created = calls.find((call) => call.method === 'POST' && call.url === '/wiki/api/v2/pages');
  assert.equal(JSON.parse(created.body).spaceId, '983054');
  assert.equal(JSON.parse(created.body).status, 'draft');
  assert.equal(JSON.parse(created.body).title, 'Runbook');
});

test('document text is flattened and a reporter is kept when present', () => {
  const issue = normalizeIssue({
    key: 'SD-1',
    fields: {
      description: { type: 'doc', content: [{ type: 'text', text: 'Plain' }] },
      reporter: { accountId: 'acct-1', displayName: 'Ada' },
    },
  });
  assert.equal(issue.description, 'Plain');
  assert.deepEqual(issue.reporter, { accountId: 'acct-1', name: 'Ada' });
  assert.equal(issue.organization, undefined);
  assert.equal(issue.attachments, undefined);
  assert.deepEqual(
    normalizeIssue({
      key: 'SD-3',
      fields: { attachment: [{ id: '10001', filename: 'trace.log', mimeType: 'text/plain', size: 12 }] },
    }).attachments,
    [{ id: '10001', filename: 'trace.log', mimeType: 'text/plain', size: 12 }],
  );
  assert.deepEqual(
    normalizeIssue({
      key: 'SD-2',
      fields: { organization: [{ id: 'org-1', name: 'Northwind' }] },
    }).organization,
    { id: 'org-1', name: 'Northwind' },
  );
  assert.deepEqual(
    normalizeIssue({
      key: 'ITS-6267',
      fields: { customfield_10002: [{ id: 4, name: 'Northwind' }] },
    }).organization,
    { id: '4', name: 'Northwind' },
  );
});

test('a confluence page falls back to the v2 body when the classic read is empty', async () => {
  const calls = [];
  const client = createJiraClient({
    route,
    requestConfluence: async (url) => {
      calls.push(String(url));
      if (String(url).includes('/wiki/api/v2/pages/')) {
        return response(200, {
          id: '5603329',
          title: '订单 API 504 排查',
          body: { storage: { value: '<p>先核对 3.2.1 的连接池。</p>' } },
        });
      }
      return response(404, {});
    },
  });

  const page = await client.confluencePage('5603329');
  assert.equal(page.title, '订单 API 504 排查');
  assert.equal(page.text, '先核对 3.2.1 的连接池。');
  assert.match(calls[0], /\/wiki\/rest\/api\/content\/5603329\?expand=body.storage/);
  assert.match(calls[1], /\/wiki\/api\/v2\/pages\/5603329\?body-format=storage/);
});

test('comments and sla are read as the user, and a missing sla field stays empty', async () => {
  const calls = [];
  const client = createJiraClient({
    route,
    requestJira: async (url) => {
      calls.push(String(url));
      if (String(url).includes('/comment')) {
        return response(200, {
          comments: [
            {
              id: '11',
              author: { displayName: 'Ada' },
              body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Still failing' }] }] },
            },
          ],
        });
      }
      if (String(url).includes('/sla')) {
        return response(200, {
          values: [{ ongoingCycle: { breached: true, remainingTime: { millis: 0 } } }],
        });
      }
      return response(404, {});
    },
  });

  assert.deepEqual(await client.comments('SD-9'), [{ id: '11', author: 'Ada', body: 'Still failing' }]);
  assert.deepEqual(await client.sla('SD-9'), { breached: true, remainingMillis: 0 });
  assert.match(calls[0], /\/rest\/api\/3\/issue\/SD-9\/comment/);
  assert.match(calls[1], /\/rest\/servicedeskapi\/request\/SD-9\/sla/);

  const missing = createJiraClient({
    route,
    requestJira: async () => response(404, {}),
  });
  assert.equal(await missing.sla('SD-9'), null);
});

test('creating a bug posts one issue and returns its key', async () => {
  const calls = [];
  const client = createJiraClient({
    route,
    requestJira: async (url, options) => {
      calls.push({ url: String(url), method: options?.method, body: options?.body });
      return response(201, { key: 'BUG-9' });
    },
    requestConfluence: async () => response(500, {}),
  });

  assert.equal((await client.createIssue({ projectKey: 'SUP', summary: 'Pool exhaustion' })).id, 'BUG-9');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url, '/rest/api/3/issue');
  assert.match(calls[0].body, /"name":"Bug"/);
  assert.match(calls[0].body, /Pool exhaustion/);
});

test('jira client lists every visible project page', async () => {
  const calls = [];
  const client = createJiraClient({
    route,
    requestJira: async (url) => {
      calls.push(String(url));
      if (String(url).includes('startAt=2')) {
        return response(200, {
          values: [{ key: 'ITO', name: 'IT Ops', projectTypeKey: 'service_desk' }],
          isLast: true,
        });
      }
      return response(200, {
        values: [
          { key: 'ITS', name: 'IT Support', projectTypeKey: 'service_desk' },
          { key: 'PLAT', name: 'Platform', projectTypeKey: 'software' },
        ],
        isLast: false,
      });
    },
  });

  assert.deepEqual(await client.projects(), [
    { key: 'ITS', name: 'IT Support', projectTypeKey: 'service_desk' },
    { key: 'PLAT', name: 'Platform', projectTypeKey: 'software' },
    { key: 'ITO', name: 'IT Ops', projectTypeKey: 'service_desk' },
  ]);
  assert.match(calls[0], /\/rest\/api\/3\/project\/search\?/);
  assert.match(calls[1], /startAt=2/);
});
