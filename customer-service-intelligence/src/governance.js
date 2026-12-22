import { normalizeProjectKeys } from './queue.js';

export const GOVERNANCE_KEY = 'csi/governance.json';

export function governanceFrom(value, defaults) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return {
    retentionDays: clamp(source.retentionDays, 0, 3650, defaults.retentionDays),
    maxSearches: clamp(source.maxSearches, 1, 200, defaults.maxSearches),
    projectKeys: normalizeProjectKeys(source.projectKeys, defaults.projectKeys),
  };
}

export function derivedReportExpired(lastAt, retentionDays, now) {
  const days = Number(retentionDays);
  if (!Number.isInteger(days) || days <= 0 || !lastAt) {
    return false;
  }
  const then = Date.parse(lastAt);
  const clock = Date.parse(now);
  if (Number.isNaN(then) || Number.isNaN(clock)) {
    return false;
  }
  return clock - then >= days * 24 * 60 * 60 * 1000;
}

function clamp(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    return fallback;
  }
  return number;
}
