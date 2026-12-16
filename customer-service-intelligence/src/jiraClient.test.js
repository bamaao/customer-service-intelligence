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
  const issues = await client.search('projectType = service_desk', 10);
  assert.equal(issues[0].key, 'SD-3');
  assert.equal(issues[0].priority, 'High');
  const issue = await client.issue('SD-3');
  assert.equal(issue.description, 'Cannot sign in');
  assert.equal(issue.project, 'Support');
  const pages = await client.confluence('type = page AND text ~ "login"', 5);
  assert.deepEqual(pages, [{ title: 'Sign-in runbook' }]);
  assert.equal(calls[0].options.method, 'POST');
  assert.match(calls[1].url, /jql=projectType = service_desk/);
  assert.match(calls[3].url, /\/wiki\/rest\/api\/search\?cql=/);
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

test('document text is flattened', () => {
  assert.equal(
    normalizeIssue({
      key: 'SD-1',
      fields: { description: { type: 'doc', content: [{ type: 'text', text: 'Plain' }] } },
    }).description,
    'Plain',
  );
});
