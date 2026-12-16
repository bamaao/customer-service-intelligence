use axum::body::Body;
use axum::http::{Request, StatusCode};
use http_body_util::BodyExt;
use tower::ServiceExt;

async fn get_json(uri: &str) -> (StatusCode, serde_json::Value) {
    let response = csi_service::app()
        .oneshot(Request::builder().uri(uri).body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let value = serde_json::from_slice(&bytes).unwrap();
    (status, value)
}

#[tokio::test]
async fn health_is_ok() {
    let (status, body) = get_json("/health").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["status"], "ok");
}

#[tokio::test]
async fn workspace_keeps_queue_counts_as_records() {
    let (status, body) = get_json("/v1/workspace").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["metrics"][1]["label"], "High priority");
    assert_eq!(body["metrics"][1]["value"], 16);
    assert_eq!(body["tickets"][0]["key"], "JSM-1024");
    assert_eq!(body["source"]["kind"], "sample");
    assert_eq!(body["source"]["reason"], "sample_snapshot");
}

#[tokio::test]
async fn ticket_conclusion_stays_a_hypothesis() {
    let (status, body) = get_json("/v1/tickets/JSM-1024").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["found"], true);
    assert_eq!(
        body["ticket"]["conclusion"]["status"],
        "Hypothesis under review"
    );
    assert!(
        body["ticket"]["conclusion"]["text"]
            .as_str()
            .unwrap()
            .contains("connection pool")
    );
}

#[tokio::test]
async fn linked_ticket_has_no_analysis() {
    let (status, body) = get_json("/v1/tickets/JSM-1030").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["found"], true);
    assert_eq!(body["ticket"]["summary"], "Linked to PRB-00128");
    assert!(body["ticket"].get("priority").is_none());
    assert!(body["ticket"].get("conclusion").is_none());
}

#[tokio::test]
async fn unknown_ticket_is_not_found() {
    let (status, body) = get_json("/v1/tickets/JSM-9999").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["found"], false);
    assert_eq!(body["ticketKey"], "JSM-9999");
}

#[tokio::test]
async fn investigation_stops_at_root_cause() {
    let (status, body) = get_json("/v1/problems/PRB-00128").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["problem"]["steps"].as_array().unwrap().len(), 6);
    assert_eq!(body["problem"]["steps"][3]["status"], "In Progress");
    assert_eq!(
        body["problem"]["hypotheses"][0]["likelihood"],
        "More likely"
    );
    assert!(body["problem"]["hypotheses"][1].get("likelihood").is_none());
    assert!(
        body["problem"]["hypotheses"][1]
            .get("contradicting")
            .is_none()
    );
}

#[tokio::test]
async fn problem_shell_has_no_investigation() {
    let (status, body) = get_json("/v1/problems/PRB-00112").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["problem"]["summary"], "Login authentication failed");
    assert!(body["problem"].get("steps").is_none());
}

#[tokio::test]
async fn customer_sla_states_a_rule() {
    let (status, body) = get_json("/v1/customers/acme").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["customer"]["sla"][0]["status"], "At risk");
    assert!(
        body["customer"]["sla"][0]["basis"]
            .as_str()
            .unwrap()
            .contains("have not breached")
    );
}

#[tokio::test]
async fn knowledge_pipeline_ends_at_hybrid_index() {
    let (status, body) = get_json("/v1/knowledge").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["metrics"][0]["value"], 0);
    assert_eq!(body["updates"].as_array().unwrap().len(), 0);
    assert_eq!(body["pipeline"].as_array().unwrap().len(), 4);
    assert!(body["pipeline"][3]["detail"]
        .as_str()
        .unwrap()
        .contains("not built in this container"));
}
