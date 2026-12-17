mod investigation;
mod snapshot;

use std::sync::Arc;

use axum::extract::{Extension, Path};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Serialize;

use investigation::{CommandResult, ReadResult};
pub use investigation::{CommandSuccess, Investigation, InvestigationStore, MemoryStore};
use snapshot::{Knowledge, knowledge};

#[derive(Serialize)]
struct Health {
    status: &'static str,
}

async fn health() -> Json<Health> {
    Json(Health { status: "ok" })
}

fn no_site(id_field: Option<(&str, String)>) -> serde_json::Value {
    let mut body = serde_json::json!({
        "found": false,
        "reason": "no_site_data",
        "source": { "kind": "unavailable", "reason": "no_site_data" }
    });
    if let Some((field, value)) = id_field {
        body[field] = serde_json::Value::String(value);
    }
    body
}

async fn workspace_route() -> Json<serde_json::Value> {
    Json(no_site(None))
}

async fn ticket_route(Path(key): Path<String>) -> Json<serde_json::Value> {
    Json(no_site(Some(("ticketKey", key))))
}

async fn problem_route(Path(id): Path<String>) -> Json<serde_json::Value> {
    Json(no_site(Some(("problemId", id))))
}

async fn customer_route(Path(id): Path<String>) -> Json<serde_json::Value> {
    Json(no_site(Some(("customerId", id))))
}

async fn knowledge_route() -> Json<Knowledge> {
    Json(knowledge())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InvestigationBody {
    found: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    investigation: Option<Investigation>,
    #[serde(skip_serializing_if = "Option::is_none")]
    problem_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    reason: Option<&'static str>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CommandBody {
    accepted: bool,
    problem_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    reason: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    investigation: Option<Investigation>,
}

async fn investigation_route(
    Extension(store): Extension<Arc<dyn InvestigationStore>>,
    Path(id): Path<String>,
) -> Json<InvestigationBody> {
    Json(match investigation::read(store.as_ref(), &id) {
        ReadResult::Found(investigation) => InvestigationBody {
            found: true,
            investigation: Some(investigation),
            problem_id: None,
            reason: None,
        },
        ReadResult::Unknown => InvestigationBody {
            found: false,
            investigation: None,
            problem_id: Some(id),
            reason: Some("unknown_problem"),
        },
    })
}

async fn diagnostic_route(
    Extension(store): Extension<Arc<dyn InvestigationStore>>,
    Path(id): Path<String>,
) -> Json<CommandBody> {
    Json(command_body(
        investigation::record_diagnostic(store.as_ref(), &id),
        id,
    ))
}

async fn review_route(
    Extension(store): Extension<Arc<dyn InvestigationStore>>,
    Path(id): Path<String>,
) -> Json<CommandBody> {
    Json(command_body(
        investigation::submit_review(store.as_ref(), &id),
        id,
    ))
}

fn command_body(result: CommandResult, problem_id: String) -> CommandBody {
    match result {
        CommandResult::Accepted(success) => CommandBody {
            accepted: true,
            problem_id,
            reason: None,
            investigation: Some(success.investigation),
        },
        CommandResult::Unknown => CommandBody {
            accepted: false,
            problem_id,
            reason: Some("unknown_problem"),
            investigation: None,
        },
    }
}

pub fn app() -> Router {
    app_with(Arc::new(MemoryStore::empty()))
}

pub fn app_with(store: Arc<dyn InvestigationStore>) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/v1/workspace", get(workspace_route))
        .route("/v1/tickets/{key}", get(ticket_route))
        .route("/v1/problems/{id}", get(problem_route))
        .route("/v1/problems/{id}/investigation", get(investigation_route))
        .route("/v1/problems/{id}/diagnostics", post(diagnostic_route))
        .route("/v1/problems/{id}/reviews", post(review_route))
        .route("/v1/customers/{id}", get(customer_route))
        .route("/v1/knowledge", get(knowledge_route))
        .layer(Extension(store))
}
