import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBitbucketClient, mentionsKey, pullRequestQuery } from './bitbucketClient.js';

function route(strings, ...values) {
  return strings.reduce((url, part, index) => url + part + (values[index] ?? ''), '');
}

function response(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test('a pull request query is empty unless the issue key is real', () => {
  assert.equal(pullRequestQuery('SD-9'), 'title ~ "SD-9"');
  assert.equal(pullRequestQuery('not a key'), null);
  assert.equal(mentionsKey('Fix SD-9 pool', 'SD-9'), true);
  assert.equal(mentionsKey('Fix SD-90 pool', 'SD-9'), false);
});

test('changes keep a matching pull request, commit, and deployment, and skip an unrelated deployment', async () => {
  const calls = [];
  const client = createBitbucketClient({
    route,
    requestBitbucket: async (url) => {
      calls.push(String(url));
      if (String(url).includes('/workspaces')) {
        return response(200, {
          values: [{ workspace: { slug: 'acme' } }, { workspace: { slug: 'other' } }, { workspace: { slug: 'third' } }],
        });
      }
      if (String(url).includes('/repositories/acme?')) {
        return response(200, { values: [{ slug: 'api', full_name: 'acme/api' }] });
      }
      if (String(url).includes('/repositories/other?')) {
        return response(403, {});
      }
      if (String(url).includes('/pullrequests')) {
        return response(200, { values: [{ id: 42, title: 'SD-9 fix', state: 'MERGED' }] });
      }
      if (String(url).includes('/commits')) {
        return response(200, {
          values: [
            { hash: 'abcdef1234567890', message: 'SD-9 fix pool' },
            { hash: 'ffffeeee11112222', message: 'SD-90 other' },
          ],
        });
      }
      if (String(url).includes('/deployments')) {
        return response(200, {
          values: [
            {
              uuid: '{dep-1}',
              state: { name: 'COMPLETED' },
              environment: { name: 'production' },
              release: { name: '3.2.1', commit: { hash: 'abcdef1234567890' } },
            },
            {
              uuid: '{dep-2}',
              state: { name: 'COMPLETED' },
              environment: { name: 'staging' },
              release: { name: 'unrelated', commit: { hash: '0000111122223333' } },
            },
          ],
        });
      }
      return response(404, {});
    },
  });

  const found = await client.changes('SD-9');
  assert.deepEqual(found.pullRequests, [
    { evidenceType: 'pull_request', sourceObjectId: 'acme/api#42', summary: 'SD-9 fix · MERGED' },
  ]);
  assert.equal(found.commits.length, 1);
  assert.equal(found.commits[0].sourceObjectId, 'acme/api@abcdef123456');
  assert.equal(found.deployments.length, 1);
  assert.equal(found.deployments[0].sourceObjectId, 'acme/api:production:{dep-1}');
  assert.equal(calls.some((url) => url.includes('/repositories/third')), false);
  assert.equal(calls.filter((url) => url.includes('/repositories/other?')).length, 1);
});

test('a forbidden workspace list is an empty change set', async () => {
  let calls = 0;
  const client = createBitbucketClient({
    route,
    requestBitbucket: async () => {
      calls += 1;
      return response(403, {});
    },
  });
  assert.deepEqual(await client.changes('SD-9'), {
    pullRequests: [],
    commits: [],
    deployments: [],
    reason: 'workspace_scopes_unavailable',
  });
  assert.equal(calls, 1);
  assert.deepEqual(await client.changes('not a key'), {
    pullRequests: [],
    commits: [],
    deployments: [],
    reason: 'invalid_issue_key',
  });
});

test('a failed bitbucket request is an empty change set', async () => {
  const client = createBitbucketClient({
    route,
    requestBitbucket: async () => response(500, {}),
  });
  assert.deepEqual(await client.changes('SD-9'), {
    pullRequests: [],
    commits: [],
    deployments: [],
    reason: 'workspace_scopes_unavailable',
  });
});
