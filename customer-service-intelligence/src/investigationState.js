import { observeTicket } from './queue.js';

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
  pull_request: { evidenceType: 'pull_request', sourceSystem: 'bitbucket' },
  commit: { evidenceType: 'commit', sourceSystem: 'bitbucket' },
  deployment: { evidenceType: 'deployment', sourceSystem: 'bitbucket' },
  knowledge: { evidenceType: 'knowledge', sourceSystem: 'confluence' },
};

const RELATIONSHIPS = new Set(['reported_as', 'correlation', 'references']);
const CONTEXT_LABELS = new Set([
  'field.organization',
  'field.product',
  'field.component',
  'field.project',
  'field.status',
  'field.issueType',
]);
const SUPPLEMENT_LABELS = new Set(['ticket.version', 'ticket.environment']);

export function openProblem(existing, { problemId, summary = '', ticketKey, description = '', context = [] } = {}) {
  const state = existing ? copy(existing) : blank(problemId, summary);
  if (summary && !state.summary) {
    state.summary = summary;
  }
  const linked = ticketKey ? linkTicket(state, ticketKey) : syncGaps(state);
  return attachIntake(linked, {
    summary: summary || linked.summary,
    description,
    context,
  });
}

export function supplyField(state, { label, value } = {}) {
  if (!SUPPLEMENT_LABELS.has(label)) {
    throw new Error('only a missing version or environment can be supplied');
  }
  const text = requiredText(value, 'supplied field');
  if ((state.understanding || []).some((item) => item.label === label)) {
    return syncGaps(copy(state));
  }
  return note(
    state,
    'supplement',
    'Supply a missing field',
    'field_supplied',
    'A person supplied a missing field. It was not read from the ticket text.',
    (next) => {
      next.understanding = [
        ...(next.understanding || []),
        { label, value: text, basis: 'problem.suppliedByPerson' },
      ];
    },
  );
}

export function linkTicket(state, ticketKey) {
  const next = copy(state);
  if (!next.tickets.includes(ticketKey)) {
    next.tickets.push(ticketKey);
  }
  addRelationship(next, 'reported_as', ticketKey);
  return syncGaps(next);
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

export function stageGapHits(state, { gapId, hits = [] } = {}) {
  const gap = (state.gaps || []).find((item) => item.id === gapId);
  if (!gap || gap.status !== 'Open' || gap.kind === 'human_confirmation' || gap.kind === 'request_information') {
    throw new Error('open gap was not found');
  }
  const allowed = hitTypes(gap.kind);
  return note(
    state,
    'gap_search',
    'Search an evidence gap',
    'gap_search_recorded',
    'Retrieved gap hits for a person to accept. Hypotheses stay unconfirmed.',
    (next) => {
      const current = next.gapHits || [];
      const additions = [];
      for (const hit of hits) {
        if (!allowed.has(hit?.evidenceType)) {
          continue;
        }
        const sourceObjectId = typeof hit.sourceObjectId === 'string' ? hit.sourceObjectId.trim() : '';
        const summary = typeof hit.summary === 'string' ? hit.summary.trim() : '';
        if (!sourceObjectId || !summary) {
          continue;
        }
        if (
          current.some((item) => item.gapId === gapId && item.sourceObjectId === sourceObjectId) ||
          additions.some((item) => item.sourceObjectId === sourceObjectId)
        ) {
          continue;
        }
        additions.push({
          id: sequenceId('HIT', current.length + additions.length + 1),
          gapId,
          evidenceType: hit.evidenceType,
          sourceObjectId,
          summary,
          decision: 'pending',
        });
      }
      next.gapHits = [...current, ...additions];
    },
  );
}

export function decideGapHit(state, { hitId, accept } = {}) {
  const hit = (state.gapHits || []).find((item) => item.id === hitId && item.decision === 'pending');
  if (!hit) {
    throw new Error('pending hit was not found');
  }
  if (!accept) {
    return note(
      state,
      'gap_decision',
      'Decline a retrieved hit',
      'gap_hit_declined',
      'A person declined a retrieved hit. It was not recorded as evidence.',
      (next) => {
        next.gapHits.find((item) => item.id === hitId).decision = 'declined';
      },
    );
  }
  const recorded =
    hit.evidenceType === 'ticket'
      ? linkTicket(state, hit.sourceObjectId)
      : recordEvidence(state, {
          evidenceType: hit.evidenceType,
          sourceObjectId: hit.sourceObjectId,
          summary: hit.summary,
        });
  const next = copy(recorded);
  const gap = (state.gaps || []).find((item) => item.id === hit.gapId);
  const saved = next.gapHits.find((item) => item.id === hitId);
  saved.decision = 'accepted';
  if (gap?.kind === 'seek_contradiction' && gap.hypothesisId && hit.evidenceType !== 'ticket') {
    const hypothesis = next.hypotheses.find((item) => item.id === gap.hypothesisId);
    const evidence = next.evidence.find((item) => item.sourceObjectId === hit.sourceObjectId);
    if (hypothesis && evidence && hypothesis.status !== 'Confirmed') {
      if (!hypothesis.contradictingEvidenceIds.includes(evidence.id)) {
        hypothesis.contradictingEvidenceIds.push(evidence.id);
        hypothesis.contradicting = [hypothesis.contradicting, evidence.summary].filter(Boolean).join(' ');
      }
      if (hypothesis.status === 'Proposed') {
        hypothesis.status = 'Under Investigation';
      }
    }
  }
  return syncGaps(next);
}

export function startAgentRun(state, { hitsByGap = {} } = {}) {
  if ((state.agentRuns || []).some((run) => run.status === 'awaiting_approval')) {
    return syncGaps(copy(state));
  }
  const gaps = (state.gaps || []).filter((gap) => searchableGap(gap));
  let cursor = state;
  const steps = [];
  for (const gap of gaps) {
    const before = new Set((cursor.gapHits || []).map((hit) => hit.id));
    cursor = stageGapHits(cursor, { gapId: gap.id, hits: hitsByGap[gap.id] || [] });
    const hitIds = (cursor.gapHits || [])
      .filter((hit) => hit.gapId === gap.id && !before.has(hit.id))
      .map((hit) => hit.id);
    steps.push({
      id: sequenceId('STP', steps.length + 1),
      gapId: gap.id,
      status: hitIds.length ? 'awaiting_approval' : 'completed',
      hitIds,
    });
  }
  const next = copy(cursor);
  next.agentRuns = [
    ...(cursor.agentRuns || []),
    {
      id: sequenceId('RUN', (state.agentRuns || []).length + 1),
      status: steps.some((step) => step.status === 'awaiting_approval') ? 'awaiting_approval' : 'completed',
      steps,
    },
  ];
  return syncGaps(next);
}

export function decideAgentHit(state, { runId, hitId, accept } = {}) {
  const run = (state.agentRuns || []).find((item) => item.id === runId);
  if (!run || run.status !== 'awaiting_approval') {
    throw new Error('agent run is not awaiting approval');
  }
  const step = run.steps.find((item) => item.status === 'awaiting_approval' && item.hitIds.includes(hitId));
  if (!step) {
    throw new Error('pending hit was not found');
  }
  const decided = decideGapHit(state, { hitId, accept });
  const next = copy(decided);
  const saved = next.agentRuns.find((item) => item.id === runId);
  for (const item of saved.steps) {
    const hits = (next.gapHits || []).filter((hit) => item.hitIds.includes(hit.id));
    if (hits.length === 0 || hits.every((hit) => hit.decision !== 'pending')) {
      item.status = 'completed';
    }
  }
  saved.status = saved.steps.some((item) => item.status === 'awaiting_approval') ? 'awaiting_approval' : 'completed';
  return syncGaps(next);
}

export function recordEvidence(state, {
  evidenceType,
  sourceObjectId,
  summary,
  collectedAt,
  sourceLocator,
  permissionBasis,
} = {}) {
  const source = EVIDENCE_SOURCES[evidenceType];
  if (!source) {
    throw new Error('evidence source must be an incident, bug, pull request, commit, deployment, or knowledge page');
  }
  const objectId = requiredText(sourceObjectId, 'source object id');
  const text = requiredText(summary, 'evidence summary');
  const existing = state.evidence.find(
    (item) => item.evidenceType === source.evidenceType && item.sourceObjectId === objectId,
  );
  if (existing) {
    return syncGaps(copy(state));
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
        ...provenance({ collectedAt, sourceLocator, permissionBasis }),
      });
      addRelationship(next, source.evidenceType === 'knowledge' ? 'references' : 'correlation', objectId);
    },
  );
}

export function confirmHypothesis(state, { hypothesisId, confirmer, basis } = {}) {
  const name = requiredText(confirmer, 'confirmer');
  const reason = requiredText(basis, 'confirmation basis');
  const hypothesis = state.hypotheses.find((item) => item.id === hypothesisId);
  if (!hypothesis) {
    throw new Error('hypothesis was not found');
  }
  if (hypothesis.status === 'Confirmed') {
    return syncGaps(copy(state));
  }
  const passed = (state.plans || []).some(
    (item) => item.hypothesisId === hypothesisId && item.validationStatus === 'Passed',
  );
  if (!passed) {
    throw new Error('confirmation requires a passed validation');
  }
  return note(
    state,
    'confirmation',
    'Confirm root cause',
    'hypothesis_confirmed',
    'A person confirmed the hypothesis. The problem stays open.',
    (next) => {
      const item = next.hypotheses.find((entry) => entry.id === hypothesisId);
      item.status = 'Confirmed';
      item.confirmer = name;
      item.confirmationBasis = reason;
      next.status = 'Investigation';
      if (!next.knowledge.some((entry) => entry.sourceHypothesisId === hypothesisId)) {
        const cited = (item.supportingEvidenceIds || [])
          .map((id) => {
            const evidence = next.evidence.find((entry) => entry.id === id);
            return evidence ? `${id} ${evidence.sourceObjectId}` : id;
          })
          .join(', ');
        next.knowledge.push({
          id: sequenceId('KNW', next.knowledge.length + 1),
          title: item.title,
          status: 'Pending compilation',
          sourceHypothesisId: hypothesisId,
          body: `Confirmed by ${name}. Basis: ${reason}. Evidence: ${cited || 'none'}.`,
        });
      }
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

export const ACTION_POLICY = {
  confluence_draft: { level: 'L2', approval: false },
  link_bug: { level: 'L3', approval: true },
  jsm_note: { level: 'L3', approval: true },
  change_status: { level: 'L4', approval: true },
  customer_reply: { level: 'L4', approval: true },
  publish_knowledge: { level: 'L4', approval: true },
  create_bug: { level: 'L3', approval: true },
};

export function stageAction(state, { actionType, target, summary } = {}) {
  const policy = ACTION_POLICY[actionType];
  if (!policy) {
    throw new Error('action is not allowed');
  }
  const objectId = requiredText(target, 'action target');
  const text = requiredText(summary, 'action summary');
  if ((actionType === 'link_bug' || actionType === 'change_status') && !objectId.includes('|')) {
    throw new Error('action target must include both objects');
  }
  if (actionType === 'publish_knowledge') {
    const knowledge = (state.knowledge || []).find((item) => item.id === objectId);
    if (!knowledge || knowledge.status !== 'Pending review') {
      throw new Error('knowledge must be pending review before publication');
    }
  }
  const key = `${state.id}:${actionType}:${objectId}`;
  const existing = (state.actions || []).find((item) => item.idempotencyKey === key);
  if (existing) {
    if (existing.status === 'Failed' && policy.approval) {
      const next = note(
        state,
        'action',
        'Request controlled action',
        'action_reopened',
        'Reopened a failed action for approval.',
        (draft) => {
          const action = draft.actions.find((item) => item.id === existing.id);
          action.status = 'AwaitingApproval';
          action.resultRef = null;
          draft.status = 'AwaitingApproval';
        },
      );
      return { state: next, execute: false, action: next.actions.find((item) => item.id === existing.id) };
    }
    if (existing.status === 'Failed') {
      return { state: copy(state), execute: true, action: existing };
    }
    return { state: copy(state), execute: false, action: existing };
  }
  const next = note(
    state,
    'action',
    'Request controlled action',
    'action_requested',
    policy.approval
      ? 'Requested an action that waits for approval.'
      : 'Requested a draft action.',
    (draft) => {
      draft.actions.push({
        id: sequenceId('ACT', draft.actions.length + 1),
        actionType,
        riskLevel: policy.level,
        target: objectId,
        summary: text,
        status: policy.approval ? 'AwaitingApproval' : 'Ready',
        idempotencyKey: key,
        resultRef: null,
      });
      if (policy.approval) {
        draft.status = 'AwaitingApproval';
      }
    },
  );
  return { state: next, execute: !policy.approval, action: next.actions.at(-1) };
}

export function decideAction(state, { actionId, decision } = {}) {
  const current = (state.actions || []).find((item) => item.id === actionId);
  if (!current) {
    throw new Error('action was not found');
  }
  if (current.status === 'Executed' || current.status === 'Rejected') {
    return { state: copy(state), execute: false, action: current };
  }
  if (current.status !== 'AwaitingApproval') {
    throw new Error('action is not awaiting approval');
  }
  if (decision === 'rejected') {
    const next = note(
      state,
      'approval',
      'Decide action approval',
      'action_rejected',
      'Rejected the action. No external write was made.',
      (draft) => {
        draft.actions.find((item) => item.id === actionId).status = 'Rejected';
        draft.status = 'Investigation';
      },
    );
    return { state: next, execute: false, action: next.actions.find((item) => item.id === actionId) };
  }
  if (decision !== 'approved') {
    throw new Error('approval decision must be approved or rejected');
  }
  const next = note(
    state,
    'approval',
    'Decide action approval',
    'action_approved',
    'Approved the action for one execution.',
    (draft) => {
      draft.actions.find((item) => item.id === actionId).status = 'Ready';
    },
  );
  return { state: next, execute: true, action: next.actions.find((item) => item.id === actionId) };
}

export function finishAction(state, { actionId, ok, resultRef } = {}) {
  const current = (state.actions || []).find((item) => item.id === actionId);
  const summary =
    ok && current?.actionType === 'customer_reply'
      ? 'Posted a public reply. Jira Service Management notifies the customer when public-comment notification is on.'
      : resultRef === 'held'
        ? 'Approved the customer reply. No customer notification was sent.'
        : ok
          ? 'Executed the action once.'
          : 'The action failed and was not left as done.';
  return note(state, 'action_result', 'Record action result', ok ? 'action_executed' : 'action_failed', summary, (next) => {
    const action = next.actions.find((item) => item.id === actionId);
    action.status = ok ? 'Executed' : 'Failed';
    action.resultRef = resultRef || null;
    next.status = 'Investigation';
    if (!ok) {
      return;
    }
    if (action.actionType === 'confluence_draft') {
      next.knowledge.push({
        id: sequenceId('KNW', next.knowledge.length + 1),
        title: action.summary,
        status: 'Pending compilation',
        sourceActionId: action.id,
      });
    }
    if (action.actionType === 'publish_knowledge') {
      const knowledge = next.knowledge.find((item) => item.id === action.target);
      if (knowledge) {
        knowledge.status = 'Published';
      }
    }
    if (ok && action.actionType === 'create_bug' && /^[A-Z][A-Z0-9]+-\d+$/i.test(String(resultRef || ''))) {
      const key = String(resultRef);
      if (!next.evidence.some((item) => item.evidenceType === 'bug' && item.sourceObjectId === key)) {
        next.evidence.push({
          id: sequenceId('EV', next.evidence.length + 1),
          evidenceType: 'bug',
          sourceSystem: 'jira',
          sourceObjectId: key,
          summary: action.summary,
          validationStatus: 'observed',
        });
      }
      addRelationship(next, 'correlation', key);
    }
  });
}

export function submitKnowledgeReview(state, { knowledgeId } = {}) {
  const current = (state.knowledge || []).find((item) => item.id === knowledgeId);
  if (!current || current.status !== 'Pending compilation') {
    throw new Error('knowledge is not pending compilation');
  }
  return note(
    state,
    'knowledge',
    'Submit knowledge for review',
    'knowledge_review_requested',
    'Moved knowledge to pending review. It is not published.',
    (next) => {
      next.knowledge.find((item) => item.id === knowledgeId).status = 'Pending review';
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
    async list() {
      return [...records.values()].map((item) => structuredClone(item));
    },
  };
}

export function toResolution(state) {
  const current = syncGaps(state);
  return {
    found: true,
    source: { kind: 'sql' },
    problem: {
      id: current.id,
      summary: current.summary,
      status: current.status,
      tickets: current.tickets,
      steps: current.steps,
      hypotheses: current.hypotheses,
      evidence: current.evidence,
      plans: current.plans,
      actions: current.actions || [],
      knowledge: current.knowledge || [],
      tasks: current.tasks,
      audit: current.audit,
      recommendedActions: current.recommendedActions,
      gaps: current.gaps,
      gapHits: current.gapHits || [],
      agentRuns: current.agentRuns || [],
      relationships: current.relationships,
      understanding: current.understanding || [],
      context: current.context || [],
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
    actions: [],
    knowledge: [],
    tasks: [],
    audit: [],
    recommendedActions: [],
    gaps: [],
    gapHits: [],
    agentRuns: [],
    relationships: [],
    understanding: [],
    context: [],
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
  return syncGaps(next);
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
    actions: (state.actions || []).map((item) => ({ ...item })),
    knowledge: (state.knowledge || []).map((item) => ({ ...item })),
    tasks: state.tasks.map((item) => ({ ...item })),
    audit: state.audit.map((item) => ({ ...item })),
    recommendedActions: [...(state.recommendedActions || [])],
    gaps: (state.gaps || []).map((item) => ({ ...item })),
    gapHits: (state.gapHits || []).map((item) => ({ ...item })),
    agentRuns: (state.agentRuns || []).map((run) => ({
      ...run,
      steps: (run.steps || []).map((step) => ({ ...step, hitIds: [...(step.hitIds || [])] })),
    })),
    relationships: (state.relationships || []).map((item) => ({ ...item })),
    understanding: (state.understanding || []).map((item) => ({ ...item })),
    context: (state.context || []).map((item) => ({ ...item })),
  };
}

function provenance({ collectedAt, sourceLocator, permissionBasis }) {
  return {
    ...(collectedAt ? { collectedAt } : {}),
    ...(sourceLocator ? { sourceLocator } : {}),
    ...(permissionBasis ? { permissionBasis } : {}),
  };
}

function addRelationship(state, relation, toId) {
  if (!RELATIONSHIPS.has(relation)) {
    throw new Error('relationship cannot be recorded as a cause');
  }
  if (state.relationships.some((item) => item.relation === relation && item.toId === toId)) {
    return;
  }
  state.relationships.push({
    id: sequenceId('REL', state.relationships.length + 1),
    relation,
    fromId: state.id,
    toId,
  });
}

function syncGaps(state) {
  const next = copy(state);
  const gaps = [
    gap('GAP-link-ticket', 'link_ticket', next.tickets.length > 0, 'linkTicket'),
    gap('GAP-collect-evidence', 'collect_evidence', next.evidence.length > 0, 'collectEvidence'),
    gap(
      'GAP-search-knowledge',
      'search_knowledge',
      next.evidence.some((item) => item.evidenceType === 'knowledge'),
      'searchKnowledge',
    ),
    gap(
      'GAP-check-bug',
      'check_known_bug',
      next.evidence.some((item) => item.evidenceType === 'bug') ||
        (next.actions || []).some(
          (item) =>
            (item.actionType === 'link_bug' || item.actionType === 'create_bug') && item.status === 'Executed',
        ),
      'checkBug',
    ),
  ];
  for (const hypothesis of next.hypotheses) {
    const contradicted = (hypothesis.contradictingEvidenceIds || []).length > 0;
    gaps.push(
      gap(`GAP-contradict-${hypothesis.id}`, 'seek_contradiction', contradicted, 'seekContradiction', hypothesis.id),
    );
    if (hypothesis.status === 'Confirmed') {
      gaps.push(gap(`GAP-confirm-${hypothesis.id}`, 'human_confirmation', true, 'humanConfirmation', hypothesis.id));
    } else if (
      (next.plans || []).some((item) => item.hypothesisId === hypothesis.id && item.validationStatus === 'Passed')
    ) {
      gaps.push(gap(`GAP-confirm-${hypothesis.id}`, 'human_confirmation', false, 'humanConfirmation', hypothesis.id));
    }
  }
  gaps.push(
    gap('GAP-version', 'request_information', hasObservation(next, 'ticket.version'), 'version', undefined, 'ticket.version'),
  );
  gaps.push(
    gap(
      'GAP-environment',
      'request_information',
      hasObservation(next, 'ticket.environment'),
      'environment',
      undefined,
      'ticket.environment',
    ),
  );
  gaps.push(
    gap(
      'GAP-check-change',
      'check_change',
      next.evidence.some((item) => item.evidenceType === 'pull_request' || item.evidenceType === 'commit'),
      'checkChange',
    ),
  );
  gaps.push(
    gap(
      'GAP-check-deployment',
      'check_deployment',
      next.evidence.some((item) => item.evidenceType === 'deployment'),
      'checkDeployment',
    ),
  );
  next.gaps = gaps;
  refreshSteps(next);
  return next;
}

function searchableGap(gap) {
  return gap.status === 'Open' && gap.kind !== 'human_confirmation' && gap.kind !== 'request_information';
}

function hitTypes(kind) {
  if (kind === 'link_ticket') {
    return new Set(['ticket']);
  }
  if (kind === 'check_change') {
    return new Set(['pull_request', 'commit']);
  }
  if (kind === 'check_deployment') {
    return new Set(['deployment']);
  }
  return new Set(['incident', 'bug', 'knowledge']);
}

function hasObservation(state, label) {
  return (state.understanding || []).some((item) => item.label === label && item.value);
}

function attachIntake(state, { summary, description, context }) {
  const observed = observeTicket({ summary, description }).filter(
    (item) => !(state.understanding || []).some((have) => have.label === item.label),
  );
  const accepted = acceptContext(context).filter(
    (item) => !(state.context || []).some((have) => have.label === item.label),
  );
  if (observed.length === 0 && accepted.length === 0) {
    return syncGaps(state);
  }
  return note(
    state,
    'understanding',
    'Record ticket observations',
    'observations_recorded',
    'Recorded observations from the ticket. They are not a conclusion.',
    (next) => {
      next.understanding = [...(next.understanding || []), ...observed];
      next.context = [...(next.context || []), ...accepted];
    },
  );
}

function acceptContext(items) {
  if (!Array.isArray(items)) {
    return [];
  }
  const accepted = [];
  for (const item of items) {
    const label = item?.label;
    const value = typeof item?.value === 'string' ? item.value.trim() : '';
    if (!CONTEXT_LABELS.has(label) || !value || accepted.some((have) => have.label === label)) {
      continue;
    }
    accepted.push({ label, value, basis: 'problem.readFromField' });
  }
  return accepted;
}

function refreshSteps(state) {
  const waiting = (state.gaps || []).some((item) => item.kind === 'request_information' && item.status === 'Open');
  if ((state.understanding || []).length > 0) {
    markStep(
      state,
      'Problem Understanding',
      'In Progress',
      waiting
        ? 'Observations were recorded from the ticket text. A person still needs to supply a missing field.'
        : 'Observations were recorded from the ticket text. They are not a conclusion.',
    );
  }
  if ((state.evidence || []).length > 0) {
    markStep(state, 'Evidence Collection', 'In Progress', 'Evidence is recorded and is not a root cause.');
  }
  if ((state.relationships || []).some((item) => item.relation !== 'reported_as')) {
    markStep(
      state,
      'Problem Correlation',
      'In Progress',
      'Relationships are correlations or references, not causes.',
    );
  }
}

function gap(id, kind, filled, name, hypothesisId, label) {
  return {
    id,
    kind,
    status: filled ? 'Filled' : 'Open',
    detail: `problem.gap.${name}.${filled ? 'filled' : 'open'}`,
    ...(hypothesisId ? { hypothesisId } : {}),
    ...(label ? { label } : {}),
  };
}
