use serde::Serialize;

fn text(value: &str) -> String {
    value.to_string()
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Metric {
    pub key: String,
    pub label: String,
    pub value: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tone: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LabeledValue {
    pub label: String,
    pub value: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EvidenceItem {
    pub title: String,
    pub detail: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Conclusion {
    pub status: String,
    pub text: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ticket {
    pub key: String,
    pub summary: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub priority: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context: Option<Vec<LabeledValue>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub understanding: Option<Vec<LabeledValue>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub evidence: Option<Vec<EvidenceItem>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub conclusion: Option<Conclusion>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem_id: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TicketResponse {
    pub found: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ticket: Option<Ticket>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ticket_key: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    pub name: String,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hypothesis {
    pub id: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub likelihood: Option<String>,
    pub supporting: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub contradicting: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Problem {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub customer_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tickets: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub steps: Option<Vec<Step>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hypotheses: Option<Vec<Hypothesis>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recommended_actions: Option<Vec<String>>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProblemResponse {
    pub found: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<Problem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem_id: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineStep {
    pub name: String,
    pub detail: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KnowledgeUpdate {
    pub title: String,
    pub source: String,
    pub source_kind: String,
    pub status: String,
    pub tone: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Knowledge {
    pub metrics: Vec<Metric>,
    pub pipeline: Vec<PipelineStep>,
    pub updates: Vec<KnowledgeUpdate>,
}

pub fn ticket(ticket_key: &str) -> TicketResponse {
    if ticket_key == "JSM-1024" {
        return TicketResponse {
            found: true,
            ticket_key: None,
            ticket: Some(Ticket {
                key: text("JSM-1024"),
                summary: text("API requests keep timing out"),
                priority: Some(text("Critical")),
                context: Some(vec![
                    LabeledValue {
                        label: text("Customer"),
                        value: text("Acme Corp"),
                    },
                    LabeledValue {
                        label: text("Product"),
                        value: text("Payment API"),
                    },
                    LabeledValue {
                        label: text("Version"),
                        value: text("3.2.1"),
                    },
                ]),
                description: Some(text(
                    "The customer reports much slower API responses. Some requests time out and payment traffic is affected.",
                )),
                understanding: Some(vec![
                    LabeledValue {
                        label: text("Issue type"),
                        value: text("API Performance"),
                    },
                    LabeledValue {
                        label: text("Component"),
                        value: text("Payment Gateway"),
                    },
                    LabeledValue {
                        label: text("Impact"),
                        value: text("Payment requests"),
                    },
                    LabeledValue {
                        label: text("Primary symptom"),
                        value: text("Latency Increase / Timeout"),
                    },
                    LabeledValue {
                        label: text("Possible link"),
                        value: text("Recent release"),
                    },
                ]),
                evidence: Some(vec![
                    EvidenceItem {
                        title: text("Similar past tickets"),
                        detail: text("JSM-982, JSM-991, JSM-1002 · similar symptoms"),
                    },
                    EvidenceItem {
                        title: text("Linked Jira bug"),
                        detail: text("BUG-321 · Payment Gateway connection pool"),
                    },
                    EvidenceItem {
                        title: text("Code change"),
                        detail: text("PR-188 · Connection Pool Configuration"),
                    },
                    EvidenceItem {
                        title: text("Knowledge article"),
                        detail: text("Payment API Timeout Troubleshooting"),
                    },
                ]),
                conclusion: Some(Conclusion {
                    status: text("Hypothesis under review"),
                    text: text(
                        "A recent connection pool configuration change may have exhausted connections and caused API timeouts.",
                    ),
                }),
                problem_id: Some(text("PRB-00128")),
            }),
        };
    }

    let known = match ticket_key {
        "JSM-1025" => Some(("Login authentication failed", Some("High"))),
        "JSM-1026" => Some(("Data sync failed", Some("Medium"))),
        "JSM-1030" => Some(("Linked to PRB-00128", None)),
        _ => None,
    };

    match known {
        Some((summary, priority)) => TicketResponse {
            found: true,
            ticket_key: None,
            ticket: Some(Ticket {
                key: text(ticket_key),
                summary: text(summary),
                priority: priority.map(text),
                context: None,
                description: None,
                understanding: None,
                evidence: None,
                conclusion: None,
                problem_id: None,
            }),
        },
        None => TicketResponse {
            found: false,
            ticket: None,
            ticket_key: Some(text(ticket_key)),
        },
    }
}

pub fn problem(problem_id: &str) -> ProblemResponse {
    if problem_id == "PRB-00128" {
        return ProblemResponse {
            found: true,
            problem_id: None,
            problem: Some(Problem {
                id: text("PRB-00128"),
                summary: None,
                status: Some(text("Investigation")),
                customer_id: Some(text("acme")),
                tickets: Some(vec![text("JSM-1024"), text("JSM-1025"), text("JSM-1030")]),
                steps: Some(vec![
                    Step {
                        name: text("Problem Understanding"),
                        status: text("Completed"),
                        detail: Some(text("Symptoms, customer, product, and version identified")),
                    },
                    Step {
                        name: text("Evidence Collection"),
                        status: text("Completed"),
                        detail: Some(text(
                            "Past tickets, Jira bugs, pull requests, and Confluence pages retrieved",
                        )),
                    },
                    Step {
                        name: text("Problem Correlation"),
                        status: text("Completed"),
                        detail: Some(text(
                            "3 related tickets and 1 possible shared problem found",
                        )),
                    },
                    Step {
                        name: text("Root Cause Analysis"),
                        status: text("In Progress"),
                        detail: Some(text("Evaluating root-cause hypotheses and their evidence")),
                    },
                    Step {
                        name: text("Solution Planning"),
                        status: text("Pending"),
                        detail: None,
                    },
                    Step {
                        name: text("Resolution Validation"),
                        status: text("Pending"),
                        detail: None,
                    },
                ]),
                hypotheses: Some(vec![
                    Hypothesis {
                        id: text("A"),
                        title: text("Hypothesis A: connection pool exhaustion"),
                        likelihood: Some(text("More likely")),
                        supporting: text(
                            "PR-188 configuration change, historical BUG-321, and connection pool alerts.",
                        ),
                        contradicting: Some(text(
                            "Production connection pool exhaustion metrics are not available yet.",
                        )),
                    },
                    Hypothesis {
                        id: text("B"),
                        title: text("Hypothesis B: database latency"),
                        likelihood: None,
                        supporting: text("Some requests show longer database query times."),
                        contradicting: None,
                    },
                ]),
                recommended_actions: Some(vec![
                    text("Check production connection pool metrics"),
                    text("Compare configuration before and after the change"),
                    text("Check for a duplicate Jira bug"),
                ]),
            }),
        };
    }

    let shell = match problem_id {
        "PRB-00112" => Some("Login authentication failed"),
        "PRB-00105" => Some("Data sync delay"),
        _ => None,
    };

    match shell {
        Some(summary) => ProblemResponse {
            found: true,
            problem_id: None,
            problem: Some(Problem {
                id: text(problem_id),
                summary: Some(text(summary)),
                status: None,
                customer_id: None,
                tickets: None,
                steps: None,
                hypotheses: None,
                recommended_actions: None,
            }),
        },
        None => ProblemResponse {
            found: false,
            problem: None,
            problem_id: Some(text(problem_id)),
        },
    }
}

pub fn knowledge() -> Knowledge {
    Knowledge {
        metrics: vec![
            Metric {
                key: text("raw"),
                label: text("Raw documents"),
                value: 0,
                tone: None,
            },
            Metric {
                key: text("pages"),
                label: text("Wiki pages"),
                value: 0,
                tone: None,
            },
            Metric {
                key: text("links"),
                label: text("Links"),
                value: 0,
                tone: None,
            },
        ],
        pipeline: vec![
            PipelineStep {
                name: text("Raw documents"),
                detail: text("not compiled"),
            },
            PipelineStep {
                name: text("Wiki pages"),
                detail: text("not compiled"),
            },
            PipelineStep {
                name: text("Links"),
                detail: text("not compiled"),
            },
            PipelineStep {
                name: text("Hybrid index"),
                detail: text("BM25, TF-IDF, and link graph are not built in this container"),
            },
        ],
        updates: vec![],
    }
}
