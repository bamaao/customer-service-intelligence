use std::collections::HashMap;
use std::sync::Mutex;

use serde::Serialize;

use crate::snapshot;

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Investigation {
    problem_id: String,
    status: String,
    steps: Vec<Step>,
    evidence: Vec<Evidence>,
    hypotheses: Vec<Hypothesis>,
    tasks: Vec<Task>,
    audit: Vec<AuditRecord>,
    recommended_actions: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Step {
    name: String,
    status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    detail: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Evidence {
    id: String,
    evidence_type: String,
    source_system: String,
    source_object_id: String,
    summary: String,
    validation_status: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Hypothesis {
    id: String,
    title: String,
    status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    likelihood: Option<String>,
    supporting: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    contradicting: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    confirmed_by: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    confirmed_at: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Task {
    id: String,
    task_type: String,
    title: String,
    status: String,
    idempotency_key: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct AuditRecord {
    id: String,
    action: String,
    actor: String,
    tenant_id: String,
    problem_id: String,
    task_id: String,
    evidence_ids: Vec<String>,
    summary: String,
}

pub struct CommandSuccess {
    pub investigation: Investigation,
}

pub enum ReadResult {
    Found(Investigation),
    NoInvestigation,
    Unknown,
}

pub enum CommandResult {
    Accepted(CommandSuccess),
    NoInvestigation,
    Unknown,
}

pub trait InvestigationStore: Send + Sync {
    fn load(&self, problem_id: &str) -> Option<Investigation>;

    fn with_investigation(
        &self,
        problem_id: &str,
        update: &mut dyn FnMut(&mut Investigation) -> CommandSuccess,
    ) -> Option<CommandSuccess>;
}

pub struct MemoryStore {
    inner: Mutex<HashMap<String, Investigation>>,
}

impl MemoryStore {
    pub fn seeded() -> Self {
        let investigation = sample_investigation();
        let mut records = HashMap::new();
        records.insert(investigation.problem_id.clone(), investigation);
        Self {
            inner: Mutex::new(records),
        }
    }
}

impl InvestigationStore for MemoryStore {
    fn load(&self, problem_id: &str) -> Option<Investigation> {
        self.inner
            .lock()
            .expect("investigation store")
            .get(problem_id)
            .cloned()
    }

    fn with_investigation(
        &self,
        problem_id: &str,
        update: &mut dyn FnMut(&mut Investigation) -> CommandSuccess,
    ) -> Option<CommandSuccess> {
        let mut records = self.inner.lock().expect("investigation store");
        let investigation = records.get_mut(problem_id)?;
        Some(update(investigation))
    }
}

pub fn read(store: &dyn InvestigationStore, problem_id: &str) -> ReadResult {
    if !snapshot::problem(problem_id).found {
        return ReadResult::Unknown;
    }
    match store.load(problem_id) {
        Some(investigation) => ReadResult::Found(investigation),
        None => ReadResult::NoInvestigation,
    }
}

pub fn record_diagnostic(store: &dyn InvestigationStore, problem_id: &str) -> CommandResult {
    dispatch(store, problem_id, &mut |investigation| {
        let title = investigation
            .recommended_actions
            .first()
            .cloned()
            .unwrap_or_else(|| "Run diagnostic task".to_string());
        append_task(
            investigation,
            "diagnostic",
            title.clone(),
            "diagnostic_task_recorded",
            format!(
                "Recorded diagnostic task \"{title}\". Hypotheses remain unverified and were not written as a confirmed root cause."
            ),
        )
    })
}

pub fn submit_review(store: &dyn InvestigationStore, problem_id: &str) -> CommandResult {
    dispatch(store, problem_id, &mut |investigation| {
        append_task(
            investigation,
            "human_review",
            "Submit for human review".to_string(),
            "human_review_submitted",
            "Submitted for human review. The problem stays in Investigation. Hypotheses will not be written as a confirmed root cause until review is complete."
                .to_string(),
        )
    })
}

fn dispatch(
    store: &dyn InvestigationStore,
    problem_id: &str,
    update: &mut dyn FnMut(&mut Investigation) -> CommandSuccess,
) -> CommandResult {
    if !snapshot::problem(problem_id).found {
        return CommandResult::Unknown;
    }
    match store.with_investigation(problem_id, update) {
        Some(success) => CommandResult::Accepted(success),
        None => CommandResult::NoInvestigation,
    }
}

fn append_task(
    investigation: &mut Investigation,
    task_type: &str,
    title: String,
    action: &str,
    summary: String,
) -> CommandSuccess {
    let findings = Findings::capture(investigation);
    let sequence = investigation.tasks.len() + 1;
    let task = Task {
        id: format!("TSK-{sequence}"),
        task_type: task_type.to_string(),
        title,
        status: "Recorded".to_string(),
        idempotency_key: format!("{}:{task_type}:{sequence}", investigation.problem_id),
    };
    let audit = AuditRecord {
        id: format!("AUD-{}", investigation.audit.len() + 1),
        action: action.to_string(),
        actor: "unattributed".to_string(),
        tenant_id: "sample".to_string(),
        problem_id: investigation.problem_id.clone(),
        task_id: task.id.clone(),
        evidence_ids: investigation
            .evidence
            .iter()
            .map(|item| item.source_object_id.clone())
            .collect(),
        summary,
    };
    investigation.tasks.push(task);
    investigation.audit.push(audit);
    findings.unchanged(investigation);
    CommandSuccess {
        investigation: investigation.clone(),
    }
}

struct Findings {
    status: String,
    steps: Vec<Step>,
    evidence: Vec<Evidence>,
    hypotheses: Vec<Hypothesis>,
}

impl Findings {
    fn capture(investigation: &Investigation) -> Self {
        Self {
            status: investigation.status.clone(),
            steps: investigation.steps.clone(),
            evidence: investigation.evidence.clone(),
            hypotheses: investigation.hypotheses.clone(),
        }
    }

    fn unchanged(&self, investigation: &Investigation) {
        assert_eq!(self.status, investigation.status);
        assert_eq!(self.steps, investigation.steps);
        assert_eq!(self.evidence, investigation.evidence);
        assert_eq!(self.hypotheses, investigation.hypotheses);
    }
}

fn sample_investigation() -> Investigation {
    let problem = snapshot::problem("PRB-00128")
        .problem
        .expect("sample problem");
    let ticket = snapshot::ticket("JSM-1024").ticket.expect("sample ticket");
    Investigation {
        problem_id: problem.id,
        status: problem
            .status
            .unwrap_or_else(|| "Investigation".to_string()),
        steps: problem
            .steps
            .unwrap_or_default()
            .into_iter()
            .map(into_step)
            .collect(),
        evidence: ticket
            .evidence
            .unwrap_or_default()
            .into_iter()
            .enumerate()
            .map(|(index, item)| into_evidence(index, item))
            .collect(),
        hypotheses: problem
            .hypotheses
            .unwrap_or_default()
            .into_iter()
            .map(into_hypothesis)
            .collect(),
        tasks: Vec::new(),
        audit: Vec::new(),
        recommended_actions: problem.recommended_actions.unwrap_or_default(),
    }
}

fn into_step(step: snapshot::Step) -> Step {
    Step {
        name: step.name,
        status: step.status,
        detail: step.detail,
    }
}

fn into_evidence(index: usize, item: snapshot::EvidenceItem) -> Evidence {
    let (evidence_type, source_object_id) = match item.title.as_str() {
        "Similar past tickets" => ("similar_tickets", "JSM-982".to_string()),
        "Linked Jira bug" => ("linked_bug", "BUG-321".to_string()),
        "Code change" => ("code_change", "PR-188".to_string()),
        _ => ("knowledge_article", format!("sample-{}", index + 1)),
    };
    Evidence {
        id: format!("EV-{}", index + 1),
        evidence_type: evidence_type.to_string(),
        source_system: "sample".to_string(),
        source_object_id,
        summary: item.detail,
        validation_status: "observed".to_string(),
    }
}

fn into_hypothesis(item: snapshot::Hypothesis) -> Hypothesis {
    let status = if item.contradicting.is_some() {
        "Under Investigation"
    } else {
        "Proposed"
    };
    Hypothesis {
        id: item.id,
        title: item.title,
        status: status.to_string(),
        likelihood: item.likelihood,
        supporting: item.supporting,
        contradicting: item.contradicting,
        confirmed_by: None,
        confirmed_at: None,
    }
}
