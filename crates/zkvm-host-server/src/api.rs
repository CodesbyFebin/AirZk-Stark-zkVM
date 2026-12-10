use std::sync::Arc;

use airzk_core::native::{self, ProofReceipt, PublicInputs, Run};
use anyhow::{Context, Result};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, State},
    http::{HeaderMap, StatusCode, header},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::sync::Semaphore;

use crate::backends::{ProverBackend, WinterfellBackend};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RunRequest {
    pub source: String,
    pub steps: usize,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProveRequest {
    pub source: String,
    pub steps: usize,
    pub preferred_backend: Option<String>,
    pub trace: Option<Value>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VerifyRequest {
    pub source: String,
    pub expected: PublicInputs,
    pub receipt: ProofReceipt,
}

#[derive(Clone)]
struct Host {
    authority: String,
    work: Arc<Semaphore>,
}

const BACKENDS: &[&dyn ProverBackend] = &[&WinterfellBackend];

pub fn backends() -> Value {
    Value::Array(BACKENDS.iter().map(|engine| {
        json!({"name": engine.name(), "artifact": "stark", "l1_verifiable": false})
    }).collect())
}

fn backend(name: Option<&str>) -> Result<&'static dyn ProverBackend> {
    let name = name.unwrap_or(native::BACKEND);
    BACKENDS
        .iter()
        .copied()
        .find(|engine| engine.name() == name)
        .with_context(|| format!("unsupported server prover {name}; see the backend list"))
}

pub fn prove(req: ProveRequest) -> Result<ProofReceipt> {
    backend(req.preferred_backend.as_deref())?.prove(&req.source, req.steps, req.trace.as_ref())
}

pub fn verify(req: VerifyRequest) -> Result<()> {
    backend(Some(&req.receipt.backend_name))?.verify(&req.source, &req.expected, &req.receipt)
}

type ApiResult<T> = std::result::Result<Json<T>, Response>;

fn error(status: StatusCode, message: impl std::fmt::Display) -> Response {
    (status, Json(json!({"error": message.to_string()}))).into_response()
}

fn check(host: &Host, headers: &HeaderMap) -> std::result::Result<(), Response> {
    let authority = headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok());
    let origin = headers
        .get(header::ORIGIN)
        .and_then(|value| value.to_str().ok());
    if authority != Some(host.authority.as_str())
        || origin
            .is_some_and(|origin| origin.strip_prefix("http://") != Some(host.authority.as_str()))
    {
        return Err(error(
            StatusCode::FORBIDDEN,
            "request must target the local AirZk origin",
        ));
    }
    Ok(())
}

async fn perform<T: serde::Serialize + Send + 'static>(
    host: Host,
    headers: HeaderMap,
    work: impl FnOnce() -> Result<T> + Send + 'static,
) -> ApiResult<T> {
    check(&host, &headers)?;
    let permit = host
        .work
        .try_acquire_owned()
        .map_err(|_| error(StatusCode::TOO_MANY_REQUESTS, "prover is busy"))?;
    let result = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        work()
    })
    .await
    .map_err(|_| error(StatusCode::INTERNAL_SERVER_ERROR, "proof worker stopped"))?;
    result
        .map(Json)
        .map_err(|error_value| error(StatusCode::UNPROCESSABLE_ENTITY, format!("{error_value:#}")))
}

async fn http_run(
    State(host): State<Host>,
    headers: HeaderMap,
    Json(req): Json<RunRequest>,
) -> ApiResult<Run> {
    perform(host, headers, move || native::run(&req.source, req.steps)).await
}

async fn http_prove(
    State(host): State<Host>,
    headers: HeaderMap,
    Json(req): Json<ProveRequest>,
) -> ApiResult<ProofReceipt> {
    perform(host, headers, move || prove(req)).await
}

async fn http_verify(
    State(host): State<Host>,
    headers: HeaderMap,
    Json(req): Json<VerifyRequest>,
) -> ApiResult<Value> {
    perform(host, headers, move || {
        verify(req).map(|()| json!({"verified":true}))
    })
    .await
}

pub async fn serve(port: u16) -> Result<()> {
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
    let authority = listener.local_addr()?.to_string();
    eprintln!("AirZk terminal at http://{authority}");
    let host = Host {
        authority,
        work: Arc::new(Semaphore::new(1)),
    };
    let router = Router::new()
        .route("/", get(|| async { Html(include_str!("terminal.html")) }))
        .route("/api/backends", get(|| async { Json(backends()) }))
        .route("/api/run", post(http_run))
        .route("/api/prove", post(http_prove))
        .route("/api/verify", post(http_verify))
        .layer(DefaultBodyLimit::max(4 * 1024 * 1024))
        .with_state(host);
    axum::serve(listener, router)
        .await
        .context("AirZk host server")
}
