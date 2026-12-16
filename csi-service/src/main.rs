use csi_service::app;

fn listen_addr(server_port: Option<&str>, port: Option<&str>) -> String {
    let chosen = nonempty(server_port)
        .or_else(|| nonempty(port))
        .unwrap_or("8080");
    format!("0.0.0.0:{chosen}")
}

fn nonempty(value: Option<&str>) -> Option<&str> {
    value.filter(|item| !item.is_empty())
}

#[tokio::main]
async fn main() {
    let server_port = std::env::var("SERVER_PORT").ok();
    let port = std::env::var("PORT").ok();
    let listener = tokio::net::TcpListener::bind(listen_addr(
        server_port.as_deref(),
        port.as_deref(),
    ))
    .await
    .expect("csi-service failed to bind");
    axum::serve(listener, app())
        .await
        .expect("csi-service stopped");
}

#[cfg(test)]
mod tests {
    use super::listen_addr;

    #[test]
    fn forge_server_port_wins() {
        assert_eq!(listen_addr(Some("8080"), Some("3000")), "0.0.0.0:8080");
    }

    #[test]
    fn empty_server_port_uses_port() {
        assert_eq!(listen_addr(Some(""), Some("3000")), "0.0.0.0:3000");
    }

    #[test]
    fn missing_ports_default_to_8080() {
        assert_eq!(listen_addr(None, None), "0.0.0.0:8080");
    }
}
