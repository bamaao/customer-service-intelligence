import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createMemoryProblemStore } from './investigationState.js';
import { intakeIssue, recordIntake } from './issueIntake.js';

test('a created issue opens one recoverable problem and a repeat does not add another ticket', async () => {
  assert.equal(intakeIssue({}), null);
  assert.equal(intakeIssue({ issue: { key: 'not a key' } }), null);

  const store = createMemoryProblemStore();
  const event = {
    issue: {
      key: 'SD-4',
      fields: {
        summary: 'API timeout',
        description: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'HTTP 504 in production' }] }],
        },
        organization: { name: 'Acme' },
      },
    },
  };
  const first = await recordIntake(store, event);
  const second = await recordIntake(store, event);
  const saved = await store.read('PRB-SD-4');

  assert.equal(first.accepted, true);
  assert.equal(second.accepted, true);
  assert.equal(saved.summary, 'API timeout');
  assert.deepEqual(saved.tickets, ['SD-4']);
  assert.equal(saved.hypotheses.length, 0);
  assert.equal(saved.relationships[0].relation, 'reported_as');
  assert.equal(saved.understanding.find((item) => item.label === 'ticket.error').value, '504');
  assert.equal(saved.understanding.find((item) => item.label === 'ticket.environment').basis, 'ticket.observedText');
  assert.equal(saved.context[0].value, 'Acme');
  assert.deepEqual(
    intakeIssue({
      issue: {
        key: 'ITS-6267',
        fields: {
          summary: '订单API 升级到 3.2.1 后，订单提交出现 504，订单失败',
          customfield_10002: [{ id: 4, name: 'Northwind' }],
        },
      },
    }).context,
    [{ label: 'field.organization', value: 'Northwind' }],
  );
  assert.equal(saved.gaps.find((gap) => gap.id === 'GAP-version').status, 'Open');
  assert.equal(saved.understanding.filter((item) => item.label === 'ticket.symptom').length, 1);
});

test('a second ticket with the same version and error waits for a person instead of opening another problem', async () => {
  const store = createMemoryProblemStore();
  await recordIntake(store, {
    issue: {
      key: 'ITS-6267',
      fields: {
        summary: '订单API 升级到 3.2.1 后，订单提交出现 504，订单失败',
        description: 'Northwind 在 3.2.1 上提交订单返回 HTTP 504。',
        customfield_10002: [{ id: 4, name: 'Northwind' }],
      },
    },
  });

  const second = await recordIntake(store, {
    issue: {
      key: 'ITS-6268',
      fields: {
        summary: '订单API 升级到 3.2.1 后，Contoso 订单提交返回 504',
        description: 'Contoso 在 3.2.1 上提交订单返回 HTTP 504。',
        customfield_10002: [{ id: 5, name: 'Contoso' }],
      },
    },
  });
  const listed = await store.list();

  assert.equal(second.accepted, true);
  assert.equal(second.problemId, null);
  assert.equal(second.candidateProblemId, 'PRB-ITS-6267');
  assert.equal(second.reason, 'awaiting_link');
  assert.equal(await store.read('PRB-ITS-6268'), null);
  assert.deepEqual(listed.map((item) => item.id), ['PRB-ITS-6267']);
  assert.deepEqual((await store.read('PRB-ITS-6267')).tickets, ['ITS-6267']);
});

test('intake reloads the issue when the created event has no description', async () => {
  const store = createMemoryProblemStore();
  const reads = [];
  const result = await recordIntake(
    store,
    {
      issue: {
        key: 'ITS-6268',
        fields: {
          summary: '订单API 升级到 3.2.1 后，Contoso 订单提交返回 504',
        },
      },
    },
    {
      async issue(key) {
        reads.push(key);
        return {
          key,
          summary: '订单API 升级到 3.2.1 后，Contoso 订单提交返回 504',
          description: 'Contoso 报告：生产环境 prod-cn 升级到 3.2.1 之后，提交订单返回 HTTP 504。环境：prod-cn。',
          organization: { id: '5', name: 'Contoso' },
        };
      },
    },
  );
  const saved = await store.read('PRB-ITS-6268');

  assert.equal(result.accepted, true);
  assert.deepEqual(reads, ['ITS-6268']);
  assert.equal(saved.understanding.find((item) => item.label === 'ticket.environment').value, 'prod');
  assert.equal(saved.gaps.find((gap) => gap.id === 'GAP-environment').status, 'Filled');
  assert.equal(saved.context[0].value, 'Contoso');
});
