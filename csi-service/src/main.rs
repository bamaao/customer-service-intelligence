use csi_service::app;

#[tokio::main]
async fn main() {
    let port = std::env::var("PORT").unwrap_or_else(|_| "8080".to_string());
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}"))
        .await
        .expect("csi-service failed to bind");
    axum::serve(listener, app())
        .await
        .expect("csi-service stopped");
}
