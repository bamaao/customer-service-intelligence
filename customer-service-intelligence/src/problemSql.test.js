import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createSqlProblemStore } from './problemSql.js';
import {
  openProblem,
  proposeHypothesis,
  proposeSolution,
  recordDiagnostic,
  recordEvidence,
  recordValidation,
} from './investigationState.js';

function scriptedSql(responses) {
  const calls = [];
  return {
    calls,
    prepare(query) {
      return {
        bindParams(...params) {
          return {
            execute: async () => {
              calls.push({ query, params });
              const next = responses.shift();
              if (!next) {
                return { rows: [] };
              }
              return next;
            },
          };
        },
      };
    },
  };
}

test('a saved investigation reloads tickets, evidence, and task dependency', async () => {
  const stored = [];
  const sql = scriptedSql([]);
  const store = createSqlProblemStore(sql, async () => {});
  const state = recordDiagnostic({
    id: 'PRB-7',
    summary: 'Timeouts',
    status: 'Investigation',
    tickets: ['SD-2', 'SD-1'],
    steps: [{ name: 'Problem Understanding', status: 'In Progress', detail: 'Opened' }],
    hypotheses: [
      {
        id: 'A',
        title: 'Pool exhaustion',
        status: 'Under Investigation',
        supporting: 'A recent change.',
        contradicting: 'No metric yet.',
      },
    ],
    evidence: [
      {
        id: 'EV-1',
        evidenceType: 'similar_tickets',
        sourceSystem: 'jsm',
        sourceObjectId: 'SD-2',
        summary: 'Earlier timeout',
        validationStatus: 'observed',
      },
    ],
    tasks: [],
    audit: [],
    recommendedActions: [],
  });

  await store.save(state);
  const inserted = sql.calls.filter((call) => call.query.startsWith('INSERT INTO tasks'));
  assert.equal(inserted[0].params[6], null);
  assert.equal(sql.calls.some((call) => call.query.startsWith('INSERT INTO problem_tickets') && call.params[1] === 'SD-2'), true);

  stored.push(state);
  const reader = scriptedSql([
    { rows: [{ problem_id: 'PRB-7', summary: 'Timeouts', status: 'Investigation' }] },
    { rows: [{ ticket_key: 'SD-1' }, { ticket_key: 'SD-2' }] },
    { rows: [{ position: 0, name: 'Problem Understanding', status: 'In Progress', detail: 'Opened' }] },
    {
      rows: [
        {
          evidence_id: 'EV-1',
          evidence_type: 'similar_tickets',
          source_system: 'jsm',
          source_object_id: 'SD-2',
          summary: 'Earlier timeout',
          validation_status: 'observed',
        },
      ],
    },
    {
      rows: [
        {
          hypothesis_id: 'A',
          title: 'Pool exhaustion',
          status: 'Under Investigation',
          likelihood: null,
          supporting: 'A recent change.',
          contradicting: 'No metric yet.',
        },
      ],
    },
    {
      rows: [
        {
          task_id: 'TSK-1',
          task_type: 'diagnostic',
          title: 'Record diagnostic task',
          status: 'Recorded',
          idempotency_key: 'PRB-7:diagnostic:1',
          depends_on_task_id: null,
        },
      ],
    },
    {
      rows: [
        {
          audit_id: 'AUD-1',
          action: 'diagnostic_task_recorded',
          task_id: 'TSK-1',
          summary: 'Recorded a diagnostic task. Hypotheses stay unconfirmed.',
        },
      ],
    },
  ]);
  const loaded = await createSqlProblemStore(reader, async () => {}).read('PRB-7');
  assert.deepEqual(loaded.tickets, ['SD-1', 'SD-2']);
  assert.equal(loaded.hypotheses[0].status, 'Under Investigation');
  assert.equal(loaded.tasks[0].dependsOnTaskId, null);
  assert.equal(loaded.evidence[0].sourceObjectId, 'SD-2');
});

test('solution criteria and evidence links are stored with the hypothesis', async () => {
  let state = openProblem(null, { problemId: 'PRB-7', summary: 'Timeouts' });
  state = recordEvidence(state, { evidenceType: 'pull_request', sourceObjectId: 'PR-9', summary: 'Config commit' });
  state = proposeHypothesis(state, {
    title: 'Pool exhaustion',
    supportingEvidenceIds: ['EV-0001'],
  });
  state = proposeSolution(state, {
    hypothesisId: 'HYP-0001',
    summary: 'Restore the limit',
    validationCriteria: 'Timeout rate stays under 1% for 30 minutes',
    risk: 'Raising the limit can increase latency',
    executor: 'engineering',
    rollback: 'Restore the previous limit',
  });
  state = recordValidation(state, { planId: 'PLN-0001', result: 'Passed', method: 'support_confirmation' });
  const sql = scriptedSql([]);
  await createSqlProblemStore(sql, async () => {}).save(state);

  const plan = sql.calls.find((call) => call.query.startsWith('INSERT INTO resolution_plans'));
  const link = sql.calls.find((call) => call.query.startsWith('INSERT INTO hypothesis_evidence'));
  const hypothesis = sql.calls.find((call) => call.query.startsWith('INSERT INTO hypotheses'));
  const provenance = sql.calls.find((call) => call.query.startsWith('INSERT INTO evidence_provenance'));
  const relationship = sql.calls.find((call) => call.query.startsWith('INSERT INTO problem_relationships'));
  const gap = sql.calls.find((call) => call.query.startsWith('INSERT INTO investigation_gaps'));
  assert.equal(plan.params[4], 'Timeout rate stays under 1% for 30 minutes');
  assert.equal(plan.params[5], 'Passed');
  assert.equal(plan.params[6], 'Raising the limit can increase latency');
  assert.equal(plan.params[7], 'engineering');
  assert.equal(plan.params[8], 'Restore the previous limit');
  assert.equal(plan.params[9], 'support_confirmation');
  assert.deepEqual(link.params.slice(1), ['HYP-0001', 'EV-0001', 'supporting']);
  assert.equal(hypothesis.params[3], 'Supported');
  assert.equal(state.status, 'AwaitingInformation');
  assert.equal(provenance, undefined);
  assert.equal(relationship.params[2], 'correlation');
  assert.equal(gap.params[1], 'GAP-link-ticket');
});

test('an agent run reloads from sql with its pending approval', async () => {
  const tables = { runs: [], steps: [], hits: [] };
  const sql = {
    prepare(query) {
      return {
        bindParams(...params) {
          return {
            execute: async () => {
              if (query.startsWith('INSERT INTO agent_runs')) {
                tables.runs.push({ run_id: params[1], status: params[2] });
              }
              if (query.startsWith('INSERT INTO agent_steps')) {
                tables.steps.push({
                  run_id: params[1],
                  step_id: params[2],
                  gap_id: params[3],
                  status: params[4],
                  hit_ids: params[5],
                });
              }
              if (query.startsWith('INSERT INTO gap_hits')) {
                tables.hits.push({
                  hit_id: params[1],
                  gap_id: params[2],
                  evidence_type: params[3],
                  source_object_id: params[4],
                  summary: params[5],
                  decision: params[6],
                });
              }
              if (query.includes('FROM problems WHERE')) {
                return { rows: [{ problem_id: 'PRB-7', summary: 'Timeouts', status: 'Investigation' }] };
              }
              if (query.includes('FROM agent_runs')) return { rows: tables.runs };
              if (query.includes('FROM agent_steps')) return { rows: tables.steps };
              if (query.includes('FROM gap_hits')) return { rows: tables.hits };
              return { rows: [] };
            },
          };
        },
      };
    },
  };
  const store = createSqlProblemStore(sql, async () => {});
  await store.save({
    id: 'PRB-7',
    summary: 'Timeouts',
    status: 'Investigation',
    tickets: [],
    steps: [],
    hypotheses: [],
    evidence: [],
    tasks: [],
    audit: [],
    gapHits: [
      {
        id: 'HIT-0001',
        gapId: 'GAP-check-bug',
        evidenceType: 'bug',
        sourceObjectId: 'BUG-9',
        summary: 'Pool',
        decision: 'pending',
      },
    ],
    agentRuns: [
      {
        id: 'RUN-0001',
        status: 'awaiting_approval',
        steps: [{ id: 'STP-0001', gapId: 'GAP-check-bug', status: 'awaiting_approval', hitIds: ['HIT-0001'] }],
      },
    ],
  });
  const loaded = await store.read('PRB-7');
  assert.equal(loaded.agentRuns[0].status, 'awaiting_approval');
  assert.deepEqual(loaded.agentRuns[0].steps[0].hitIds, ['HIT-0001']);
  assert.equal(loaded.gapHits[0].decision, 'pending');
});

test('observations and a confirmation draft reload from sql', async () => {
  const tables = { observations: [], knowledge: [] };
  const sql = {
    prepare(query) {
      return {
        bindParams(...params) {
          return {
            execute: async () => {
              if (query.startsWith('INSERT INTO problem_observations')) {
                tables.observations.push({
                  observation_id: params[1],
                  section: params[2],
                  label: params[3],
                  value: params[4],
                  basis: params[5],
                });
              }
              if (query.startsWith('INSERT INTO knowledge_records')) {
                tables.knowledge.push({
                  knowledge_id: params[1],
                  title: params[2],
                  status: params[3],
                  source_action_id: params[4],
                  source_hypothesis_id: params[5],
                  body: params[6],
                });
              }
              if (query.includes('FROM problems WHERE')) {
                return { rows: [{ problem_id: 'PRB-7', summary: 'API timeout', status: 'Investigation' }] };
              }
              if (query.includes('FROM problem_observations')) return { rows: tables.observations };
              if (query.includes('FROM knowledge_records')) return { rows: tables.knowledge };
              return { rows: [] };
            },
          };
        },
      };
    },
  };
  const store = createSqlProblemStore(sql, async () => {});
  let state = openProblem(null, {
    problemId: 'PRB-7',
    summary: 'API timeout',
    description: 'HTTP 504',
    context: [{ label: 'field.organization', value: 'Acme' }],
  });
  state = {
    ...state,
    knowledge: [
      {
        id: 'KNW-0001',
        title: 'Pool exhaustion',
        status: 'Pending compilation',
        sourceHypothesisId: 'HYP-0001',
        body: 'Confirmed by Ada. Basis: rate dropped. Evidence: EV-0001 BUG-1.',
      },
    ],
  };
  await store.save(state);
  const loaded = await store.read('PRB-7');
  assert.equal(loaded.understanding.find((item) => item.label === 'ticket.error').value, '504');
  assert.equal(loaded.context[0].value, 'Acme');
  assert.equal(loaded.knowledge[0].sourceHypothesisId, 'HYP-0001');
  assert.equal(loaded.knowledge[0].sourceActionId, undefined);
  assert.match(loaded.knowledge[0].body, /EV-0001 BUG-1/);
});

test('a missing problem reads as empty', async () => {
  const sql = scriptedSql([{ rows: [] }]);
  const loaded = await createSqlProblemStore(sql, async () => {}).read('PRB-missing');
  assert.equal(loaded, null);
});

test('deleting a problem removes its sql rows', async () => {
  const sql = scriptedSql([]);
  const store = createSqlProblemStore(sql, async () => {});
  const result = await store.delete('PRB-ITS-6267');
  assert.equal(result.deleted, true);
  assert.equal(sql.calls.some((call) => call.query === 'DELETE FROM problems WHERE problem_id = ?' && call.params[0] === 'PRB-ITS-6267'), true);
  assert.equal(sql.calls.some((call) => call.query === 'DELETE FROM problem_tickets WHERE problem_id = ?'), true);
});
