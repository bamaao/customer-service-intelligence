const STEPS = [
  'Problem Understanding',
  'Evidence Collection',
  'Problem Correlation',
  'Root Cause Analysis',
  'Solution Planning',
  'Resolution Validation',
];

const EVIDENCE_SOURCES = {
  incident: { evidenceType: 'incident', sourceSystem: 'incident' },
  bug: { evidenceType: 'bug', sourceSystem: 'jira' },
  pull_request: { evidenceType: 'pull_request', sourceSystem: 'pull_request' },
};

export function openProblem(existing, { problemId, summary = '', ticketKey } = {}) {
  const state = existing ? copy(existing) : blank(problemId, summary);
  if (ticketKey) {
    return linkTicket(state, ticketKey);
  }
  return state;
}

export function linkTicket(state, ticketKey) {
  const next = copy(state);
  if (!next.tickets.includes(ticketKey)) {
    next.tickets.push(ticketKey);
  }
  return next;
}

export function recordDiagnostic(state) {
  return note(
    state,
    'diagnostic',
    'Record diagnostic task',
    'diagnostic_task_recorded',
    'Recorded a diagnostic task. Hypotheses stay unconfirmed.',
  );
}

export function submitReview(state) {
  return note(
    state,
    'human_review',
    'Submit for human review',
    'human_review_submitted',
    'Submitted for human review. Hypotheses stay unconfirmed.',
  );
}

export function recordEvidence(state, { evidenceType, sourceObjectId, summary } = {}) {
  const source = EVIDENCE_SOURCES[evidenceType];
  if (!source) {
    throw new Error('evidence source must be an incident, bug, or pull request');
  }
  const objectId = requiredText(sourceObjectId, 'source object id');
  const text = requiredText(summary, 'evidence summary');
  const existing = state.evidence.find(
    (item) => item.evidenceType === source.evidenceType && item.sourceObjectId === objectId,
  );
  if (existing) {
    return copy(state);
  }
  return note(
    state,
    'evidence',
    'Record evidence source',
    'evidence_recorded',
    'Recorded an evidence source. It is not a root cause.',
    (next) => {
      next.evidence.push({
        id: sequenceId('EV', next.evidence.length + 1),
        evidenceType: source.evidenceType,
        sourceSystem: source.sourceSystem,
        sourceObjectId: objectId,
        summary: text,
        validationStatus: 'observed',
      });
    },
  );
}

export function proposeHypothesis(state, { title, supportingEvidenceIds = [], contradictingEvidenceIds = [] } = {}) {
  const name = requiredText(title, 'hypothesis title');
  if (supportingEvidenceIds.length === 0) {
    throw new Error('supporting evidence is required');
  }
  const supporting = evidenceByIds(state, supportingEvidenceIds);
  const contradicting = evidenceByIds(state, contradictingEvidenceIds);
  return note(
    state,
    'hypothesis',
    'Propose root-cause hypothesis',
    'hypothesis_proposed',
    'Proposed a hypothesis. It stays unconfirmed.',
    (next) => {
      next.hypotheses.push({
        id: sequenceId('HYP', next.hypotheses.length + 1),
        title: name,
        status: contradicting.length ? 'Under Investigation' : 'Proposed',
        supportingEvidenceIds: supporting.map((item) => item.id),
        contradictingEvidenceIds: contradicting.map((item) => item.id),
        supporting: supporting.map((item) => item.summary).join(' '),
        ...(contradicting.length
          ? { contradicting: contradicting.map((item) => item.summary).join(' ') }
          : {}),
      });
      markStep(next, 'Root Cause Analysis', 'In Progress');
    },
  );
}

export function proposeSolution(state, { hypothesisId, summary, validationCriteria } = {}) {
  if (!state.hypotheses.some((item) => item.id === hypothesisId)) {
    throw new Error('hypothesis was not found');
  }
  const action = requiredText(summary, 'solution summary');
  const criteria = requiredText(validationCriteria, 'validation criteria');
  return note(
    state,
    'solution',
    'Propose a solution',
    'solution_proposed',
    'Proposed a solution with validation criteria. The hypothesis stays unconfirmed.',
    (next) => {
      next.plans.push({
        id: sequenceId('PLN', next.plans.length + 1),
        hypothesisId,
        summary: action,
        validationCriteria: criteria,
        validationStatus: 'Not Started',
      });
      markStep(next, 'Solution Planning', 'In Progress');
    },
  );
}

export function recordValidation(state, { planId, result } = {}) {
  if (result !== 'Passed' && result !== 'Failed') {
    throw new Error('validation result must be Passed or Failed');
  }
  if (!state.plans.some((item) => item.id === planId)) {
    throw new Error('plan was not found');
  }
  const failed = result === 'Failed';
  return note(
    state,
    'validation',
    'Record validation result',
    failed ? 'validation_failed' : 'validation_passed',
    failed
      ? 'Validation failed. Investigation resumed.'
      : 'Validation passed. The problem stays open until a person confirms the root cause.',
    (next) => {
      next.plans.find((item) => item.id === planId).validationStatus = result;
      next.status = 'Investigation';
      if (failed) {
        markStep(next, 'Resolution Validation', 'Pending', 'Validation failed. Investigation resumed.');
        markStep(next, 'Solution Planning', 'In Progress');
        return;
      }
      markStep(
        next,
        'Resolution Validation',
        'In Progress',
        'Validation passed. The problem stays open until a person confirms the root cause.',
      );
    },
  );
}

export function createMemoryProblemStore() {
  const records = new Map();
  return {
    async read(problemId) {
      return records.has(problemId) ? structuredClone(records.get(problemId)) : null;
    },
    async save(state) {
      const stored = structuredClone(state);
      records.set(state.id, stored);
      return structuredClone(stored);
    },
  };
}

export function toResolution(state) {
  return {
    found: true,
    source: { kind: 'sql' },
    problem: {
      id: state.id,
      summary: state.summary,
      status: state.status,
      tickets: state.tickets,
      steps: state.steps,
      hypotheses: state.hypotheses,
      evidence: state.evidence,
      plans: state.plans,
      tasks: state.tasks,
      audit: state.audit,
      recommendedActions: state.recommendedActions,
    },
  };
}

function blank(problemId, summary) {
  return {
    id: problemId,
    summary,
    status: 'Investigation',
    tickets: [],
    steps: STEPS.map((name, index) => ({
      name,
      status: index === 0 ? 'In Progress' : 'Pending',
      ...(index === 0 ? { detail: 'Investigation opened and can be resumed from storage.' } : {}),
    })),
    hypotheses: [],
    evidence: [],
    plans: [],
    tasks: [],
    audit: [],
    recommendedActions: [],
  };
}

function note(state, taskType, title, action, summary, mutate = () => {}) {
  const next = copy(state);
  mutate(next);
  const previous = next.tasks.at(-1);
  const sequence = next.tasks.length + 1;
  const task = {
    id: sequenceId('TSK', sequence),
    taskType,
    title,
    status: 'Recorded',
    idempotencyKey: `${next.id}:${taskType}:${sequence}`,
    dependsOnTaskId: previous ? previous.id : null,
  };
  next.tasks.push(task);
  next.audit.push({
    id: sequenceId('AUD', next.audit.length + 1),
    action,
    taskId: task.id,
    summary,
  });
  return next;
}

function evidenceByIds(state, ids) {
  return ids.map((id) => {
    const found = state.evidence.find((item) => item.id === id);
    if (!found) {
      throw new Error('evidence was not found');
    }
    return found;
  });
}

function markStep(state, name, status, detail) {
  const step = state.steps.find((item) => item.name === name);
  if (!step) {
    return;
  }
  step.status = status;
  if (detail) {
    step.detail = detail;
  }
}

function requiredText(value, label) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) {
    throw new Error(`${label} is required`);
  }
  return text;
}

function sequenceId(prefix, sequence) {
  return `${prefix}-${String(sequence).padStart(4, '0')}`;
}

function copy(state) {
  return {
    id: state.id,
    summary: state.summary,
    status: state.status,
    tickets: [...state.tickets],
    steps: state.steps.map((step) => ({ ...step })),
    hypotheses: state.hypotheses.map((item) => ({
      ...item,
      supportingEvidenceIds: [...(item.supportingEvidenceIds || [])],
      contradictingEvidenceIds: [...(item.contradictingEvidenceIds || [])],
    })),
    evidence: state.evidence.map((item) => ({ ...item })),
    plans: (state.plans || []).map((item) => ({ ...item })),
    tasks: state.tasks.map((item) => ({ ...item })),
    audit: state.audit.map((item) => ({ ...item })),
    recommendedActions: [...state.recommendedActions],
  };
}
