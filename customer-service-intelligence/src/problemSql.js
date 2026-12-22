import { sql as forgeSql } from '@forge/sql';
import { canonicalInvestigationStatus } from './investigationState.js';
import { applyMigrations } from './migration.js';

let schemaReady;

export function createSqlProblemStore(sql = forgeSql, ensure = ensureSchema) {
  return {
    async read(problemId) {
      await ensure();
      const problem = await query(
        sql,
        'SELECT problem_id, summary, status, investigation_status, investigation_depth, investigation_hold, investigation_trace, investigation_searches FROM problems WHERE problem_id = ?',
        problemId,
      );
      if (problem.rows.length === 0) {
        return null;
      }
      const [tickets, steps, evidence, hypotheses, tasks, audit, links, plans, actions, knowledge, provenance, relationships, gaps, confirmations, gapHits, agentRuns, agentSteps, observations, planTasks] =
        await Promise.all([
        query(sql, 'SELECT ticket_key FROM problem_tickets WHERE problem_id = ? ORDER BY ticket_key', problemId),
        query(
          sql,
          'SELECT position, name, status, detail FROM investigation_steps WHERE problem_id = ? ORDER BY position',
          problemId,
        ),
        query(
          sql,
          'SELECT evidence_id, evidence_type, source_system, source_object_id, summary, validation_status FROM evidence WHERE problem_id = ? ORDER BY evidence_id',
          problemId,
        ),
        query(
          sql,
          'SELECT hypothesis_id, title, status, likelihood, supporting, contradicting, impact_scope, confidence, confidence_basis, confirmed_at FROM hypotheses WHERE problem_id = ? ORDER BY hypothesis_id',
          problemId,
        ),
        query(
          sql,
          'SELECT task_id, task_type, title, status, idempotency_key, depends_on_task_id FROM tasks WHERE problem_id = ? ORDER BY task_id',
          problemId,
        ),
        query(
          sql,
          'SELECT audit_id, action, task_id, summary FROM investigation_audits WHERE problem_id = ? ORDER BY audit_id',
          problemId,
        ),
        query(
          sql,
          'SELECT hypothesis_id, evidence_id, role FROM hypothesis_evidence WHERE problem_id = ? ORDER BY evidence_id',
          problemId,
        ),
        query(
          sql,
          'SELECT plan_id, hypothesis_id, summary, validation_criteria, validation_status, risk, executor, rollback_plan, validation_method, plan_extra FROM resolution_plans WHERE problem_id = ? ORDER BY plan_id',
          problemId,
        ),
        query(
          sql,
          'SELECT action_id, action_type, risk_level, target, summary, status, idempotency_key, result_ref FROM problem_actions WHERE problem_id = ? ORDER BY action_id',
          problemId,
        ),
        query(
          sql,
          'SELECT knowledge_id, title, status, source_action_id, source_hypothesis_id, body FROM knowledge_records WHERE problem_id = ? ORDER BY knowledge_id',
          problemId,
        ),
        query(
          sql,
          'SELECT evidence_id, collected_at, source_locator, permission_basis, observed_at FROM evidence_provenance WHERE problem_id = ? ORDER BY evidence_id',
          problemId,
        ),
        query(
          sql,
          'SELECT relationship_id, relation, from_id, to_id, relation_status, evidence_id, confirmer, basis FROM problem_relationships WHERE problem_id = ? ORDER BY relationship_id',
          problemId,
        ),
        query(
          sql,
          'SELECT gap_id, kind, status, detail, hypothesis_id FROM investigation_gaps WHERE problem_id = ? ORDER BY gap_id',
          problemId,
        ),
        query(
          sql,
          'SELECT hypothesis_id, confirmer, basis FROM hypothesis_confirmations WHERE problem_id = ? ORDER BY hypothesis_id',
          problemId,
        ),
        query(
          sql,
          'SELECT hit_id, gap_id, evidence_type, source_object_id, summary, decision FROM gap_hits WHERE problem_id = ? ORDER BY hit_id',
          problemId,
        ),
        query(sql, 'SELECT run_id, status FROM agent_runs WHERE problem_id = ? ORDER BY run_id', problemId),
        query(
          sql,
          'SELECT run_id, step_id, gap_id, status, hit_ids FROM agent_steps WHERE problem_id = ? ORDER BY step_id',
          problemId,
        ),
        query(
          sql,
          'SELECT observation_id, section, label, value, basis FROM problem_observations WHERE problem_id = ? ORDER BY observation_id',
          problemId,
        ),
        query(
          sql,
          'SELECT task_id, task_type, gap_id, gap_kind, status, dependency_ids, retry_count, max_retries, priority, assigned_capability, lease_until, result_summary FROM plan_tasks WHERE problem_id = ? ORDER BY task_id',
          problemId,
        ),
      ]);
      const row = problem.rows[0];
      return {
        id: row.problem_id,
        summary: row.summary,
        status: row.status,
        investigation: {
          status: canonicalInvestigationStatus(row.investigation_status),
          depth: row.investigation_depth || 0,
          hold: row.investigation_hold || null,
          traceId: row.investigation_trace || null,
          searches: Number(row.investigation_searches) || 0,
          tasks: (planTasks?.rows || []).map((item) => ({
            id: item.task_id,
            taskType: item.task_type,
            gapId: item.gap_id,
            gapKind: item.gap_kind,
            status: item.status,
            dependencyIds: item.dependency_ids ? String(item.dependency_ids).split(',').filter(Boolean) : [],
            retryCount: item.retry_count,
            maxRetries: item.max_retries,
            priority: item.priority,
            assignedCapability: item.assigned_capability,
            leaseUntil: item.lease_until,
            resultSummary: item.result_summary,
          })),
        },
        tickets: tickets.rows.map((item) => item.ticket_key),
        steps: steps.rows.map((item) => ({
          name: item.name,
          status: item.status,
          ...(item.detail ? { detail: item.detail } : {}),
        })),
        evidence: evidence.rows.map((item) => {
          const origin = provenance.rows.find((row) => row.evidence_id === item.evidence_id);
          return {
            id: item.evidence_id,
            evidenceType: item.evidence_type,
            sourceSystem: item.source_system,
            sourceObjectId: item.source_object_id,
            summary: item.summary,
            validationStatus: item.validation_status,
            ...(origin?.collected_at ? { collectedAt: origin.collected_at } : {}),
            ...(origin?.observed_at ? { observedAt: origin.observed_at } : {}),
            ...(origin?.source_locator ? { sourceLocator: origin.source_locator } : {}),
            ...(origin?.permission_basis ? { permissionBasis: origin.permission_basis } : {}),
          };
        }),
        hypotheses: hypotheses.rows.map((item) => {
          const confirmation = confirmations.rows.find((row) => row.hypothesis_id === item.hypothesis_id);
          return {
            id: item.hypothesis_id,
            title: item.title,
            status: item.status,
            ...(item.likelihood ? { likelihood: item.likelihood } : {}),
            supportingEvidenceIds: linkedIds(links.rows, item.hypothesis_id, 'supporting'),
            contradictingEvidenceIds: linkedIds(links.rows, item.hypothesis_id, 'contradicting'),
            supporting: item.supporting,
            ...(item.contradicting ? { contradicting: item.contradicting } : {}),
            ...(confirmation?.confirmer ? { confirmer: confirmation.confirmer } : {}),
            ...(confirmation?.basis ? { confirmationBasis: confirmation.basis } : {}),
            ...(item.impact_scope ? { impactScope: item.impact_scope } : {}),
            ...(item.confidence ? { confidence: item.confidence } : {}),
            ...(item.confidence_basis ? { confidenceBasis: item.confidence_basis } : {}),
            ...(item.confirmed_at ? { confirmedAt: item.confirmed_at } : {}),
          };
        }),
        plans: plans.rows.map((item) => ({
          id: item.plan_id,
          hypothesisId: item.hypothesis_id,
          summary: item.summary,
          validationCriteria: item.validation_criteria,
          validationStatus: item.validation_status,
          ...(item.risk ? { risk: item.risk } : {}),
          ...(item.executor ? { executor: item.executor } : {}),
          ...(item.rollback_plan ? { rollback: item.rollback_plan } : {}),
          ...(item.validation_method ? { validationMethod: item.validation_method } : {}),
          ...planExtra(item.plan_extra),
        })),
        actions: actions.rows.map((item) => ({
          id: item.action_id,
          actionType: item.action_type,
          riskLevel: item.risk_level,
          target: item.target,
          summary: item.summary,
          status: item.status,
          idempotencyKey: item.idempotency_key,
          resultRef: item.result_ref,
        })),
        knowledge: knowledge.rows.map((item) => ({
          id: item.knowledge_id,
          title: item.title,
          status: item.status,
          ...(item.source_hypothesis_id
            ? { sourceHypothesisId: item.source_hypothesis_id }
            : { sourceActionId: item.source_action_id }),
          ...(item.body ? { body: item.body } : {}),
        })),
        tasks: tasks.rows.map((item) => ({
          id: item.task_id,
          taskType: item.task_type,
          title: item.title,
          status: item.status,
          idempotencyKey: item.idempotency_key,
          dependsOnTaskId: item.depends_on_task_id,
        })),
        audit: audit.rows.map((item) => ({
          id: item.audit_id,
          action: item.action,
          taskId: item.task_id,
          summary: item.summary,
        })),
        recommendedActions: [],
        relationships: relationships.rows.map((item) => ({
          id: item.relationship_id,
          relation: item.relation,
          fromId: item.from_id,
          toId: item.to_id,
          ...(item.relation_status ? { status: item.relation_status } : {}),
          ...(item.evidence_id ? { evidenceId: item.evidence_id } : {}),
          ...(item.confirmer ? { confirmer: item.confirmer } : {}),
          ...(item.basis ? { basis: item.basis } : {}),
        })),
        gaps: gaps.rows.map((item) => ({
          id: item.gap_id,
          kind: item.kind,
          status: item.status,
          detail: item.detail,
          ...(item.hypothesis_id ? { hypothesisId: item.hypothesis_id } : {}),
        })),
        gapHits: gapHits.rows.map((item) => ({
          id: item.hit_id,
          gapId: item.gap_id,
          evidenceType: item.evidence_type,
          sourceObjectId: item.source_object_id,
          summary: item.summary,
          decision: item.decision,
        })),
        understanding: observations.rows
          .filter((item) => item.section === 'understanding')
          .map((item) => ({ label: item.label, value: item.value, basis: item.basis })),
        context: observations.rows
          .filter((item) => item.section === 'context')
          .map((item) => ({ label: item.label, value: item.value, basis: item.basis })),
        agentRuns: agentRuns.rows.map((run) => ({
          id: run.run_id,
          status: run.status,
          steps: agentSteps.rows
            .filter((step) => step.run_id === run.run_id)
            .map((step) => ({
              id: step.step_id,
              gapId: step.gap_id,
              status: step.status,
              hitIds: step.hit_ids ? String(step.hit_ids).split(',') : [],
            })),
        })),
      };
    },
    async save(state) {
      await ensure();
      const problemId = state.id;
      await deleteProblemRows(sql, problemId);
      await query(
        sql,
        'INSERT INTO problems (problem_id, summary, status, investigation_status, investigation_depth, investigation_hold, investigation_trace, investigation_searches) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        problemId,
        state.summary,
        state.status,
        state.investigation?.status || 'Planned',
        state.investigation?.depth || 0,
        state.investigation?.hold || null,
        state.investigation?.traceId || null,
        state.investigation?.searches || 0,
      );
      for (const ticketKey of state.tickets) {
        await query(
          sql,
          'INSERT INTO problem_tickets (problem_id, ticket_key) VALUES (?, ?)',
          problemId,
          ticketKey,
        );
      }
      for (const [position, step] of state.steps.entries()) {
        await query(
          sql,
          'INSERT INTO investigation_steps (problem_id, position, name, status, detail) VALUES (?, ?, ?, ?, ?)',
          problemId,
          position,
          step.name,
          step.status,
          step.detail ?? null,
        );
      }
      for (const item of state.evidence) {
        await query(
          sql,
          'INSERT INTO evidence (problem_id, evidence_id, evidence_type, source_system, source_object_id, summary, validation_status) VALUES (?, ?, ?, ?, ?, ?, ?)',
          problemId,
          item.id,
          item.evidenceType,
          item.sourceSystem,
          item.sourceObjectId,
          item.summary,
          item.validationStatus,
        );
        if (item.collectedAt || item.observedAt || item.sourceLocator || item.permissionBasis) {
          await query(
            sql,
            'INSERT INTO evidence_provenance (problem_id, evidence_id, collected_at, source_locator, permission_basis, observed_at) VALUES (?, ?, ?, ?, ?, ?)',
            problemId,
            item.id,
            item.collectedAt ?? null,
            item.sourceLocator ?? null,
            item.permissionBasis ?? null,
            item.observedAt ?? null,
          );
        }
      }
      for (const item of state.hypotheses) {
        await query(
          sql,
          'INSERT INTO hypotheses (problem_id, hypothesis_id, title, status, likelihood, supporting, contradicting, impact_scope, confidence, confidence_basis, confirmed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          problemId,
          item.id,
          item.title,
          item.status,
          item.likelihood ?? null,
          item.supporting,
          item.contradicting ?? null,
          item.impactScope ?? null,
          item.confidence ?? null,
          item.confidenceBasis ?? null,
          item.confirmedAt ?? null,
        );
        if (item.confirmer) {
          await query(
            sql,
            'INSERT INTO hypothesis_confirmations (problem_id, hypothesis_id, confirmer, basis) VALUES (?, ?, ?, ?)',
            problemId,
            item.id,
            item.confirmer,
            item.confirmationBasis ?? '',
          );
        }
        for (const evidenceId of item.supportingEvidenceIds || []) {
          await query(
            sql,
            'INSERT INTO hypothesis_evidence (problem_id, hypothesis_id, evidence_id, role) VALUES (?, ?, ?, ?)',
            problemId,
            item.id,
            evidenceId,
            'supporting',
          );
        }
        for (const evidenceId of item.contradictingEvidenceIds || []) {
          await query(
            sql,
            'INSERT INTO hypothesis_evidence (problem_id, hypothesis_id, evidence_id, role) VALUES (?, ?, ?, ?)',
            problemId,
            item.id,
            evidenceId,
            'contradicting',
          );
        }
      }
      for (const plan of state.plans || []) {
        await query(
          sql,
          'INSERT INTO resolution_plans (problem_id, plan_id, hypothesis_id, summary, validation_criteria, validation_status, risk, executor, rollback_plan, validation_method, plan_extra) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          problemId,
          plan.id,
          plan.hypothesisId,
          plan.summary,
          plan.validationCriteria,
          plan.validationStatus,
          plan.risk || null,
          plan.executor || null,
          plan.rollback || null,
          plan.validationMethod || null,
          planExtraJson(plan),
        );
      }
      for (const action of state.actions || []) {
        await query(
          sql,
          'INSERT INTO problem_actions (problem_id, action_id, action_type, risk_level, target, summary, status, idempotency_key, result_ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          problemId,
          action.id,
          action.actionType,
          action.riskLevel,
          action.target,
          action.summary,
          action.status,
          action.idempotencyKey,
          action.resultRef,
        );
      }
      for (const item of state.knowledge || []) {
        await query(
          sql,
          'INSERT INTO knowledge_records (problem_id, knowledge_id, title, status, source_action_id, source_hypothesis_id, body) VALUES (?, ?, ?, ?, ?, ?, ?)',
          problemId,
          item.id,
          item.title,
          item.status,
          item.sourceActionId || item.sourceHypothesisId || '',
          item.sourceHypothesisId ?? null,
          item.body ?? null,
        );
      }
      let observationSequence = 1;
      for (const item of state.understanding || []) {
        await query(
          sql,
          'INSERT INTO problem_observations (problem_id, observation_id, section, label, value, basis) VALUES (?, ?, ?, ?, ?, ?)',
          problemId,
          observationId(observationSequence),
          'understanding',
          item.label,
          item.value,
          item.basis,
        );
        observationSequence += 1;
      }
      for (const item of state.context || []) {
        await query(
          sql,
          'INSERT INTO problem_observations (problem_id, observation_id, section, label, value, basis) VALUES (?, ?, ?, ?, ?, ?)',
          problemId,
          observationId(observationSequence),
          'context',
          item.label,
          item.value,
          item.basis,
        );
        observationSequence += 1;
      }
      for (const item of state.tasks) {
        await query(
          sql,
          'INSERT INTO tasks (problem_id, task_id, task_type, title, status, idempotency_key, depends_on_task_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
          problemId,
          item.id,
          item.taskType,
          item.title,
          item.status,
          item.idempotencyKey,
          item.dependsOnTaskId,
        );
      }
      for (const item of state.investigation?.tasks || []) {
        await query(
          sql,
          'INSERT INTO plan_tasks (problem_id, task_id, task_type, gap_id, gap_kind, status, dependency_ids, retry_count, max_retries, priority, assigned_capability, lease_until, result_summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          problemId,
          item.id,
          item.taskType,
          item.gapId,
          item.gapKind,
          item.status,
          (item.dependencyIds || []).join(','),
          item.retryCount || 0,
          item.maxRetries || 0,
          item.priority || 0,
          item.assignedCapability,
          item.leaseUntil ?? null,
          item.resultSummary ?? null,
        );
      }
      for (const item of state.relationships || []) {
        await query(
          sql,
          'INSERT INTO problem_relationships (problem_id, relationship_id, relation, from_id, to_id, relation_status, evidence_id, confirmer, basis) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          problemId,
          item.id,
          item.relation,
          item.fromId,
          item.toId,
          item.status ?? null,
          item.evidenceId ?? null,
          item.confirmer ?? null,
          item.basis ?? null,
        );
      }
      for (const item of state.gaps || []) {
        await query(
          sql,
          'INSERT INTO investigation_gaps (problem_id, gap_id, kind, status, detail, hypothesis_id) VALUES (?, ?, ?, ?, ?, ?)',
          problemId,
          item.id,
          item.kind,
          item.status,
          item.detail,
          item.hypothesisId ?? null,
        );
      }
      for (const item of state.gapHits || []) {
        await query(
          sql,
          'INSERT INTO gap_hits (problem_id, hit_id, gap_id, evidence_type, source_object_id, summary, decision) VALUES (?, ?, ?, ?, ?, ?, ?)',
          problemId,
          item.id,
          item.gapId,
          item.evidenceType,
          item.sourceObjectId,
          item.summary,
          item.decision,
        );
      }
      for (const run of state.agentRuns || []) {
        await query(
          sql,
          'INSERT INTO agent_runs (problem_id, run_id, status) VALUES (?, ?, ?)',
          problemId,
          run.id,
          run.status,
        );
        for (const step of run.steps || []) {
          await query(
            sql,
            'INSERT INTO agent_steps (problem_id, run_id, step_id, gap_id, status, hit_ids) VALUES (?, ?, ?, ?, ?, ?)',
            problemId,
            run.id,
            step.id,
            step.gapId,
            step.status,
            (step.hitIds || []).join(','),
          );
        }
      }
      for (const item of state.audit) {
        await query(
          sql,
          'INSERT INTO investigation_audits (problem_id, audit_id, action, task_id, summary) VALUES (?, ?, ?, ?, ?)',
          problemId,
          item.id,
          item.action,
          item.taskId,
          item.summary,
        );
      }
      return state;
    },
    async delete(problemId) {
      await ensure();
      await deleteProblemRows(sql, problemId);
      return { deleted: true, problemId };
    },
    async list() {
      await ensure();
      const [problems, tickets, evidence, hypotheses, knowledge] = await Promise.all([
        query(sql, 'SELECT problem_id, summary, status FROM problems ORDER BY problem_id'),
        query(sql, 'SELECT problem_id, ticket_key FROM problem_tickets ORDER BY ticket_key'),
        query(
          sql,
          'SELECT problem_id, evidence_id, evidence_type, source_object_id, summary FROM evidence ORDER BY evidence_id',
        ),
        query(sql, 'SELECT problem_id, hypothesis_id, status FROM hypotheses ORDER BY hypothesis_id'),
        query(sql, 'SELECT problem_id, knowledge_id, title, status FROM knowledge_records ORDER BY knowledge_id'),
      ]);
      return problems.rows.map((item) => ({
        id: item.problem_id,
        summary: item.summary,
        status: item.status,
        tickets: tickets.rows
          .filter((row) => row.problem_id === item.problem_id)
          .map((row) => row.ticket_key),
        evidence: evidence.rows
          .filter((row) => row.problem_id === item.problem_id)
          .map((row) => ({
            id: row.evidence_id,
            evidenceType: row.evidence_type,
            sourceObjectId: row.source_object_id,
            summary: row.summary,
          })),
        hypotheses: hypotheses.rows
          .filter((row) => row.problem_id === item.problem_id)
          .map((row) => ({ id: row.hypothesis_id, status: row.status })),
        knowledge: knowledge.rows
          .filter((row) => row.problem_id === item.problem_id)
          .map((row) => ({ id: row.knowledge_id, title: row.title, status: row.status })),
      }));
    },
  };
}

function ensureSchema() {
  schemaReady ??= applyMigrations();
  return schemaReady;
}

function linkedIds(rows, hypothesisId, role) {
  return rows.filter((item) => item.hypothesis_id === hypothesisId && item.role === role).map((item) => item.evidence_id);
}

function query(sql, statement, ...params) {
  return sql.prepare(statement).bindParams(...params).execute();
}

async function deleteProblemRows(sql, problemId) {
  await query(sql, 'DELETE FROM problem_tickets WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM investigation_steps WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM evidence WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM hypothesis_evidence WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM resolution_plans WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM hypotheses WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM tasks WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM problem_actions WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM knowledge_records WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM investigation_audits WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM evidence_provenance WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM problem_relationships WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM investigation_gaps WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM gap_hits WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM agent_steps WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM agent_runs WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM hypothesis_confirmations WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM problem_observations WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM plan_tasks WHERE problem_id = ?', problemId);
  await query(sql, 'DELETE FROM problems WHERE problem_id = ?', problemId);
}

function observationId(sequence) {
  return `OBS-${String(sequence).padStart(4, '0')}`;
}

function planExtraJson(plan) {
  const extra = {};
  for (const key of ['targetSystem', 'precondition', 'expectedResult', 'validationObservation']) {
    if (plan[key]) {
      extra[key] = plan[key];
    }
  }
  return Object.keys(extra).length ? JSON.stringify(extra) : null;
}

function planExtra(raw) {
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}
