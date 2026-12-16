const STEPS = [
  'Problem Understanding',
  'Evidence Collection',
  'Problem Correlation',
  'Root Cause Analysis',
  'Solution Planning',
  'Resolution Validation',
];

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
  return appendTask(
    state,
    'diagnostic',
    'Record diagnostic task',
    'diagnostic_task_recorded',
    'Recorded a diagnostic task. Hypotheses stay unconfirmed.',
  );
}

export function submitReview(state) {
  return appendTask(
    state,
    'human_review',
    'Submit for human review',
    'human_review_submitted',
    'Submitted for human review. Hypotheses stay unconfirmed.',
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
    tasks: [],
    audit: [],
    recommendedActions: [],
  };
}

function appendTask(state, taskType, title, action, summary) {
  const next = copy(state);
  const previous = next.tasks.at(-1);
  const sequence = next.tasks.length + 1;
  const task = {
    id: `TSK-${String(sequence).padStart(4, '0')}`,
    taskType,
    title,
    status: 'Recorded',
    idempotencyKey: `${next.id}:${taskType}:${sequence}`,
    dependsOnTaskId: previous ? previous.id : null,
  };
  next.tasks.push(task);
  next.audit.push({
    id: `AUD-${String(next.audit.length + 1).padStart(4, '0')}`,
    action,
    taskId: task.id,
    summary,
  });
  return next;
}

function copy(state) {
  return {
    id: state.id,
    summary: state.summary,
    status: state.status,
    tickets: [...state.tickets],
    steps: state.steps.map((step) => ({ ...step })),
    hypotheses: state.hypotheses.map((item) => ({ ...item })),
    evidence: state.evidence.map((item) => ({ ...item })),
    tasks: state.tasks.map((item) => ({ ...item })),
    audit: state.audit.map((item) => ({ ...item })),
    recommendedActions: [...state.recommendedActions],
  };
}
