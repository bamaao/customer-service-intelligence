import { openProblem } from './investigationState.js';
import { adfToText } from './queue.js';

const KEY_PATTERN = /^[A-Z][A-Z0-9]+-\d+$/i;

export function intakeIssue(event) {
  const key = String(event?.issue?.key ?? '');
  if (!KEY_PATTERN.test(key)) {
    return null;
  }
  const fields = event?.issue?.fields ?? {};
  return {
    problemId: `PRB-${key}`,
    ticketKey: key,
    summary: String(fields.summary ?? ''),
    description: descriptionText(fields.description),
    context: organizationContext(fields.organization),
  };
}

function descriptionText(value) {
  if (typeof value === 'string') {
    return value;
  }
  if (value && typeof value === 'object') {
    return adfToText(value);
  }
  return '';
}

function organizationContext(value) {
  const organization = Array.isArray(value) ? value[0] : value;
  const name = typeof organization?.name === 'string' ? organization.name.trim() : '';
  if (!name) {
    return [];
  }
  return [{ label: 'field.organization', value: name }];
}

export async function recordIntake(store, event) {
  const intake = intakeIssue(event);
  if (!intake) {
    return { accepted: false, reason: 'no_issue' };
  }
  const existing = await store.read(intake.problemId);
  const next = openProblem(existing, intake);
  await store.save(next);
  return { accepted: true, problemId: intake.problemId };
}
