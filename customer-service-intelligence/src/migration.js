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

export const CREATE_AGENT_RUNS = `CREATE TABLE IF NOT EXISTS agent_runs (
  problem_id VARCHAR(64) NOT NULL,
  run_id VARCHAR(64) NOT NULL,
  status VARCHAR(64) NOT NULL,
  PRIMARY KEY (problem_id, run_id)
)`;

export const CREATE_AGENT_STEPS = `CREATE TABLE IF NOT EXISTS agent_steps (
  problem_id VARCHAR(64) NOT NULL,
  run_id VARCHAR(64) NOT NULL,
  step_id VARCHAR(64) NOT NULL,
  gap_id VARCHAR(64) NOT NULL,
  status VARCHAR(64) NOT NULL,
  hit_ids VARCHAR(2000) NOT NULL,
  PRIMARY KEY (problem_id, step_id)
)`;

export const CREATE_GAP_HITS = `CREATE TABLE IF NOT EXISTS gap_hits (
  problem_id VARCHAR(64) NOT NULL,
  hit_id VARCHAR(64) NOT NULL,
  gap_id VARCHAR(64) NOT NULL,
  evidence_type VARCHAR(64) NOT NULL,
  source_object_id VARCHAR(200) NOT NULL,
  summary VARCHAR(2000) NOT NULL,
  decision VARCHAR(32) NOT NULL,
  PRIMARY KEY (problem_id, hit_id)
)`;

export const CREATE_OBSERVATIONS = `CREATE TABLE IF NOT EXISTS problem_observations (
  problem_id VARCHAR(64) NOT NULL,
  observation_id VARCHAR(64) NOT NULL,
  section VARCHAR(32) NOT NULL,
  label VARCHAR(64) NOT NULL,
  value VARCHAR(2000) NOT NULL,
  basis VARCHAR(64) NOT NULL,
  PRIMARY KEY (problem_id, observation_id)
)`;

export const ADD_KNOWLEDGE_HYPOTHESIS = `ALTER TABLE knowledge_records ADD COLUMN source_hypothesis_id VARCHAR(64) NULL`;

export const ADD_KNOWLEDGE_BODY = `ALTER TABLE knowledge_records ADD COLUMN body VARCHAR(4000) NULL`;

export const ADD_PLAN_RISK = `ALTER TABLE resolution_plans ADD COLUMN risk VARCHAR(2000) NULL`;

export const ADD_PLAN_EXECUTOR = `ALTER TABLE resolution_plans ADD COLUMN executor VARCHAR(200) NULL`;

export const ADD_PLAN_ROLLBACK = `ALTER TABLE resolution_plans ADD COLUMN rollback_plan VARCHAR(2000) NULL`;

export const ADD_PLAN_METHOD = `ALTER TABLE resolution_plans ADD COLUMN validation_method VARCHAR(64) NULL`;

export const ADD_PLAN_EXTRA = `ALTER TABLE resolution_plans ADD COLUMN plan_extra VARCHAR(4000) NULL`;

export const ADD_PROBLEM_INVESTIGATION = `ALTER TABLE problems ADD COLUMN investigation_status VARCHAR(64) NULL`;

export const ADD_PROBLEM_DEPTH = `ALTER TABLE problems ADD COLUMN investigation_depth INT NULL`;

export const ADD_HYPOTHESIS_IMPACT = `ALTER TABLE hypotheses ADD COLUMN impact_scope VARCHAR(500) NULL`;

export const ADD_HYPOTHESIS_CONFIDENCE = `ALTER TABLE hypotheses ADD COLUMN confidence VARCHAR(32) NULL`;

export const ADD_HYPOTHESIS_BASIS = `ALTER TABLE hypotheses ADD COLUMN confidence_basis VARCHAR(2000) NULL`;

export const ADD_HYPOTHESIS_CONFIRMED_AT = `ALTER TABLE hypotheses ADD COLUMN confirmed_at VARCHAR(64) NULL`;

export const ADD_PROVENANCE_OBSERVED = `ALTER TABLE evidence_provenance ADD COLUMN observed_at VARCHAR(64) NULL`;

export const ADD_RELATIONSHIP_STATUS = `ALTER TABLE problem_relationships ADD COLUMN relation_status VARCHAR(32) NULL`;

export const ADD_RELATIONSHIP_EVIDENCE = `ALTER TABLE problem_relationships ADD COLUMN evidence_id VARCHAR(64) NULL`;

export const ADD_RELATIONSHIP_CONFIRMER = `ALTER TABLE problem_relationships ADD COLUMN confirmer VARCHAR(200) NULL`;

export const ADD_RELATIONSHIP_BASIS = `ALTER TABLE problem_relationships ADD COLUMN basis VARCHAR(2000) NULL`;

export const ADD_PROBLEM_HOLD = `ALTER TABLE problems ADD COLUMN investigation_hold VARCHAR(32) NULL`;

export const ADD_PROBLEM_TRACE = `ALTER TABLE problems ADD COLUMN investigation_trace VARCHAR(64) NULL`;

export const ADD_PROBLEM_SEARCHES = `ALTER TABLE problems ADD COLUMN investigation_searches INT NULL`;

export const CREATE_PLAN_TASKS = `CREATE TABLE IF NOT EXISTS plan_tasks (
  problem_id VARCHAR(64) NOT NULL,
  task_id VARCHAR(64) NOT NULL,
  task_type VARCHAR(64) NOT NULL,
  gap_id VARCHAR(64) NOT NULL,
  gap_kind VARCHAR(64) NOT NULL,
  status VARCHAR(64) NOT NULL,
  dependency_ids VARCHAR(500) NOT NULL,
  retry_count INT NOT NULL,
  max_retries INT NOT NULL,
  priority INT NOT NULL,
  assigned_capability VARCHAR(64) NOT NULL,
  lease_until VARCHAR(64) NULL,
  result_summary VARCHAR(500) NULL,
  PRIMARY KEY (problem_id, task_id)
)`;

export const CREATE_CONFIRMATIONS = `CREATE TABLE IF NOT EXISTS hypothesis_confirmations (
  problem_id VARCHAR(64) NOT NULL,
  hypothesis_id VARCHAR(64) NOT NULL,
  confirmer VARCHAR(200) NOT NULL,
  basis VARCHAR(2000) NOT NULL,
  PRIMARY KEY (problem_id, hypothesis_id)
)`;

export const CREATE_WIKI_DOCUMENTS = `CREATE TABLE IF NOT EXISTS wiki_documents (
  page_id VARCHAR(191) PRIMARY KEY,
  title VARCHAR(500) NOT NULL,
  summary VARCHAR(240) NOT NULL,
  source_refs VARCHAR(2000) NOT NULL,
  status VARCHAR(64) NOT NULL,
  token_count INT NOT NULL,
  tags VARCHAR(500) NOT NULL
)`;

export const CREATE_WIKI_POSTINGS = `CREATE TABLE IF NOT EXISTS wiki_postings (
  term VARCHAR(64) NOT NULL,
  page_id VARCHAR(191) NOT NULL,
  tf INT NOT NULL,
  PRIMARY KEY (term, page_id)
)`;

export const CREATE_WIKI_LINKS = `CREATE TABLE IF NOT EXISTS wiki_links (
  source_id VARCHAR(191) NOT NULL,
  target_id VARCHAR(191) NOT NULL,
  context_snippet VARCHAR(300) NOT NULL,
  PRIMARY KEY (source_id, target_id),
  KEY wiki_links_target (target_id)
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
  .enqueue('v015_create_hypothesis_confirmations', CREATE_CONFIRMATIONS)
  .enqueue('v016_create_gap_hits', CREATE_GAP_HITS)
  .enqueue('v017_create_agent_runs', CREATE_AGENT_RUNS)
  .enqueue('v018_create_agent_steps', CREATE_AGENT_STEPS)
  .enqueue('v019_create_problem_observations', CREATE_OBSERVATIONS)
  .enqueue('v020_add_knowledge_hypothesis', ADD_KNOWLEDGE_HYPOTHESIS)
  .enqueue('v021_add_knowledge_body', ADD_KNOWLEDGE_BODY)
  .enqueue('v022_create_wiki_documents', CREATE_WIKI_DOCUMENTS)
  .enqueue('v023_create_wiki_postings', CREATE_WIKI_POSTINGS)
  .enqueue('v024_create_wiki_links', CREATE_WIKI_LINKS)
  .enqueue('v025_add_plan_risk', ADD_PLAN_RISK)
  .enqueue('v026_add_plan_executor', ADD_PLAN_EXECUTOR)
  .enqueue('v027_add_plan_rollback', ADD_PLAN_ROLLBACK)
  .enqueue('v028_add_plan_method', ADD_PLAN_METHOD)
  .enqueue('v029_add_plan_extra', ADD_PLAN_EXTRA)
  .enqueue('v030_add_problem_investigation', ADD_PROBLEM_INVESTIGATION)
  .enqueue('v031_add_problem_depth', ADD_PROBLEM_DEPTH)
  .enqueue('v032_add_hypothesis_impact', ADD_HYPOTHESIS_IMPACT)
  .enqueue('v033_add_hypothesis_confidence', ADD_HYPOTHESIS_CONFIDENCE)
  .enqueue('v034_add_hypothesis_basis', ADD_HYPOTHESIS_BASIS)
  .enqueue('v035_add_hypothesis_confirmed_at', ADD_HYPOTHESIS_CONFIRMED_AT)
  .enqueue('v036_add_provenance_observed', ADD_PROVENANCE_OBSERVED)
  .enqueue('v037_add_relationship_status', ADD_RELATIONSHIP_STATUS)
  .enqueue('v038_add_relationship_evidence', ADD_RELATIONSHIP_EVIDENCE)
  .enqueue('v039_add_relationship_confirmer', ADD_RELATIONSHIP_CONFIRMER)
  .enqueue('v040_add_relationship_basis', ADD_RELATIONSHIP_BASIS)
  .enqueue('v041_create_plan_tasks', CREATE_PLAN_TASKS)
  .enqueue('v042_add_problem_hold', ADD_PROBLEM_HOLD)
  .enqueue('v043_add_problem_trace', ADD_PROBLEM_TRACE)
  .enqueue('v044_add_problem_searches', ADD_PROBLEM_SEARCHES);

export const applyMigrations = () => runner.run();

export const runMigration = async () => {
  await applyMigrations();
};
