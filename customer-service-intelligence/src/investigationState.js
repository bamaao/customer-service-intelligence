import { investigationPolicy } from './domainPack.js';
import { observeTicket } from './queue.js';

export const INVESTIGATION_POLICY = investigationPolicy;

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

const RELATIONSHIPS = new Set([
  'reported_as',
  'correlation',
  'references',
  'similarity',
  'dependency',
  'affected_by',
]);
const CAUSAL_RELATIONS = new Set(['caused_by', 'fixed_by']);
const VALIDATION_RESULTS = new Set(['Not Started', 'In Progress', 'Passed', 'Failed', 'Inconclusive', 'Requires Human Review']);
const VALIDATION_METHODS = new Set([
  'support_confirmation',
  'customer_confirmation',
  'test_result',
  'monitoring_note',
  'log_excerpt',
  'incident_status',
  'recurrence',
]);
const ATTESTED_METHODS = new Set(['monitoring_note', 'log_excerpt', 'incident_status', 'recurrence']);
const CONFIDENCE_LEVELS = new Set(['low', 'medium', 'high']);
const INVESTIGATION_STATUS_ALIAS = {
  Verified: 'Completed',
  AwaitingHuman: 'AwaitingHumanInput',
  Stopped: 'Blocked',
  SolutionExecuted: 'Completed',
};
const PLAN_TASK_TYPES = {
  similar_ticket: 'search_similar_tickets',
  check_known_bug: 'search_bugs',
  check_incident: 'search_incidents',
  search_knowledge: 'search_knowledge',
  check_change: 'search_changes',
  check_deployment: 'search_deployments',
  collect_evidence: 'collect_evidence',
  seek_contradiction: 'seek_contradiction',
  request_information: 'request_information',
};
const OPEN_PLAN = new Set(['Planned', 'Running', 'AwaitingHuman', 'Completed']);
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
  if (gap?.kind === 'similar_ticket') {
    addRelationship(next, 'similarity', hit.sourceObjectId);
  }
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
  observedAt,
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
        ...provenance({ collectedAt, observedAt, sourceLocator, permissionBasis }),
      });
      addRelationship(next, source.evidenceType === 'knowledge' ? 'references' : 'correlation', objectId);
    },
  );
}

function knowledgeDraftBody(state, hypothesis, name, reason) {
  const cited = (hypothesis.supportingEvidenceIds || [])
    .map((id) => {
      const evidence = state.evidence.find((entry) => entry.id === id);
      return evidence ? `${id} ${evidence.sourceObjectId}` : id;
    })
    .join(', ');
  const plan = [...(state.plans || [])]
    .reverse()
    .find((item) => item.hypothesisId === hypothesis.id && item.validationStatus === 'Passed');
  const version = (state.understanding || []).find((item) => item.label === 'ticket.version' && item.value)?.value;
  const scope = (state.context || [])
    .filter((item) => (item.label === 'field.organization' || item.label === 'field.component') && item.value)
    .map((item) => item.value);
  return [
    `Problem: ${state.summary}.`,
    `Confirmed by ${name}. Cause: ${hypothesis.title}. Basis: ${reason}.`,
    `Evidence: ${cited || 'none'}.`,
    `Steps: ${plan?.summary || 'not recorded'}.`,
    `Risk: ${plan?.risk || 'not recorded'}.`,
    `Rollback: ${plan?.rollback || 'not recorded'}.`,
    `Executor: ${plan?.executor || 'not recorded'}.`,
    `Version: ${version || 'not recorded'}.`,
    `Scope: ${scope.length ? scope.join(', ') : 'not recorded'}.`,
  ].join(' ');
}

export function confirmHypothesis(state, { hypothesisId, confirmer, basis, confirmedAt } = {}) {
  const name = requiredText(confirmer, 'confirmer');
  const reason = requiredText(basis, 'confirmation basis');
  const hypothesis = state.hypotheses.find((item) => item.id === hypothesisId);
  if (!hypothesis) {
    throw new Error('hypothesis was not found');
  }
  if (hypothesis.status === 'Rejected') {
    throw new Error('rejected hypothesis cannot be confirmed');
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
      if (confirmedAt) {
        item.confirmedAt = requiredText(confirmedAt, 'confirmation time');
      }
      next.status = 'Investigation';
      if (!next.knowledge.some((entry) => entry.sourceHypothesisId === hypothesisId)) {
        next.knowledge.push({
          id: sequenceId('KNW', next.knowledge.length + 1),
          title: item.title,
          status: 'Pending compilation',
          sourceHypothesisId: hypothesisId,
          body: knowledgeDraftBody(next, item, name, reason),
        });
      }
    },
  );
}

export function rejectHypothesis(state, { hypothesisId, basis } = {}) {
  const reason = requiredText(basis, 'rejection basis');
  const hypothesis = state.hypotheses.find((item) => item.id === hypothesisId);
  if (!hypothesis) {
    throw new Error('hypothesis was not found');
  }
  if (hypothesis.status === 'Confirmed') {
    throw new Error('confirmed hypothesis cannot be rejected');
  }
  return note(
    state,
    'hypothesis',
    'Reject root-cause hypothesis',
    'hypothesis_rejected',
    'A person rejected the hypothesis. It is not a root cause.',
    (next) => {
      const item = next.hypotheses.find((entry) => entry.id === hypothesisId);
      item.status = 'Rejected';
      item.rejectionBasis = reason;
    },
  );
}

export function proposeHypothesis(state, {
  title,
  supportingEvidenceIds = [],
  contradictingEvidenceIds = [],
  impactScope,
  confidence,
  confidenceBasis,
} = {}) {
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
        impactScope: typeof impactScope === 'string' && impactScope.trim() ? impactScope.trim() : 'not recorded',
        confidence: CONFIDENCE_LEVELS.has(confidence) ? confidence : 'unknown',
        confidenceBasis:
          typeof confidenceBasis === 'string' && confidenceBasis.trim() ? confidenceBasis.trim() : 'not recorded',
        unresolvedGapIds: (state.gaps || []).filter((gap) => gap.status === 'Open').map((gap) => gap.id),
      });
      markStep(next, 'Root Cause Analysis', 'In Progress');
    },
  );
}

export function proposeSolution(state, {
  hypothesisId,
  summary,
  validationCriteria,
  risk,
  executor,
  rollback,
  targetSystem,
  precondition,
  expectedResult,
} = {}) {
  if (!state.hypotheses.some((item) => item.id === hypothesisId)) {
    throw new Error('hypothesis was not found');
  }
  const action = requiredText(summary, 'solution summary');
  const criteria = requiredText(validationCriteria, 'validation criteria');
  const planRisk = requiredText(risk, 'solution risk');
  const planExecutor = requiredText(executor, 'solution executor');
  const planRollback = requiredText(rollback, 'solution rollback');
  return note(
    state,
    'solution',
    'Propose a solution',
    'solution_proposed',
    'Proposed a solution with risk, an executor, a rollback, and validation criteria. The hypothesis stays unconfirmed.',
    (next) => {
      next.plans.push({
        id: sequenceId('PLN', next.plans.length + 1),
        hypothesisId,
        summary: action,
        validationCriteria: criteria,
        risk: planRisk,
        executor: planExecutor,
        rollback: planRollback,
        ...(typeof targetSystem === 'string' && targetSystem.trim() ? { targetSystem: targetSystem.trim() } : {}),
        ...(typeof precondition === 'string' && precondition.trim() ? { precondition: precondition.trim() } : {}),
        ...(typeof expectedResult === 'string' && expectedResult.trim() ? { expectedResult: expectedResult.trim() } : {}),
        validationStatus: 'Not Started',
        validationMethod: null,
      });
      markStep(next, 'Solution Planning', 'In Progress');
    },
  );
}

export function recordValidation(state, { planId, result, method, observation, policy = INVESTIGATION_POLICY } = {}) {
  if (!VALIDATION_RESULTS.has(result) || result === 'Not Started') {
    throw new Error('validation result must be In Progress, Passed, Failed, Inconclusive, or Requires Human Review');
  }
  if (result !== 'In Progress' && !VALIDATION_METHODS.has(method)) {
    throw new Error('validation method is required');
  }
  if (ATTESTED_METHODS.has(method)) {
    requiredText(observation, 'validation observation');
  }
  if (!state.plans.some((item) => item.id === planId)) {
    throw new Error('plan was not found');
  }
  const passed = result === 'Passed';
  const noted = note(
    state,
    'validation',
    'Record validation result',
    passed ? 'validation_passed' : 'validation_failed',
    passed
      ? 'Validation passed. The hypothesis is supported and stays unconfirmed.'
      : 'Validation did not pass. The hypothesis stays unconfirmed.',
    (next) => {
      const plan = next.plans.find((item) => item.id === planId);
      plan.validationStatus = result;
      plan.validationMethod = method || null;
      if (observation) {
        plan.validationObservation = requiredText(observation, 'validation observation');
      }
      next.status = 'Investigation';
      if (result === 'In Progress') {
        markStep(next, 'Resolution Validation', 'In Progress', 'Validation is in progress.');
        return;
      }
      if (result === 'Requires Human Review') {
        markStep(next, 'Resolution Validation', 'In Progress', 'problem.validationNeedsReview');
        return;
      }
      if (!passed) {
        markStep(next, 'Resolution Validation', 'Pending', 'Validation did not pass. Investigation resumed.');
        markStep(next, 'Solution Planning', 'In Progress');
        return;
      }
      const hypothesis = next.hypotheses.find((item) => item.id === plan.hypothesisId);
      if (hypothesis && hypothesis.status !== 'Confirmed' && hypothesis.status !== 'Rejected') {
        hypothesis.status = 'Supported';
      }
      markStep(
        next,
        'Resolution Validation',
        'In Progress',
        'Validation passed. The hypothesis is supported until a person confirms it.',
      );
    },
  );
  if (result === 'Failed' || result === 'Inconclusive') {
    const deeper = copy(noted);
    ensureInvestigation(deeper);
    deeper.investigation.depth += 1;
    return planInvestigation(deeper, policy);
  }
  return withInvestigationStatus(noted);
}

export function planInvestigation(state, policy = INVESTIGATION_POLICY) {
  const next = copy(state);
  ensureInvestigation(next);
  if (next.investigation.hold === 'cancelled') {
    next.investigation.status = 'Cancelled';
    return syncGaps(next);
  }
  const tasks = next.investigation.tasks;
  if (next.investigation.depth >= policy.maxDepth || tasks.length >= policy.maxTasks) {
    next.investigation.status = 'Blocked';
    return syncGaps(next);
  }
  const created = [];
  const incidentKnown = (next.evidence || []).some((item) => item.evidenceType === 'incident');
  const gaps = [
    ...(next.gaps || []).filter((gap) => gap.kind === 'request_information' && gap.status === 'Open'),
    ...(next.gaps || []).filter((gap) => searchableGap(gap)),
  ];
  for (const gap of gaps) {
    if (tasks.some((task) => task.gapId === gap.id && OPEN_PLAN.has(task.status))) {
      continue;
    }
    if (tasks.length + created.length >= policy.maxTasks) {
      next.investigation.status = 'Blocked';
      break;
    }
    const human = gap.kind === 'request_information';
    const priority = !human && incidentKnown && (gap.kind === 'check_incident' || gap.kind === 'search_knowledge') ? 0 : 1;
    const task = {
      id: sequenceId('IVT', tasks.length + created.length + 1),
      taskType: PLAN_TASK_TYPES[gap.kind] || gap.kind,
      gapId: gap.id,
      gapKind: gap.kind,
      status: human ? 'AwaitingHuman' : 'Planned',
      dependencyIds: [],
      retryCount: 0,
      maxRetries: policy.maxRetries,
      priority,
      assignedCapability: human ? 'human' : 'retrieval',
      leaseUntil: null,
      resultSummary: null,
    };
    if (gap.kind === 'check_change') {
      const bug = [...tasks, ...created].find(
        (item) => item.taskType === 'search_bugs' && item.status !== 'Cancelled' && item.status !== 'DeadLetter',
      );
      if (bug) {
        task.dependencyIds = [bug.id];
      }
    }
    created.push(task);
  }
  next.investigation.tasks = [...tasks, ...created];
  next.investigation.status = investigationStatus(next);
  return syncGaps(next);
}

export function prepareInvestigationRun(state, { now = 0, policy = INVESTIGATION_POLICY } = {}) {
  const next = copy(state);
  ensureInvestigation(next);
  if (next.investigation.hold === 'paused' || next.investigation.hold === 'cancelled') {
    if (next.investigation.hold === 'cancelled') {
      next.investigation.status = 'Cancelled';
    }
    return syncGaps(next);
  }
  const clock = Number(now);
  for (const task of next.investigation.tasks) {
    if (task.status === 'Running' && Number(task.leaseUntil) <= clock) {
      task.retryCount += 1;
      task.leaseUntil = null;
      task.status = task.retryCount > task.maxRetries ? 'DeadLetter' : 'Planned';
    }
    if (task.status === 'Failed' && task.retryCount <= task.maxRetries) {
      task.status = 'Planned';
    }
  }
  const ready = next.investigation.tasks
    .filter(
      (task) => task.status === 'Planned' && task.assignedCapability !== 'human' && dependenciesDone(task, next),
    )
    .sort((left, right) => left.priority - right.priority || left.id.localeCompare(right.id))
    .slice(0, policy.maxParallel);
  for (const task of ready) {
    task.status = 'Running';
    task.leaseUntil = clock + policy.leaseMs;
  }
  next.investigation.status = investigationStatus(next);
  return syncGaps(next);
}

export function finishInvestigationTask(state, { taskId, hits = [], failed = false } = {}) {
  const next = copy(state);
  ensureInvestigation(next);
  const task = next.investigation.tasks.find((item) => item.id === taskId);
  if (!task || task.status !== 'Running') {
    throw new Error('running investigation task was not found');
  }
  if (failed) {
    task.retryCount += 1;
    task.leaseUntil = null;
    task.resultSummary = 'failed';
    task.status = task.retryCount > task.maxRetries ? 'DeadLetter' : 'Failed';
  } else {
    const allowed = hitTypes(task.gapKind);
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
      if (next.evidence.some((item) => item.sourceObjectId === sourceObjectId)) {
        continue;
      }
      if (
        (next.gapHits || []).some((item) => item.gapId === task.gapId && item.sourceObjectId === sourceObjectId) ||
        additions.some((item) => item.sourceObjectId === sourceObjectId)
      ) {
        continue;
      }
      additions.push({
        id: sequenceId('HIT', (next.gapHits || []).length + additions.length + 1),
        gapId: task.gapId,
        evidenceType: hit.evidenceType,
        sourceObjectId,
        summary,
        decision: 'pending',
      });
    }
    next.gapHits = [...(next.gapHits || []), ...additions];
    task.status = 'Completed';
    task.leaseUntil = null;
    task.resultSummary = `${additions.length} hits`;
  }
  next.investigation.status = investigationStatus(next);
  return syncGaps(next);
}

export function cancelInvestigationTask(state, { taskId } = {}) {
  const next = copy(state);
  ensureInvestigation(next);
  const task = next.investigation.tasks.find((item) => item.id === taskId);
  if (!task) {
    throw new Error('investigation task was not found');
  }
  if (task.status !== 'Completed' && task.status !== 'DeadLetter') {
    task.status = 'Cancelled';
    task.leaseUntil = null;
  }
  next.investigation.status = investigationStatus(next);
  return syncGaps(next);
}

export function pauseInvestigation(state) {
  if (state.status === 'Closed' || state.investigation?.hold === 'cancelled') {
    throw new Error('investigation cannot be paused');
  }
  return note(
    state,
    'pause_investigation',
    'Pause investigation',
    'investigation_paused',
    'Investigation paused. Planned tasks stay stored.',
    (next) => {
      ensureInvestigation(next);
      next.investigation.hold = 'paused';
    },
  );
}

export function resumeInvestigation(state) {
  if (state.investigation?.hold !== 'paused') {
    throw new Error('investigation is not paused');
  }
  return note(
    state,
    'resume_investigation',
    'Resume investigation',
    'investigation_resumed',
    'Investigation resumed.',
    (next) => {
      ensureInvestigation(next);
      next.investigation.hold = null;
    },
  );
}

export function cancelInvestigation(state) {
  if (state.status === 'Closed') {
    throw new Error('closed problem cannot be cancelled');
  }
  return note(
    state,
    'cancel_investigation',
    'Cancel investigation',
    'investigation_cancelled',
    'Investigation cancelled. Completed tasks stay recorded.',
    (next) => {
      ensureInvestigation(next);
      next.investigation.hold = 'cancelled';
      next.investigation.status = 'Cancelled';
      for (const task of next.investigation.tasks) {
        if (task.status !== 'Completed' && task.status !== 'DeadLetter') {
          task.status = 'Cancelled';
          task.leaseUntil = null;
        }
      }
    },
  );
}

export function replanInvestigation(state) {
  if (state.investigation?.hold === 'cancelled') {
    throw new Error('investigation is cancelled');
  }
  const planned = planInvestigation(state);
  planned.audit.push({
    id: sequenceId('AUD', planned.audit.length + 1),
    action: 'investigation_replanned',
    taskId: 'RPL',
    summary: 'Replanned the open evidence gaps.',
  });
  return planned;
}

export function searchBudgetOpen(state, limit = INVESTIGATION_POLICY.maxSearches) {
  const hold = state.investigation?.hold;
  if (hold === 'paused' || hold === 'cancelled') {
    return false;
  }
  return (state.investigation?.searches || 0) < limit;
}

export function chargeSearch(state, limit = INVESTIGATION_POLICY.maxSearches) {
  const next = copy(state);
  ensureInvestigation(next);
  next.investigation.searches = (next.investigation.searches || 0) + 1;
  if (next.investigation.searches >= limit) {
    next.investigation.status = 'Blocked';
  }
  return next;
}

export function markSearchBlocked(state) {
  const next = copy(state);
  ensureInvestigation(next);
  next.investigation.status = 'Blocked';
  return next;
}

export function stampTrace(state, traceId) {
  const id = requiredText(traceId, 'trace id');
  const next = copy(state);
  ensureInvestigation(next);
  next.investigation.traceId = id;
  next.audit.push({
    id: sequenceId('AUD', next.audit.length + 1),
    action: 'trace',
    taskId: 'TRC',
    summary: id,
  });
  return next;
}

export function mergeProblems(target, source, { reason } = {}) {
  if (!target?.id || !source?.id || target.id === source.id) {
    throw new Error('merge needs two different problems');
  }
  if (target.status === 'Closed' || source.status === 'Closed') {
    throw new Error('closed problem cannot be merged');
  }
  const why = requiredText(reason, 'merge reason');
  const next = copy(target);
  for (const ticket of source.tickets || []) {
    if (!next.tickets.includes(ticket)) {
      next.tickets.push(ticket);
    }
    addRelationship(next, 'reported_as', ticket);
  }
  for (const item of source.evidence || []) {
    if (next.evidence.some((found) => found.evidenceType === item.evidenceType && found.sourceObjectId === item.sourceObjectId)) {
      continue;
    }
    next.evidence.push({ ...item, id: sequenceId('EV', next.evidence.length + 1) });
  }
  for (const item of source.relationships || []) {
    if (!RELATIONSHIPS.has(item.relation) || item.relation === 'reported_as') {
      continue;
    }
    if (next.relationships.some((found) => found.relation === item.relation && found.toId === item.toId)) {
      continue;
    }
    next.relationships.push({
      ...item,
      id: sequenceId('REL', next.relationships.length + 1),
      fromId: next.id,
    });
  }
  const merged = syncGaps(next);
  merged.audit.push({
    id: sequenceId('AUD', merged.audit.length + 1),
    action: 'problem_merged',
    taskId: 'MRG',
    summary: `${source.id}: ${why}`,
  });
  const retired = syncGaps(copy(source));
  retired.status = 'Closed';
  retired.mergedInto = target.id;
  retired.audit.push({
    id: sequenceId('AUD', retired.audit.length + 1),
    action: 'problem_merged',
    taskId: 'MRG',
    summary: `merged into ${target.id}: ${why}`,
  });
  return { target: merged, source: retired };
}

export function splitProblem(state, { problemId, ticketKeys, summary } = {}) {
  const keys = [...new Set((Array.isArray(ticketKeys) ? ticketKeys : []).map((item) => String(item || '').trim()).filter(Boolean))];
  if (!problemId || problemId === state.id) {
    throw new Error('split needs a new problem id');
  }
  if (keys.length === 0 || keys.length >= (state.tickets || []).length || keys.some((key) => !state.tickets.includes(key))) {
    throw new Error('split must move some but not all tickets');
  }
  const remaining = copy(state);
  remaining.tickets = remaining.tickets.filter((key) => !keys.includes(key));
  remaining.relationships = (remaining.relationships || []).filter(
    (item) => !(item.relation === 'reported_as' && keys.includes(item.toId)),
  );
  const kept = syncGaps(remaining);
  kept.audit.push({
    id: sequenceId('AUD', kept.audit.length + 1),
    action: 'problem_split',
    taskId: 'SPL',
    summary: `${keys.join(',')} -> ${problemId}`,
  });
  let created = openProblem(null, {
    problemId,
    summary: summary || state.summary,
    ticketKey: keys[0],
    description: state.description || '',
  });
  for (const key of keys.slice(1)) {
    created = linkTicket(created, key);
  }
  created.audit.push({
    id: sequenceId('AUD', created.audit.length + 1),
    action: 'problem_split',
    taskId: 'SPL',
    summary: `split from ${state.id}`,
  });
  return { remaining: kept, created };
}

export function relationshipGraph(state) {
  const nodes = [];
  const seen = new Set();
  const addNode = (id, kind) => {
    if (!id || seen.has(`${kind}:${id}`)) {
      return;
    }
    seen.add(`${kind}:${id}`);
    nodes.push({ id, kind });
  };
  addNode(state?.id, 'problem');
  for (const ticket of state?.tickets || []) {
    addNode(ticket, 'ticket');
  }
  for (const item of state?.evidence || []) {
    addNode(item.sourceObjectId, item.evidenceType);
  }
  for (const item of state?.relationships || []) {
    addNode(item.toId, item.relation);
  }
  const edges = [];
  const edgeKeys = new Set();
  const addEdge = (from, relation, to) => {
    const key = `${from}|${relation}|${to}`;
    if (!from || !to || edgeKeys.has(key)) {
      return;
    }
    edgeKeys.add(key);
    edges.push({ from, relation, to });
  };
  for (const ticket of state?.tickets || []) {
    addEdge(state.id, 'reported_as', ticket);
  }
  for (const item of state?.evidence || []) {
    addEdge(state.id, 'evidence', item.sourceObjectId);
  }
  for (const item of state?.relationships || []) {
    if (item.relation === 'reported_as') {
      continue;
    }
    addEdge(item.fromId || state.id, item.relation, item.toId);
  }
  return { nodes, edges };
}

export function recordRelationship(state, { relation, toId, evidenceId } = {}) {
  if (!['dependency', 'affected_by', 'similarity', 'correlation'].includes(relation)) {
    throw new Error('relationship cannot be recorded as a cause');
  }
  const target = requiredText(toId, 'relationship target');
  evidenceByIds(state, [evidenceId]);
  return note(
    state,
    'relationship',
    'Record a proposed relationship',
    'relationship_proposed',
    'Recorded a relationship. It is not a cause.',
    (next) => {
      if (next.relationships.some((item) => item.relation === relation && item.toId === target)) {
        return;
      }
      next.relationships.push({
        id: sequenceId('REL', next.relationships.length + 1),
        relation,
        fromId: next.id,
        toId: target,
        status: 'Proposed',
        evidenceId,
      });
    },
  );
}

export function confirmCause(state, { relation, toId, evidenceId, confirmer, basis } = {}) {
  if (!CAUSAL_RELATIONS.has(relation)) {
    throw new Error('only a confirmed cause or fix can be verified');
  }
  const target = requiredText(toId, 'relationship target');
  const name = requiredText(confirmer, 'confirmer');
  const reason = requiredText(basis, 'cause basis');
  evidenceByIds(state, [evidenceId]);
  return note(
    state,
    'relationship',
    'Verify a cause or fix',
    'cause_verified',
    'A person verified a cause or fix. The hypothesis is unchanged.',
    (next) => {
      next.relationships.push({
        id: sequenceId('REL', next.relationships.length + 1),
        relation,
        fromId: next.id,
        toId: target,
        status: 'Verified',
        evidenceId,
        confirmer: name,
        basis: reason,
      });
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

export function revertPublication(state, knowledgeId) {
  return note(
    state,
    'knowledge',
    'Revert publication',
    'knowledge_publication_failed',
    'Publication did not enter the knowledge index. The draft stays in review.',
    (next) => {
      const knowledge = (next.knowledge || []).find((item) => item.id === knowledgeId);
      if (knowledge && knowledge.status === 'Published') {
        knowledge.status = 'Pending review';
      }
      const action = [...(next.actions || [])]
        .reverse()
        .find((item) => item.actionType === 'publish_knowledge' && item.target === knowledgeId && item.status === 'Executed');
      if (action) {
        action.status = 'Failed';
        action.resultRef = 'execution_failed';
      }
      next.status = 'Investigation';
    },
  );
}

export function closeProblem(state) {
  if (state.status === 'Closed') {
    return syncGaps(copy(state));
  }
  const published = (state.knowledge || []).some((item) => item.status === 'Published' && String(item.body || '').trim());
  if (!published) {
    throw new Error('published knowledge is required before closing');
  }
  return note(
    state,
    'closure',
    'Close problem',
    'problem_closed',
    'A person closed the problem after knowledge was published.',
    (next) => {
      next.status = 'Closed';
    },
  );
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
    async delete(problemId) {
      records.delete(problemId);
      return { deleted: true, problemId };
    },
    async list() {
      return [...records.values()].map((item) => structuredClone(item));
    },
  };
}

export function toResolution(state) {
  const current = presentValidationReview(syncGaps(state));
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
      graph: relationshipGraph(current),
      investigation: {
        ...(current.investigation || { depth: 0, tasks: [] }),
        status: canonicalInvestigationStatus(current.investigation?.status),
      },
    },
  };
}

function presentValidationReview(state) {
  const waiting = (state.plans || []).some((plan) => plan.validationStatus === 'Requires Human Review');
  if (!waiting) {
    return state;
  }
  const next = copy(state);
  const step = (next.steps || []).find((item) => item.name === 'Resolution Validation');
  if (step && (step.status === 'Pending' || step.detail === 'Validation needs another person to review. The hypothesis stays unconfirmed.')) {
    step.status = 'In Progress';
    step.detail = 'problem.validationNeedsReview';
  }
  return next;
}

function blank(problemId, summary) {
  return {
    id: problemId,
    summary,
    status: 'Open',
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
    investigation: { status: 'Planned', depth: 0, tasks: [], hold: null, searches: 0, traceId: null },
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
    investigation: copyInvestigation(state.investigation),
  };
}

function copyInvestigation(investigation) {
  const current = investigation || { status: 'Planned', depth: 0, tasks: [] };
  return {
    status: canonicalInvestigationStatus(current.status),
    depth: current.depth || 0,
    hold: current.hold || null,
    searches: current.searches || 0,
    traceId: current.traceId || null,
    tasks: (current.tasks || []).map((task) => ({
      ...task,
      dependencyIds: [...(task.dependencyIds || [])],
    })),
  };
}

function provenance({ collectedAt, observedAt, sourceLocator, permissionBasis }) {
  return {
    ...(collectedAt ? { collectedAt } : {}),
    ...(observedAt ? { observedAt } : {}),
    ...(sourceLocator ? { sourceLocator } : {}),
    ...(permissionBasis ? { permissionBasis } : {}),
  };
}

function ensureInvestigation(state) {
  if (!state.investigation) {
    state.investigation = { status: 'Running', depth: 0, tasks: [] };
  }
  state.investigation.tasks = state.investigation.tasks || [];
  state.investigation.depth = state.investigation.depth || 0;
}

function dependenciesDone(task, state) {
  return (task.dependencyIds || []).every((id) =>
    state.investigation.tasks.some((item) => item.id === id && item.status === 'Completed'),
  );
}

export function canonicalInvestigationStatus(status) {
  if (!status) {
    return 'Planned';
  }
  return INVESTIGATION_STATUS_ALIAS[status] || status;
}

function investigationStatus(state) {
  if (state.investigation?.hold === 'cancelled') {
    return 'Cancelled';
  }
  if ((state.plans || []).some((plan) => plan.validationStatus === 'Passed')) {
    return 'Completed';
  }
  if ((state.investigation?.searches || 0) >= INVESTIGATION_POLICY.maxSearches) {
    return 'Blocked';
  }
  const tasks = state.investigation?.tasks || [];
  const waiting = (state.gaps || []).some((gap) => gap.kind === 'request_information' && gap.status === 'Open');
  if (waiting || tasks.some((task) => task.status === 'AwaitingHuman')) {
    return 'AwaitingHumanInput';
  }
  const runnable = tasks.some((task) => task.status === 'Planned' || task.status === 'Running' || task.status === 'Failed');
  const completed = tasks.some((task) => task.status === 'Completed');
  const dead = tasks.some((task) => task.status === 'DeadLetter');
  if (dead && !runnable) {
    return 'Failed';
  }
  if (completed && runnable) {
    return 'PartiallyCompleted';
  }
  const openRetrieval = (state.gaps || []).some((gap) => searchableGap(gap));
  const executed = (state.actions || []).some((action) => action.status === 'Executed');
  if (!runnable && !openRetrieval && executed) {
    return 'Completed';
  }
  if (!runnable && !openRetrieval) {
    return tasks.length > 0 ? 'Completed' : 'Planned';
  }
  return 'Running';
}

function withInvestigationStatus(state) {
  const next = copy(state);
  ensureInvestigation(next);
  next.investigation.status = investigationStatus(next);
  return syncGaps(next);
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
    gap('GAP-similar-ticket', 'similar_ticket', next.tickets.length > 1, 'similarTicket'),
    gap('GAP-collect-evidence', 'collect_evidence', next.evidence.length > 0, 'collectEvidence'),
    gap(
      'GAP-search-knowledge',
      'search_knowledge',
      next.evidence.some((item) => item.evidenceType === 'knowledge'),
      'searchKnowledge',
    ),
    gap(
      'GAP-check-incident',
      'check_incident',
      next.evidence.some((item) => item.evidenceType === 'incident'),
      'checkIncident',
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
  refreshProblemStatus(next);
  return next;
}

function refreshProblemStatus(state) {
  if (state.status === 'Closed') {
    return;
  }
  const previous = state.status === 'Investigation' ? 'Investigating' : state.status;
  if ((state.actions || []).some((item) => item.status === 'AwaitingApproval')) {
    state.status = 'AwaitingApproval';
    return;
  }
  if (
    (state.plans || []).some(
      (plan) => plan.validationStatus === 'In Progress' || plan.validationStatus === 'Requires Human Review',
    )
  ) {
    state.status = 'Validation';
    return;
  }
  const confirmed = (state.hypotheses || []).some((item) => item.status === 'Confirmed');
  const passed = (state.plans || []).some((plan) => plan.validationStatus === 'Passed');
  if (confirmed && passed) {
    state.status = 'Resolved';
    return;
  }
  const failed = (state.plans || []).some(
    (plan) => plan.validationStatus === 'Failed' || plan.validationStatus === 'Inconclusive',
  );
  if (failed && (previous === 'Resolved' || previous === 'Reopened')) {
    state.status = 'Reopened';
    return;
  }
  if ((state.actions || []).some((item) => item.status === 'Executed' && item.actionType !== 'confluence_draft')) {
    state.status = 'InResolution';
    return;
  }
  if ((state.gaps || []).some((gap) => gap.kind === 'request_information' && gap.status === 'Open')) {
    state.status = 'AwaitingInformation';
    return;
  }
  if ((state.tickets || []).length === 0) {
    state.status = 'Open';
    return;
  }
  state.status = 'Investigating';
}

function searchableGap(gap) {
  return gap.status === 'Open' && gap.kind !== 'human_confirmation' && gap.kind !== 'request_information';
}

export function searchableGapIds(state) {
  return (state.gaps || []).filter((item) => searchableGap(item)).map((item) => item.id);
}

export function refreshGaps(state) {
  return syncGaps(state);
}

function hitTypes(kind) {
  if (kind === 'link_ticket' || kind === 'similar_ticket') {
    return new Set(['ticket']);
  }
  if (kind === 'check_change') {
    return new Set(['pull_request', 'commit']);
  }
  if (kind === 'check_deployment') {
    return new Set(['deployment']);
  }
  if (kind === 'check_incident') {
    return new Set(['incident']);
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
