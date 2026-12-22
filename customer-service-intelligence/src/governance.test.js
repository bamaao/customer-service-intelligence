import assert from 'node:assert/strict';
import { test } from 'node:test';

import { governanceDefaults } from './domainPack.js';
import { derivedReportExpired, governanceFrom } from './governance.js';

test('governance keeps the defaults when the stored value is empty or out of range', () => {
  assert.deepEqual(governanceFrom(null, governanceDefaults), governanceDefaults);
  assert.deepEqual(governanceFrom({ retentionDays: -1, maxSearches: 0 }, governanceDefaults), governanceDefaults);
  assert.deepEqual(governanceFrom({ retentionDays: 30, maxSearches: 8 }, governanceDefaults), {
    retentionDays: 30,
    maxSearches: 8,
    projectKeys: [],
  });
  assert.deepEqual(governanceFrom({ projectKeys: 'ito, ITS' }, governanceDefaults).projectKeys, ['ITO', 'ITS']);
  assert.deepEqual(governanceFrom({ projectKeys: '' }, governanceDefaults).projectKeys, []);
});

test('a zero retention window never expires a derived report', () => {
  assert.equal(derivedReportExpired('2026-01-01T00:00:00.000Z', 0, '2026-12-21T00:00:00.000Z'), false);
  assert.equal(derivedReportExpired('2026-12-01T00:00:00.000Z', 30, '2026-12-21T00:00:00.000Z'), false);
  assert.equal(derivedReportExpired('2026-11-01T00:00:00.000Z', 30, '2026-12-21T00:00:00.000Z'), true);
});
