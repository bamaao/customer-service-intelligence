import { openProblem } from './investigationState.js';

const KEY_PATTERN = /^[A-Z][A-Z0-9]+-\d+$/i;

export function intakeIssue(event) {
  const key = String(event?.issue?.key ?? '');
  if (!KEY_PATTERN.test(key)) {
    return null;
  }
  return {
    problemId: `PRB-${key}`,
    ticketKey: key,
    summary: String(event?.issue?.fields?.summary ?? ''),
  };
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
