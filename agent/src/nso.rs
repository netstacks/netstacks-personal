//! Cisco NSO integration (user-side).
//!
//! An NSO source is a thin wrapper around an API Resource that holds the NSO
//! base URL, a username/password (Basic auth) and the TLS setting. Every call
//! to NSO is made here, by source id, so the webview never sees the password.
//!
//! Two NSO northbound APIs are used, both on NSO's web server:
//!
//! - **RESTCONF** (`/restconf/...`) for data: devices, device actions
//!   (check-sync, sync-from, ...), configuration and service instances,
//!   including commit dry-run.
//! - **JSON-RPC** (`/jsonrpc`) for the compiled YANG model (`get_schema`,
//!   `get_service_points`, ...). This is what lets the UI build a service form
//!   from NSO's own model, with nothing about any service hardcoded here. Only
//!   read methods are allowed and they run in a read transaction.

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::Arc;

use crate::api::{ApiError, AppState};
use crate::models::{
    NewNsoDeviceLink, NewNsoSource, NsoDeviceLink, NsoSource, SetSessionNsoLink, UpdateNsoDeviceLink,
    UpdateNsoSource,
};

const YANG_JSON: &str = "application/yang-data+json";
const YANG_XML: &str = "application/yang-data+xml";

/// JSON-RPC methods the UI may call. All are reads; writes go through
/// RESTCONF where dry-run and the AI permission gate apply.
const JSONRPC_ALLOWED: &[&str] = &[
    "get_schema",
    "get_service_points",
    "get_system_setting",
    "get_module_prefix_map",
    "get_list_keys",
    "get_leafref_values",
    "get_values",
    "get_value",
    "get_case",
    "exists",
    "show_config",
    "query",
];

/// Allowed JSON-RPC methods that take no transaction handle.
const JSONRPC_NO_TH: &[&str] = &[
    "get_service_points",
    "get_system_setting",
    "get_module_prefix_map",
];

fn err(code: &str, msg: impl Into<String>) -> ApiError {
    ApiError {
        error: msg.into(),
        code: code.to_string(),
    }
}

// === CRUD ===

pub async fn list_nso_sources(
    State(state): State<Arc<AppState>>,
) -> Result<Json<Vec<NsoSource>>, ApiError> {
    Ok(Json(state.provider.list_nso_sources().await?))
}

pub async fn get_nso_source(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<NsoSource>, ApiError> {
    Ok(Json(state.provider.get_nso_source(&id).await?))
}

pub async fn create_nso_source(
    State(state): State<Arc<AppState>>,
    Json(new_source): Json<NewNsoSource>,
) -> Result<(StatusCode, Json<NsoSource>), ApiError> {
    if new_source.name.trim().is_empty() {
        return Err(err("VALIDATION", "Name is required"));
    }
    let source = state.provider.create_nso_source(new_source).await?;
    Ok((StatusCode::CREATED, Json(source)))
}

pub async fn update_nso_source(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(update): Json<UpdateNsoSource>,
) -> Result<Json<NsoSource>, ApiError> {
    Ok(Json(state.provider.update_nso_source(&id, update).await?))
}

pub async fn delete_nso_source(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    state.provider.delete_nso_source(&id).await?;
    Ok(StatusCode::NO_CONTENT)
}

// === Device links (session ↔ NSO device) ===

#[derive(Debug, Deserialize)]
pub struct NsoLinkFilter {
    pub session_id: Option<String>,
    pub source_id: Option<String>,
}

pub async fn list_nso_links(
    State(state): State<Arc<AppState>>,
    Query(filter): Query<NsoLinkFilter>,
) -> Result<Json<Vec<NsoDeviceLink>>, ApiError> {
    Ok(Json(
        state
            .provider
            .list_nso_device_links(filter.session_id.as_deref(), filter.source_id.as_deref())
            .await?,
    ))
}

pub async fn create_nso_link(
    State(state): State<Arc<AppState>>,
    Json(link): Json<NewNsoDeviceLink>,
) -> Result<(StatusCode, Json<NsoDeviceLink>), ApiError> {
    let created = state.provider.create_nso_device_link(link).await?;
    Ok((StatusCode::CREATED, Json(created)))
}

pub async fn update_nso_link(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(update): Json<UpdateNsoDeviceLink>,
) -> Result<Json<NsoDeviceLink>, ApiError> {
    Ok(Json(state.provider.update_nso_device_link(&id, update).await?))
}

pub async fn delete_nso_link(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    state.provider.delete_nso_device_link(&id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Upsert or clear (`nso_device_name: null`) one session's link on one NSO source.
pub async fn set_session_nso_link(
    State(state): State<Arc<AppState>>,
    Path(session_id): Path<String>,
    Json(req): Json<SetSessionNsoLink>,
) -> Result<Json<Option<NsoDeviceLink>>, ApiError> {
    Ok(Json(state.provider.set_session_nso_link(&session_id, req).await?))
}

// === Client ===

/// A connection to one NSO server, built from a source's API Resource.
pub(crate) struct NsoClient {
    base_url: String,
    username: String,
    password: String,
    http: reqwest::Client,
}

/// Strip a trailing slash and a trailing `/restconf` so the user can paste
/// either the server URL or the RESTCONF root.
fn normalize_base_url(raw: &str) -> String {
    let mut base = raw.trim().trim_end_matches('/').to_string();
    for suffix in ["/restconf/data", "/restconf", "/jsonrpc"] {
        if base.to_ascii_lowercase().ends_with(suffix) {
            base.truncate(base.len() - suffix.len());
            break;
        }
    }
    base.trim_end_matches('/').to_string()
}

impl NsoClient {
    pub(crate) async fn for_source(state: &AppState, source_id: &str) -> Result<Self, ApiError> {
        let source = state.provider.get_nso_source(source_id).await?;
        let resource = state
            .provider
            .get_api_resource(&source.api_resource_id)
            .await?
            .ok_or_else(|| {
                err(
                    "NOT_FOUND",
                    format!("API resource {} not found", source.api_resource_id),
                )
            })?;
        let creds = state
            .provider
            .get_api_resource_credentials(&source.api_resource_id)
            .await?;
        let (username, password) = match creds {
            Some(c) => match (c.username, c.password) {
                (Some(u), Some(p)) if !u.is_empty() => (u, p),
                _ => {
                    return Err(err(
                        "VALIDATION",
                        "The NSO API resource needs Basic auth with a username and password",
                    ))
                }
            },
            None => {
                return Err(err(
                    "VALIDATION",
                    "The NSO API resource has no saved credentials (use Basic auth)",
                ))
            }
        };
        let base_url = normalize_base_url(&resource.base_url);
        crate::api::validate_proxy_url(&base_url)?;
        let http = reqwest::Client::builder()
            .danger_accept_invalid_certs(!resource.verify_ssl)
            .timeout(std::time::Duration::from_secs(
                resource.timeout_secs.max(1) as u64,
            ))
            .build()
            .map_err(|e| err("HTTP_CLIENT", e.to_string()))?;
        Ok(Self {
            base_url,
            username,
            password,
            http,
        })
    }

    /// One RESTCONF request. `path` is relative to the RESTCONF root and may
    /// carry a query string. Transport failures come back as `status: 0`.
    pub(crate) async fn restconf(&self, method: &reqwest::Method, path: &str, body: Option<&RequestBody>) -> NsoRestconfResponse {
        let url = format!("{}/restconf{}", self.base_url, path);
        let mut rb = self
            .http
            .request(method.clone(), &url)
            .basic_auth(&self.username, Some(&self.password))
            .header("Accept", YANG_JSON);
        if let Some(b) = body {
            rb = rb.header("Content-Type", b.content_type).body(b.text.clone());
        }
        match rb.send().await {
            Ok(resp) => {
                let status = resp.status();
                let text = resp.text().await.unwrap_or_default();
                let data: Option<Value> = if text.trim().is_empty() {
                    None
                } else {
                    serde_json::from_str(&text).ok()
                };
                let error = if status.is_success() {
                    None
                } else {
                    Some(
                        data.as_ref()
                            .and_then(restconf_error_message)
                            .unwrap_or_else(|| {
                                if status == StatusCode::UNAUTHORIZED {
                                    "NSO rejected the username or password".to_string()
                                } else if text.trim().is_empty() {
                                    format!("HTTP {}", status.as_u16())
                                } else {
                                    truncate(&text, 600)
                                }
                            }),
                    )
                };
                NsoRestconfResponse {
                    ok: status.is_success(),
                    status: status.as_u16(),
                    text: if data.is_none() && !text.trim().is_empty() {
                        Some(text)
                    } else {
                        None
                    },
                    data,
                    error,
                    dry_run: false,
                    dry_run_confirmed: false,
                }
            }
            Err(e) => NsoRestconfResponse {
                ok: false,
                status: 0,
                data: None,
                text: None,
                error: Some(format!("Could not reach NSO: {}", e)),
                dry_run: false,
                dry_run_confirmed: false,
            },
        }
    }

    /// POST one JSON-RPC call. Returns the `result` or the error message.
    async fn jsonrpc(
        &self,
        cookie: Option<&str>,
        id: u64,
        method: &str,
        params: Value,
    ) -> Result<(Value, Vec<String>), String> {
        let url = format!("{}/jsonrpc/{}", self.base_url, method);
        let mut rb = self
            .http
            .post(&url)
            .header("Content-Type", "application/json")
            .header("Accept", "application/json")
            .body(json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}).to_string());
        if let Some(c) = cookie {
            rb = rb.header("Cookie", c);
        }
        let resp = rb
            .send()
            .await
            .map_err(|e| format!("Could not reach NSO: {}", e))?;
        let status = resp.status();
        let cookies = cookie_pairs(
            resp.headers()
                .get_all(reqwest::header::SET_COOKIE)
                .iter()
                .filter_map(|v| v.to_str().ok()),
        );
        let text = resp.text().await.unwrap_or_default();
        let body: Value = serde_json::from_str(&text).map_err(|_| {
            format!(
                "NSO JSON-RPC returned HTTP {} with a non-JSON body. Check that the URL is NSO's web server (the one that serves /jsonrpc).",
                status.as_u16()
            )
        })?;
        if let Some(e) = body.get("error") {
            return Err(jsonrpc_error_message(e));
        }
        Ok((body.get("result").cloned().unwrap_or(Value::Null), cookies))
    }
}

fn truncate(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        let cut: String = s.chars().take(max).collect();
        format!("{}…", cut)
    }
}

/// Pull the human message out of a RESTCONF error body
/// (`{"ietf-restconf:errors": {"error": [{"error-message": ...}]}}`).
fn restconf_error_message(body: &Value) -> Option<String> {
    let errors = body
        .get("ietf-restconf:errors")
        .or_else(|| body.get("errors"))?;
    let list = errors.get("error")?.as_array()?;
    let msgs: Vec<String> = list
        .iter()
        .filter_map(|e| {
            let msg = e.get("error-message").and_then(|m| m.as_str());
            let tag = e.get("error-tag").and_then(|m| m.as_str());
            let path = e.get("error-path").and_then(|m| m.as_str());
            match (msg, tag) {
                (Some(m), _) => Some(match path {
                    Some(p) => format!("{} ({})", m, p),
                    None => m.to_string(),
                }),
                (None, Some(t)) => Some(t.to_string()),
                _ => None,
            }
        })
        .collect();
    if msgs.is_empty() {
        None
    } else {
        Some(msgs.join("; "))
    }
}

fn jsonrpc_error_message(e: &Value) -> String {
    let ty = e.get("type").and_then(|v| v.as_str()).unwrap_or("error");
    let msg = e.get("message").and_then(|v| v.as_str()).unwrap_or("");
    let mut out = if msg.is_empty() {
        ty.to_string()
    } else {
        format!("{} ({})", msg, ty)
    };
    if let Some(reason) = e
        .get("data")
        .and_then(|d| d.get("reason"))
        .and_then(|r| r.as_str())
    {
        out.push_str(": ");
        out.push_str(reason);
    }
    out
}

/// `name=value` pairs from Set-Cookie header values.
fn cookie_pairs<'a>(headers: impl Iterator<Item = &'a str>) -> Vec<String> {
    headers
        .filter_map(|h| h.split(';').next())
        .map(|p| p.trim().to_string())
        .filter(|p| p.contains('=') && !p.starts_with('='))
        .collect()
}

/// Validate a path relative to the RESTCONF root. The caller has already
/// percent-encoded list keys; we only refuse anything that could leave the
/// RESTCONF tree or smuggle a second request line.
fn validate_restconf_path(path: &str) -> Result<(), ApiError> {
    let bad = |m: &str| Err(err("VALIDATION", m.to_string()));
    if path.is_empty() {
        return Ok(());
    }
    if !path.starts_with('/') {
        return bad("NSO path must start with '/' (for example /data/tailf-ncs:devices)");
    }
    if path.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return bad("NSO path must not contain whitespace or control characters");
    }
    if path.contains('#') || path.contains("://") || path.starts_with("//") {
        return bad("NSO path is not a valid RESTCONF path");
    }
    let before_query = path.split('?').next().unwrap_or("");
    let lowered = before_query.to_ascii_lowercase();
    if before_query.split('/').any(|seg| seg == "..")
        || lowered.contains("%2e%2e")
        || lowered.contains("/.%2e")
        || lowered.contains("/%2e.")
    {
        return bad("NSO path must not contain '..'");
    }
    Ok(())
}

fn append_query(path: &str, param: &str) -> String {
    if path.contains('?') {
        format!("{}&{}", path, param)
    } else {
        format!("{}?{}", path, param)
    }
}

/// True if the body has a `dry-run-result` key anywhere near the top.
fn has_dry_run_result(v: &Value, depth: u8) -> bool {
    match v {
        Value::Object(map) => map.iter().any(|(k, child)| {
            k.contains("dry-run-result") || (depth > 0 && has_dry_run_result(child, depth - 1))
        }),
        _ => false,
    }
}

// === Test ===

#[derive(Debug, Serialize)]
pub struct TestNsoResponse {
    pub success: bool,
    pub message: String,
    pub version: Option<String>,
}

/// Test an NSO source: read the NSO version over RESTCONF.
pub async fn test_nso_source(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<TestNsoResponse>, ApiError> {
    let client = NsoClient::for_source(&state, &id).await?;
    let get = reqwest::Method::GET;
    let version = client
        .restconf(&get, "/data/tailf-ncs-monitoring:ncs-state/version", None)
        .await;
    if version.ok {
        let v = version.data.as_ref().and_then(|d| {
            d.as_object()
                .and_then(|o| o.values().next())
                .and_then(|v| v.as_str())
                .map(String::from)
        });
        return Ok(Json(TestNsoResponse {
            success: true,
            message: "Connection successful".to_string(),
            version: v,
        }));
    }
    if version.status == 0 || version.status == 401 || version.status == 403 {
        return Ok(Json(TestNsoResponse {
            success: false,
            message: version.error.unwrap_or_else(|| "Connection failed".to_string()),
            version: None,
        }));
    }
    // The version leaf may be hidden by NACM; the RESTCONF root still proves
    // the URL and login are right.
    let root = client.restconf(&get, "", None).await;
    Ok(Json(TestNsoResponse {
        success: root.ok,
        message: if root.ok {
            "Connection successful".to_string()
        } else {
            format!(
                "HTTP {}: {}",
                root.status,
                root.error.unwrap_or_else(|| "RESTCONF root not found".to_string())
            )
        },
        version: None,
    }))
}

// === RESTCONF passthrough ===

#[derive(Debug, Deserialize)]
pub struct NsoRestconfRequest {
    /// GET, POST, PUT, PATCH, DELETE, HEAD or OPTIONS
    pub method: String,
    /// Path relative to the RESTCONF root, e.g. `/data/tailf-ncs:devices`.
    pub path: String,
    #[serde(default)]
    pub body: Option<Value>,
    /// An XML body, sent as `application/yang-data+xml` (instead of `body`).
    #[serde(default)]
    pub body_xml: Option<String>,
    /// When set on an edit, ask NSO for a dry-run in this output format
    /// (`native`, `cli`, `xml` or `cli-c`) instead of committing.
    #[serde(default)]
    pub dry_run: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct NsoRestconfResponse {
    pub ok: bool,
    /// HTTP status from NSO; 0 when NSO could not be reached.
    pub status: u16,
    pub data: Option<Value>,
    /// Response body when it was not JSON.
    pub text: Option<String>,
    pub error: Option<String>,
    /// True when this was sent as a dry-run.
    pub dry_run: bool,
    /// True when NSO answered a dry-run with a dry-run result. If a dry-run
    /// succeeded without one, the change may have been committed.
    pub dry_run_confirmed: bool,
}

/// The encoded request body and its content type.
#[derive(Debug, PartialEq)]
pub(crate) struct RequestBody {
    pub(crate) content_type: &'static str,
    pub(crate) text: String,
}

fn request_body(req: &NsoRestconfRequest) -> Result<Option<RequestBody>, ApiError> {
    body_of(&req.body, &req.body_xml)
}

/// A JSON or XML body (never both).
pub(crate) fn body_of(body: &Option<Value>, body_xml: &Option<String>) -> Result<Option<RequestBody>, ApiError> {
    match (body, body_xml) {
        (Some(_), Some(_)) => Err(err("VALIDATION", "Send either body or body_xml, not both")),
        (Some(v), None) => Ok(Some(RequestBody {
            content_type: YANG_JSON,
            text: v.to_string(),
        })),
        (None, Some(x)) => Ok(Some(RequestBody {
            content_type: YANG_XML,
            text: x.clone(),
        })),
        (None, None) => Ok(None),
    }
}

pub async fn nso_restconf(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<NsoRestconfRequest>,
) -> Result<Json<NsoRestconfResponse>, ApiError> {
    let method = parse_method(&req.method)?;
    validate_restconf_path(&req.path)?;
    let body = request_body(&req)?;
    let is_edit = matches!(
        method,
        reqwest::Method::POST | reqwest::Method::PUT | reqwest::Method::PATCH | reqwest::Method::DELETE
    );
    let client = NsoClient::for_source(&state, &id).await?;

    let Some(format) = req.dry_run.as_deref() else {
        return Ok(Json(client.restconf(&method, &req.path, body.as_ref()).await));
    };
    if !is_edit {
        return Err(err("VALIDATION", "dry_run only applies to POST, PUT, PATCH and DELETE"));
    }
    if !matches!(format, "native" | "cli" | "xml" | "cli-c") {
        return Err(err("VALIDATION", "dry_run must be native, cli, xml or cli-c"));
    }
    if req.path.contains("dry-run") || req.path.contains("params=") {
        return Err(err("VALIDATION", "Do not put dry-run or params in the path when dry_run is set"));
    }
    Ok(Json(send_dry_run(&client, &method, &req.path, body.as_ref(), format).await))
}

pub(crate) fn parse_method(m: &str) -> Result<reqwest::Method, ApiError> {
    Ok(match m.to_ascii_uppercase().as_str() {
        "GET" => reqwest::Method::GET,
        "POST" => reqwest::Method::POST,
        "PUT" => reqwest::Method::PUT,
        "PATCH" => reqwest::Method::PATCH,
        "DELETE" => reqwest::Method::DELETE,
        "HEAD" => reqwest::Method::HEAD,
        "OPTIONS" => reqwest::Method::OPTIONS,
        other => return Err(err("VALIDATION", format!("Unsupported method: {}", other))),
    })
}

pub(crate) fn check_restconf_path(path: &str) -> Result<(), ApiError> {
    validate_restconf_path(path)
}

pub(crate) fn with_query(path: &str, query: &str) -> String {
    if query.is_empty() {
        path.to_string()
    } else {
        append_query(path, query)
    }
}

/// Send an edit as a dry-run in `format` (native, cli, xml or cli-c).
pub(crate) async fn send_dry_run(
    client: &NsoClient,
    method: &reqwest::Method,
    path: &str,
    body: Option<&RequestBody>,
    format: &str,
) -> NsoRestconfResponse {
    // NSO up to 6.x takes `?dry-run=<format>`; newer releases take the commit
    // parameters as base64 JSON in `?params=`. Try the classic form, and fall
    // back when NSO answers 400.
    let classic_format = if format == "cli-c" { "cli" } else { format };
    let classic_path = append_query(path, &format!("dry-run={}", classic_format));
    let mut first = client.restconf(method, &classic_path, body).await;
    let mut result = if first.status == 400 {
        let encoded = base64::engine::general_purpose::STANDARD
            .encode(json!({"dry-run": {"outformat": format}}).to_string());
        let params_path = append_query(path, &format!("params={}", urlencoding::encode(&encoded)));
        let second = client.restconf(method, &params_path, body).await;
        let second_rejects_params = second.status == 400
            && second
                .error
                .as_deref()
                .map(|e| e.to_ascii_lowercase().contains("params"))
                .unwrap_or(false);
        if second_rejects_params {
            first.dry_run = true;
            first
        } else {
            second
        }
    } else {
        first
    };
    result.dry_run = true;
    result.dry_run_confirmed = result
        .data
        .as_ref()
        .map(|d| has_dry_run_result(d, 2))
        .unwrap_or(false);
    result
}

// === JSON-RPC (schema and other reads) ===

#[derive(Debug, Deserialize)]
pub struct NsoJsonRpcCall {
    pub method: String,
    #[serde(default)]
    pub params: Option<Value>,
}

#[derive(Debug, Deserialize)]
pub struct NsoJsonRpcRequest {
    pub calls: Vec<NsoJsonRpcCall>,
}

#[derive(Debug, Serialize)]
pub struct NsoJsonRpcResult {
    pub ok: bool,
    pub result: Option<Value>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct NsoJsonRpcResponse {
    pub results: Vec<NsoJsonRpcResult>,
}

/// Run read-only JSON-RPC calls in one NSO session and one read transaction:
/// login, new_trans(read), the calls, logout.
pub async fn nso_jsonrpc(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<NsoJsonRpcRequest>,
) -> Result<Json<NsoJsonRpcResponse>, ApiError> {
    if req.calls.is_empty() || req.calls.len() > 32 {
        return Err(err("VALIDATION", "Send between 1 and 32 calls"));
    }
    for call in &req.calls {
        if !JSONRPC_ALLOWED.contains(&call.method.as_str()) {
            return Err(err(
                "VALIDATION",
                format!("NSO JSON-RPC method '{}' is not allowed (read methods only)", call.method),
            ));
        }
        if let Some(p) = &call.params {
            if !p.is_object() {
                return Err(err("VALIDATION", "JSON-RPC params must be an object"));
            }
        }
    }
    let client = NsoClient::for_source(&state, &id).await?;

    let (_, cookies) = client
        .jsonrpc(
            None,
            1,
            "login",
            json!({"user": client.username, "passwd": client.password}),
        )
        .await
        .map_err(|e| err("CONNECTION_FAILED", format!("NSO login failed: {}", e)))?;
    if cookies.is_empty() {
        return Err(err(
            "CONNECTION_FAILED",
            "NSO login returned no session cookie",
        ));
    }
    let cookie = cookies.join("; ");

    let mut results = Vec::with_capacity(req.calls.len());
    let needs_th = req
        .calls
        .iter()
        .any(|c| !JSONRPC_NO_TH.contains(&c.method.as_str()));
    let th = if needs_th {
        match client
            .jsonrpc(Some(&cookie), 2, "new_trans", json!({"db": "running", "mode": "read"}))
            .await
        {
            Ok((v, _)) => v.get("th").cloned(),
            Err(e) => {
                let _ = client.jsonrpc(Some(&cookie), 99, "logout", json!({})).await;
                return Err(err(
                    "CONNECTION_FAILED",
                    format!("NSO could not open a read transaction: {}", e),
                ));
            }
        }
    } else {
        None
    };

    for (i, call) in req.calls.iter().enumerate() {
        let mut params = call.params.clone().unwrap_or_else(|| json!({}));
        if !JSONRPC_NO_TH.contains(&call.method.as_str()) {
            if let (Some(obj), Some(th)) = (params.as_object_mut(), th.as_ref()) {
                obj.insert("th".to_string(), th.clone());
            }
        }
        match client
            .jsonrpc(Some(&cookie), 10 + i as u64, &call.method, params)
            .await
        {
            Ok((result, _)) => results.push(NsoJsonRpcResult {
                ok: true,
                result: Some(result),
                error: None,
            }),
            Err(e) => results.push(NsoJsonRpcResult {
                ok: false,
                result: None,
                error: Some(e),
            }),
        }
    }

    let _ = client.jsonrpc(Some(&cookie), 99, "logout", json!({})).await;
    Ok(Json(NsoJsonRpcResponse { results }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base_url_accepts_server_or_restconf_root() {
        assert_eq!(normalize_base_url("https://nso:8888/"), "https://nso:8888");
        assert_eq!(normalize_base_url("https://nso:8888/restconf"), "https://nso:8888");
        assert_eq!(normalize_base_url("https://nso:8888/restconf/data/"), "https://nso:8888");
        assert_eq!(normalize_base_url(" https://nso/jsonrpc "), "https://nso");
    }

    #[test]
    fn restconf_path_rules() {
        assert!(validate_restconf_path("").is_ok());
        assert!(validate_restconf_path("/data/tailf-ncs:devices/device=ce0?fields=name").is_ok());
        assert!(validate_restconf_path("/data/x:svc=GigabitEthernet0%2F1").is_ok());
        assert!(validate_restconf_path("data/x").is_err());
        assert!(validate_restconf_path("/data/../../jsonrpc").is_err());
        assert!(validate_restconf_path("/data/%2E%2e/x").is_err());
        assert!(validate_restconf_path("/data/x y").is_err());
        assert!(validate_restconf_path("/data/x\r\nHost: evil").is_err());
        assert!(validate_restconf_path("//evil.example/x").is_err());
        assert!(validate_restconf_path("/data/x#frag").is_err());
    }

    #[test]
    fn request_body_picks_json_or_xml() {
        let json_req = NsoRestconfRequest {
            method: "PATCH".into(),
            path: "/data".into(),
            body: Some(json!({"x:y": {}})),
            body_xml: None,
            dry_run: None,
        };
        assert_eq!(
            request_body(&json_req).unwrap(),
            Some(RequestBody {
                content_type: YANG_JSON,
                text: "{\"x:y\":{}}".into()
            })
        );
        let xml_req = NsoRestconfRequest {
            body: None,
            body_xml: Some("<y xmlns=\"x\"/>".into()),
            ..json_req
        };
        assert_eq!(
            request_body(&xml_req).unwrap(),
            Some(RequestBody {
                content_type: YANG_XML,
                text: "<y xmlns=\"x\"/>".into()
            })
        );
        let both = NsoRestconfRequest {
            body: Some(json!({})),
            ..xml_req
        };
        assert!(request_body(&both).is_err());
        let none = NsoRestconfRequest {
            body: None,
            body_xml: None,
            ..both
        };
        assert_eq!(request_body(&none).unwrap(), None);
    }

    #[test]
    fn query_is_appended_correctly() {
        assert_eq!(append_query("/data/x", "dry-run=native"), "/data/x?dry-run=native");
        assert_eq!(append_query("/data/x?a=1", "dry-run=cli"), "/data/x?a=1&dry-run=cli");
    }

    #[test]
    fn restconf_error_is_extracted() {
        let body = json!({"ietf-restconf:errors": {"error": [
            {"error-type": "application", "error-tag": "malformed-message",
             "error-path": "/l3vpn:vpn", "error-message": "missing element: as-number"}
        ]}});
        assert_eq!(
            restconf_error_message(&body).as_deref(),
            Some("missing element: as-number (/l3vpn:vpn)")
        );
        assert_eq!(restconf_error_message(&json!({"x": 1})), None);
    }

    #[test]
    fn dry_run_result_is_detected() {
        assert!(has_dry_run_result(
            &json!({"dry-run-result": {"native": {"device": []}}}),
            2
        ));
        assert!(has_dry_run_result(
            &json!({"tailf-restconf:result": {"dry-run-result": {}}}),
            2
        ));
        assert!(!has_dry_run_result(&json!({"l3vpn:vpn": []}), 2));
    }

    #[test]
    fn cookies_are_reduced_to_pairs() {
        let got = cookie_pairs(
            ["sessionid=sess123; Path=/; HttpOnly; Secure", "junk", "a=b"].into_iter(),
        );
        assert_eq!(got, vec!["sessionid=sess123".to_string(), "a=b".to_string()]);
    }

    #[test]
    fn jsonrpc_allowlist_has_no_writes() {
        for m in ["set_value", "commit", "run_action", "delete", "create", "load", "validate_commit"] {
            assert!(!JSONRPC_ALLOWED.contains(&m), "{} must not be allowed", m);
        }
        for m in JSONRPC_NO_TH {
            assert!(JSONRPC_ALLOWED.contains(m));
        }
    }

    #[test]
    fn jsonrpc_error_message_includes_type_and_reason() {
        let e = json!({"code": -32000, "type": "rpc.method.failed", "message": "Method failed",
                       "data": {"reason": "Invalid credentials"}});
        assert_eq!(
            jsonrpc_error_message(&e),
            "Method failed (rpc.method.failed): Invalid credentials"
        );
    }
}
