FROM rust:1.95-bookworm AS build

WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo build --release --locked

FROM gcr.io/distroless/cc-debian12

COPY --from=build --chown=1000:1000 /src/target/release/csi-service /csi-service
USER 1000:1000
ENV SERVER_PORT=8080
EXPOSE 8080
ENTRYPOINT ["/csi-service"]
