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
async fn site_reads_do_not_invent_records() {
    let (status, workspace) = get_json("/v1/workspace").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(workspace["found"], false);
    assert_eq!(workspace["source"]["kind"], "unavailable");
    assert!(workspace.get("tickets").is_none());
    assert!(workspace.get("metrics").is_none());

    let (_, ticket) = get_json("/v1/tickets/JSM-1024").await;
    assert_eq!(ticket["found"], false);
    assert_eq!(ticket["ticketKey"], "JSM-1024");
    assert!(ticket.get("ticket").is_none());

    let (_, problem) = get_json("/v1/problems/PRB-00128").await;
    assert_eq!(problem["found"], false);
    assert_eq!(problem["problemId"], "PRB-00128");
    assert!(problem.get("problem").is_none());

    let (_, customer) = get_json("/v1/customers/acme").await;
    assert_eq!(customer["found"], false);
    assert_eq!(customer["customerId"], "acme");
    assert!(customer.get("customer").is_none());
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
