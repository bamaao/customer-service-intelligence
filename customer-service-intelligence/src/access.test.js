import assert from 'node:assert/strict';
import { test } from 'node:test';

import { authorize } from './access.js';

const installation = { id: 'install-1' };

test('missing installation denies queue, similar tickets, and confluence', () => {
  for (const action of ['jsm.queue', 'jsm.similarTickets', 'confluence.search']) {
    assert.deepEqual(authorize(undefined, action), {
      allowed: false,
      reason: 'jsm_not_connected',
    });
    assert.deepEqual(authorize({}, action), {
      allowed: false,
      reason: 'jsm_not_connected',
    });
  }
});

test('a grant without an installation stays denied', () => {
  assert.deepEqual(
    authorize({ access: { 'jsm.queue': true } }, 'jsm.queue'),
    { allowed: false, reason: 'jsm_not_connected' },
  );
  assert.deepEqual(
    authorize({ installation: true, access: { 'jsm.queue': true } }, 'jsm.queue'),
    { allowed: false, reason: 'jsm_not_connected' },
  );
});

test('an installation attempts the product read unless that action is revoked', () => {
  const context = { installation };
  for (const action of ['jsm.queue', 'jsm.similarTickets', 'confluence.search']) {
    assert.deepEqual(authorize(context, action), { allowed: true });
  }
  assert.deepEqual(authorize({ cloudId: 'site-1' }, 'jsm.queue'), { allowed: true });
  assert.deepEqual(authorize({ installContext: 'ari:cloud:jira::site/site-1' }, 'confluence.search'), {
    allowed: true,
  });
  assert.deepEqual(
    authorize({ installation, access: { 'jsm.queue': false } }, 'jsm.queue'),
    { allowed: false, reason: 'permission_denied' },
  );
});

test('a partial grant does not open the other products', () => {
  assert.deepEqual(
    authorize({ installation, access: { 'jsm.queue': true } }, 'jsm.queue'),
    { allowed: true },
  );
  assert.deepEqual(
    authorize({ installation, access: { 'jsm.queue': true } }, 'confluence.search'),
    { allowed: false, reason: 'permission_denied' },
  );
});
