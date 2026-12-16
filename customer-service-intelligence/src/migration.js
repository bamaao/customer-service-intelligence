import { migrationRunner } from '@forge/sql';

export const CREATE_PROBLEMS = `CREATE TABLE IF NOT EXISTS problems (
  problem_id VARCHAR(64) PRIMARY KEY,
  summary VARCHAR(500) NOT NULL,
  status VARCHAR(64) NOT NULL
)`;

export const CREATE_PROBLEM_TICKETS = `CREATE TABLE IF NOT EXISTS problem_tickets (
  problem_id VARCHAR(64) NOT NULL,
  ticket_key VARCHAR(64) NOT NULL,
  PRIMARY KEY (problem_id, ticket_key)
)`;

export const CREATE_STEPS = `CREATE TABLE IF NOT EXISTS investigation_steps (
  problem_id VARCHAR(64) NOT NULL,
  position INT NOT NULL,
  name VARCHAR(200) NOT NULL,
  status VARCHAR(64) NOT NULL,
  detail VARCHAR(1000) NULL,
  PRIMARY KEY (problem_id, position)
)`;

export const CREATE_EVIDENCE = `CREATE TABLE IF NOT EXISTS evidence (
  problem_id VARCHAR(64) NOT NULL,
  evidence_id VARCHAR(64) NOT NULL,
  evidence_type VARCHAR(64) NOT NULL,
  source_system VARCHAR(64) NOT NULL,
  source_object_id VARCHAR(200) NOT NULL,
  summary VARCHAR(2000) NOT NULL,
  validation_status VARCHAR(64) NOT NULL,
  PRIMARY KEY (problem_id, evidence_id)
)`;

export const CREATE_HYPOTHESES = `CREATE TABLE IF NOT EXISTS hypotheses (
  problem_id VARCHAR(64) NOT NULL,
  hypothesis_id VARCHAR(64) NOT NULL,
  title VARCHAR(500) NOT NULL,
  status VARCHAR(64) NOT NULL,
  likelihood VARCHAR(64) NULL,
  supporting VARCHAR(2000) NOT NULL,
  contradicting VARCHAR(2000) NULL,
  PRIMARY KEY (problem_id, hypothesis_id)
)`;

export const CREATE_TASKS = `CREATE TABLE IF NOT EXISTS tasks (
  problem_id VARCHAR(64) NOT NULL,
  task_id VARCHAR(64) NOT NULL,
  task_type VARCHAR(64) NOT NULL,
  title VARCHAR(500) NOT NULL,
  status VARCHAR(64) NOT NULL,
  idempotency_key VARCHAR(200) NOT NULL,
  depends_on_task_id VARCHAR(64) NULL,
  PRIMARY KEY (problem_id, task_id)
)`;

export const CREATE_AUDITS = `CREATE TABLE IF NOT EXISTS investigation_audits (
  problem_id VARCHAR(64) NOT NULL,
  audit_id VARCHAR(64) NOT NULL,
  action VARCHAR(64) NOT NULL,
  task_id VARCHAR(64) NOT NULL,
  summary VARCHAR(2000) NOT NULL,
  PRIMARY KEY (problem_id, audit_id)
)`;

export const CREATE_HYPOTHESIS_EVIDENCE = `CREATE TABLE IF NOT EXISTS hypothesis_evidence (
  problem_id VARCHAR(64) NOT NULL,
  hypothesis_id VARCHAR(64) NOT NULL,
  evidence_id VARCHAR(64) NOT NULL,
  role VARCHAR(32) NOT NULL,
  PRIMARY KEY (problem_id, hypothesis_id, evidence_id, role)
)`;

export const CREATE_ACTIONS = `CREATE TABLE IF NOT EXISTS problem_actions (
  problem_id VARCHAR(64) NOT NULL,
  action_id VARCHAR(64) NOT NULL,
  action_type VARCHAR(64) NOT NULL,
  risk_level VARCHAR(8) NOT NULL,
  target VARCHAR(200) NOT NULL,
  summary VARCHAR(2000) NOT NULL,
  status VARCHAR(64) NOT NULL,
  idempotency_key VARCHAR(220) NOT NULL,
  result_ref VARCHAR(200) NULL,
  PRIMARY KEY (problem_id, action_id)
)`;

export const CREATE_KNOWLEDGE = `CREATE TABLE IF NOT EXISTS knowledge_records (
  problem_id VARCHAR(64) NOT NULL,
  knowledge_id VARCHAR(64) NOT NULL,
  title VARCHAR(500) NOT NULL,
  status VARCHAR(64) NOT NULL,
  source_action_id VARCHAR(64) NOT NULL,
  PRIMARY KEY (problem_id, knowledge_id)
)`;

export const CREATE_RESOLUTION_PLANS = `CREATE TABLE IF NOT EXISTS resolution_plans (
  problem_id VARCHAR(64) NOT NULL,
  plan_id VARCHAR(64) NOT NULL,
  hypothesis_id VARCHAR(64) NOT NULL,
  summary VARCHAR(2000) NOT NULL,
  validation_criteria VARCHAR(2000) NOT NULL,
  validation_status VARCHAR(64) NOT NULL,
  PRIMARY KEY (problem_id, plan_id)
)`;

export const CREATE_PROVENANCE = `CREATE TABLE IF NOT EXISTS evidence_provenance (
  problem_id VARCHAR(64) NOT NULL,
  evidence_id VARCHAR(64) NOT NULL,
  collected_at VARCHAR(64) NULL,
  source_locator VARCHAR(500) NULL,
  permission_basis VARCHAR(64) NULL,
  PRIMARY KEY (problem_id, evidence_id)
)`;

export const CREATE_RELATIONSHIPS = `CREATE TABLE IF NOT EXISTS problem_relationships (
  problem_id VARCHAR(64) NOT NULL,
  relationship_id VARCHAR(64) NOT NULL,
  relation VARCHAR(64) NOT NULL,
  from_id VARCHAR(64) NOT NULL,
  to_id VARCHAR(200) NOT NULL,
  PRIMARY KEY (problem_id, relationship_id)
)`;

export const CREATE_GAPS = `CREATE TABLE IF NOT EXISTS investigation_gaps (
  problem_id VARCHAR(64) NOT NULL,
  gap_id VARCHAR(64) NOT NULL,
  kind VARCHAR(64) NOT NULL,
  status VARCHAR(64) NOT NULL,
  detail VARCHAR(500) NOT NULL,
  hypothesis_id VARCHAR(64) NULL,
  PRIMARY KEY (problem_id, gap_id)
)`;

export const CREATE_CONFIRMATIONS = `CREATE TABLE IF NOT EXISTS hypothesis_confirmations (
  problem_id VARCHAR(64) NOT NULL,
  hypothesis_id VARCHAR(64) NOT NULL,
  confirmer VARCHAR(200) NOT NULL,
  basis VARCHAR(2000) NOT NULL,
  PRIMARY KEY (problem_id, hypothesis_id)
)`;

const runner = migrationRunner
  .enqueue('v001_create_problems', CREATE_PROBLEMS)
  .enqueue('v002_create_problem_tickets', CREATE_PROBLEM_TICKETS)
  .enqueue('v003_create_investigation_steps', CREATE_STEPS)
  .enqueue('v004_create_evidence', CREATE_EVIDENCE)
  .enqueue('v005_create_hypotheses', CREATE_HYPOTHESES)
  .enqueue('v006_create_tasks', CREATE_TASKS)
  .enqueue('v007_create_investigation_audits', CREATE_AUDITS)
  .enqueue('v008_create_hypothesis_evidence', CREATE_HYPOTHESIS_EVIDENCE)
  .enqueue('v009_create_resolution_plans', CREATE_RESOLUTION_PLANS)
  .enqueue('v010_create_problem_actions', CREATE_ACTIONS)
  .enqueue('v011_create_knowledge_records', CREATE_KNOWLEDGE)
  .enqueue('v012_create_evidence_provenance', CREATE_PROVENANCE)
  .enqueue('v013_create_problem_relationships', CREATE_RELATIONSHIPS)
  .enqueue('v014_create_investigation_gaps', CREATE_GAPS)
  .enqueue('v015_create_hypothesis_confirmations', CREATE_CONFIRMATIONS);

export const applyMigrations = () => runner.run();

export const runMigration = async () => {
  await applyMigrations();
};
