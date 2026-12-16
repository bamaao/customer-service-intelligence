mod investigation;
mod snapshot;

use std::sync::Arc;

use axum::extract::{Extension, Path};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Serialize;

use investigation::{CommandResult, ReadResult};
pub use investigation::{CommandSuccess, Investigation, InvestigationStore, MemoryStore};
use snapshot::{
    CustomerResponse, Knowledge, ProblemResponse, TicketResponse, Workspace, customer, knowledge,
    problem, ticket, workspace,
};

#[derive(Serialize)]
struct Health {
    status: &'static str,
}

async fn health() -> Json<Health> {
    Json(Health { status: "ok" })
}

async fn workspace_route() -> Json<Workspace> {
    Json(workspace())
}

async fn ticket_route(Path(key): Path<String>) -> Json<TicketResponse> {
    Json(ticket(&key))
}

async fn problem_route(Path(id): Path<String>) -> Json<ProblemResponse> {
    Json(problem(&id))
}

async fn customer_route(Path(id): Path<String>) -> Json<CustomerResponse> {
    Json(customer(&id))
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
        ReadResult::NoInvestigation => InvestigationBody {
            found: true,
            investigation: None,
            problem_id: Some(id),
            reason: Some("no_investigation"),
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
        CommandResult::NoInvestigation => CommandBody {
            accepted: false,
            problem_id,
            reason: Some("no_investigation"),
            investigation: None,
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
    app_with(Arc::new(MemoryStore::seeded()))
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
