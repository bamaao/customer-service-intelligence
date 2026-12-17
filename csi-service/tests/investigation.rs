use std::sync::Arc;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use csi_service::{InvestigationStore, MemoryStore, app_with};
use http_body_util::BodyExt;
use tower::ServiceExt;

async fn send(app: axum::Router, method: &str, uri: &str) -> (StatusCode, serde_json::Value) {
    let response = app
        .oneshot(
            Request::builder()
                .method(method)
                .uri(uri)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let value = serde_json::from_slice(&bytes).unwrap();
    (status, value)
}

fn hypotheses_stay_unconfirmed(body: &serde_json::Value) {
    let hypotheses = body["investigation"]["hypotheses"].as_array().unwrap();
    assert_eq!(hypotheses[0]["id"], "A");
    assert_eq!(hypotheses[0]["status"], "Under Investigation");
    assert!(
        hypotheses[0]["contradicting"]
            .as_str()
            .unwrap()
            .contains("not available yet")
    );
    assert!(hypotheses[0].get("confirmedBy").is_none());
    assert!(hypotheses[0].get("confirmedAt").is_none());
    assert_eq!(hypotheses[1]["id"], "B");
    assert_eq!(hypotheses[1]["status"], "Proposed");
    assert!(hypotheses[1].get("confirmedBy").is_none());
    assert!(
        hypotheses
            .iter()
            .all(|hypothesis| hypothesis["status"] != "Confirmed")
    );
}

#[tokio::test]
async fn investigation_lists_steps_evidence_hypotheses_and_tasks() {
    let (status, body) = send(
        csi_service::app_with(Arc::new(MemoryStore::seeded())),
        "GET",
        "/v1/problems/PRB-00128/investigation",
    )
    .await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["found"], true);
    assert_eq!(body["investigation"]["problemId"], "PRB-00128");
    assert_eq!(body["investigation"]["status"], "Investigation");
    assert_eq!(body["investigation"]["steps"].as_array().unwrap().len(), 6);
    assert_eq!(
        body["investigation"]["steps"][3]["name"],
        "Root Cause Analysis"
    );
    assert_eq!(body["investigation"]["steps"][3]["status"], "In Progress");
    assert_eq!(
        body["investigation"]["evidence"].as_array().unwrap().len(),
        4
    );
    assert!(
        body["investigation"]["evidence"]
            .as_array()
            .unwrap()
            .iter()
            .all(|item| item["validationStatus"] == "observed")
    );
    assert_eq!(
        body["investigation"]["evidence"][1]["sourceObjectId"],
        "BUG-321"
    );
    hypotheses_stay_unconfirmed(&body);
    assert_eq!(body["investigation"]["tasks"].as_array().unwrap().len(), 0);
    assert_eq!(body["investigation"]["audit"].as_array().unwrap().len(), 0);
}

#[tokio::test]
async fn diagnostic_and_review_only_append_task_and_audit() {
    let app = csi_service::app_with(Arc::new(MemoryStore::seeded()));

    let (status, diagnosed) = send(app.clone(), "POST", "/v1/problems/PRB-00128/diagnostics").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(diagnosed["accepted"], true);
    assert_eq!(
        diagnosed["investigation"]["tasks"][0]["taskType"],
        "diagnostic"
    );
    assert_eq!(
        diagnosed["investigation"]["tasks"][0]["title"],
        "Check production connection pool metrics"
    );
    assert_eq!(diagnosed["investigation"]["tasks"][0]["status"], "Recorded");
    assert_eq!(
        diagnosed["investigation"]["audit"][0]["action"],
        "diagnostic_task_recorded"
    );
    assert_eq!(
        diagnosed["investigation"]["audit"][0]["actor"],
        "unattributed"
    );
    assert_eq!(
        diagnosed["investigation"]["audit"][0]["evidenceIds"][1],
        "BUG-321"
    );
    hypotheses_stay_unconfirmed(&diagnosed);
    assert_eq!(diagnosed["investigation"]["status"], "Investigation");
    assert_eq!(
        diagnosed["investigation"]["steps"][3]["status"],
        "In Progress"
    );

    let (status, reviewed) = send(app.clone(), "POST", "/v1/problems/PRB-00128/reviews").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(reviewed["accepted"], true);
    assert_eq!(
        reviewed["investigation"]["tasks"].as_array().unwrap().len(),
        2
    );
    assert_eq!(
        reviewed["investigation"]["tasks"][0]["taskType"],
        "diagnostic"
    );
    assert_eq!(
        reviewed["investigation"]["tasks"][1]["taskType"],
        "human_review"
    );
    assert_eq!(
        reviewed["investigation"]["tasks"][1]["title"],
        "Submit for human review"
    );
    assert_eq!(reviewed["investigation"]["tasks"][1]["status"], "Recorded");
    assert_eq!(
        reviewed["investigation"]["audit"][1]["action"],
        "human_review_submitted"
    );
    assert!(
        reviewed["investigation"]["audit"][1]["summary"]
            .as_str()
            .unwrap()
            .contains("confirmed")
    );
    hypotheses_stay_unconfirmed(&reviewed);
    assert_eq!(reviewed["investigation"]["status"], "Investigation");
    assert_eq!(
        reviewed["investigation"]["steps"][3]["status"],
        "In Progress"
    );

    let (status, stored) = send(app, "GET", "/v1/problems/PRB-00128/investigation").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        stored["investigation"]["tasks"].as_array().unwrap().len(),
        2
    );
    assert_eq!(
        stored["investigation"]["audit"].as_array().unwrap().len(),
        2
    );
    hypotheses_stay_unconfirmed(&stored);
}

#[tokio::test]
async fn empty_store_does_not_treat_snapshot_ids_as_problems() {
    let app = csi_service::app();

    let (status, body) = send(app.clone(), "GET", "/v1/problems/PRB-00112/investigation").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["found"], false);
    assert_eq!(body["reason"], "unknown_problem");
    assert!(body.get("investigation").is_none());

    let (status, diagnostic) =
        send(app.clone(), "POST", "/v1/problems/PRB-00112/diagnostics").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(diagnostic["accepted"], false);
    assert_eq!(diagnostic["reason"], "unknown_problem");
    assert!(diagnostic.get("investigation").is_none());

    let (status, review) = send(app, "POST", "/v1/problems/PRB-00112/reviews").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(review["accepted"], false);
    assert_eq!(review["reason"], "unknown_problem");
}

#[tokio::test]
async fn unknown_problem_is_rejected() {
    let app = csi_service::app();

    let (status, body) = send(app.clone(), "GET", "/v1/problems/PRB-9999/investigation").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["found"], false);
    assert_eq!(body["problemId"], "PRB-9999");
    assert_eq!(body["reason"], "unknown_problem");

    let (status, diagnostic) = send(app.clone(), "POST", "/v1/problems/PRB-9999/diagnostics").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(diagnostic["accepted"], false);
    assert_eq!(diagnostic["reason"], "unknown_problem");

    let (status, review) = send(app, "POST", "/v1/problems/PRB-9999/reviews").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(review["accepted"], false);
    assert_eq!(review["reason"], "unknown_problem");
}

struct EmptyStore;

impl InvestigationStore for EmptyStore {
    fn load(&self, _problem_id: &str) -> Option<csi_service::Investigation> {
        None
    }

    fn with_investigation(
        &self,
        _problem_id: &str,
        _update: &mut dyn FnMut(&mut csi_service::Investigation) -> csi_service::CommandSuccess,
    ) -> Option<csi_service::CommandSuccess> {
        None
    }
}

#[tokio::test]
async fn investigation_state_comes_from_the_store() {
    let seeded = app_with(Arc::new(MemoryStore::seeded()));
    let (status, body) = send(seeded, "GET", "/v1/problems/PRB-00128/investigation").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["investigation"]["problemId"], "PRB-00128");

    let empty = app_with(Arc::new(EmptyStore));
    let (status, body) = send(empty.clone(), "GET", "/v1/problems/PRB-00128/investigation").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["found"], false);
    assert_eq!(body["reason"], "unknown_problem");
    assert!(body.get("investigation").is_none());

    let (status, diagnostic) = send(empty, "POST", "/v1/problems/PRB-00128/diagnostics").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(diagnostic["accepted"], false);
    assert_eq!(diagnostic["reason"], "unknown_problem");
    assert!(diagnostic.get("investigation").is_none());
}
