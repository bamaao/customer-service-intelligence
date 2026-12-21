import { openProblem } from './investigationState.js';
import { adfToText, observeTicket } from './queue.js';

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
    context: organizationContext(fields.organization || fields.customfield_10002),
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

export async function recordIntake(store, event, jira) {
  const intake = intakeIssue(event);
  if (!intake) {
    return { accepted: false, reason: 'no_issue' };
  }
  if (!intake.description && typeof jira?.issue === 'function') {
    try {
      const issue = await jira.issue(intake.ticketKey);
      if (issue) {
        intake.summary = intake.summary || issue.summary || '';
        intake.description = issue.description || '';
        if (intake.context.length === 0 && issue.organization?.name) {
          intake.context = [{ label: 'field.organization', value: issue.organization.name }];
        }
      }
    } catch {
      // Keep the event fields when the issue cannot be reloaded.
    }
  }
  const existing = await store.read(intake.problemId);
  if (existing) {
    const next = openProblem(existing, intake);
    await store.save(next);
    return { accepted: true, problemId: intake.problemId };
  }
  const candidateProblemId = await matchingOpenProblem(store, intake);
  if (candidateProblemId) {
    return { accepted: true, problemId: null, candidateProblemId, reason: 'awaiting_link' };
  }
  const next = openProblem(null, intake);
  await store.save(next);
  return { accepted: true, problemId: intake.problemId };
}

export async function matchingOpenProblem(store, { summary = '', description = '' } = {}) {
  const observed = observeTicket({ summary, description });
  const version = observed.find((item) => item.label === 'ticket.version')?.value;
  const error = observed.find((item) => item.label === 'ticket.error')?.value;
  if (!version || !error || typeof store?.list !== 'function') {
    return null;
  }
  const listed = await store.list();
  for (const item of listed) {
    if (item.status === 'Closed' || item.status === 'Resolved') {
      continue;
    }
    const state = Array.isArray(item.understanding) ? item : await store.read(item.id);
    if (!state) {
      continue;
    }
    const sameVersion = (state.understanding || []).some(
      (entry) => entry.label === 'ticket.version' && entry.value === version,
    );
    const sameError = (state.understanding || []).some(
      (entry) => entry.label === 'ticket.error' && entry.value === error,
    );
    if (sameVersion && sameError) {
      return state.id;
    }
  }
  return null;
}
