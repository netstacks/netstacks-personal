//! NSO steps in MOP executions: dry-run → approve → commit over RESTCONF.
//!
//! A step's request is built in the plan editor from the server's model; the
//! agent only sends it. Every change is dry-run first and waits for a person
//! (`awaiting_approval`); the commit re-runs the dry-run and refuses when NSO's
//! answer changed in between.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::api::{ApiError, AppState};
use crate::models::*;
use crate::nso::{body_of, check_restconf_path, parse_method, send_dry_run, with_query, NsoClient};

/// The RESTCONF request an NSO step sends (`nso_request` on the step).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct NsoStepRequest {
    pub method: String,
    pub path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub body: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub body_xml: Option<String>,
    /// service steps: the instance's RESTCONF path, for get-modifications
    /// after the commit (a create POSTs to the list, not the instance).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instance_path: Option<String>,
}

/// Commit options from the execution.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct NsoCommitOptions {
    pub label: Option<String>,
    pub comment: Option<String>,
    /// "none" | "async" | "sync" | "bypass"
    pub queue: Option<String>,
}

impl NsoCommitOptions {
    pub fn from_execution(o: &NsoExecutionOptions) -> Self {
        Self {
            label: o.nso_commit_label.clone(),
            comment: o.nso_commit_comment.clone(),
            queue: o.nso_commit_queue.clone(),
        }
    }
}

/// NSO commit query parameters (without the leading `?`).
pub fn commit_query(opts: &NsoCommitOptions, dry_run: Option<&str>, want_rollback_id: bool) -> String {
    let mut params: Vec<String> = Vec::new();
    if let Some(f) = dry_run {
        params.push(format!("dry-run={}", f));
    }
    let set = |v: &Option<String>| v.as_deref().map(str::trim).filter(|v| !v.is_empty()).map(String::from);
    if let Some(l) = set(&opts.label) {
        params.push(format!("label={}", urlencoding::encode(&l)));
    }
    if let Some(c) = set(&opts.comment) {
        params.push(format!("comment={}", urlencoding::encode(&c)));
    }
    if let Some(q) = set(&opts.queue) {
        if q != "none" {
            params.push(format!("commit-queue={}", urlencoding::encode(&q)));
        }
    }
    if want_rollback_id {
        params.push("rollback-id=true".to_string());
    }
    params.join("&")
}

/// JSON with object keys sorted, so equal requests hash equal.
fn canonical(v: &Value) -> String {
    match v {
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let parts: Vec<String> = keys
                .into_iter()
                .map(|k| format!("{}:{}", Value::String(k.clone()), canonical(&map[k])))
                .collect();
            format!("{{{}}}", parts.join(","))
        }
        Value::Array(items) => format!("[{}]", items.iter().map(canonical).collect::<Vec<_>>().join(",")),
        other => other.to_string(),
    }
}

/// sha256 (hex) of the request — what the approver saw is what gets committed.
pub fn request_hash(req: &NsoStepRequest) -> String {
    let v = serde_json::to_value(req).unwrap_or(Value::Null);
    Sha256::digest(canonical(&v).as_bytes())
        .iter()
        .map(|b| format!("{:02x}", b))
        .collect()
}

fn find_key<'a>(v: &'a Value, pred: &dyn Fn(&str) -> bool) -> Option<&'a Value> {
    match v {
        Value::Object(map) => {
            for (k, child) in map {
                if pred(k) {
                    return Some(child);
                }
            }
            map.values().find_map(|c| find_key(c, pred))
        }
        Value::Array(items) => items.iter().find_map(|c| find_key(c, pred)),
        _ => None,
    }
}

fn local(k: &str) -> &str {
    k.rsplit(':').next().unwrap_or(k)
}

fn as_i64(v: &Value) -> Option<i64> {
    match v {
        Value::Number(n) => n.as_i64(),
        Value::String(s) => s.trim().parse().ok(),
        Value::Object(m) => m.get("id").and_then(as_i64),
        _ => None,
    }
}

/// The rollback file a commit created (its fixed-number).
pub fn rollback_id_of(v: &Value) -> Option<i64> {
    if let Some(id) = find_key(v, &|k| local(k) == "rollback-id").and_then(as_i64) {
        return Some(id);
    }
    find_key(v, &|k| local(k) == "rollback").and_then(as_i64)
}

/// The commit-queue item id, when the commit went through the queue.
pub fn commit_queue_id_of(v: &Value) -> Option<String> {
    let q = find_key(v, &|k| local(k) == "commit-queue" || local(k) == "commit-queue-id")?;
    match q {
        Value::Object(m) => m.get("id").map(|i| match i {
            Value::String(s) => s.clone(),
            other => other.to_string(),
        }),
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

const ROLLBACK_FILES: &str = "/data/tailf-rollback:rollback-files";

/// Undo exactly one commit (selective), by the fixed-number it returned.
pub fn rollback_apply_request(fixed_number: i64) -> NsoStepRequest {
    NsoStepRequest {
        method: "POST".into(),
        path: format!("{}/apply-rollback-file", ROLLBACK_FILES),
        body: Some(json!({"input": {"fixed-number": fixed_number, "selective": [null]}})),
        body_xml: None,
        instance_path: None,
    }
}

/// What applying that rollback would undo. NSO refuses query parameters on
/// actions, so a rollback cannot be dry-run; its file is the preview.
pub fn rollback_preview_request(fixed_number: i64) -> NsoStepRequest {
    NsoStepRequest {
        method: "POST".into(),
        path: format!("{}/get-rollback-file", ROLLBACK_FILES),
        body: Some(json!({"input": {"fixed-number": fixed_number}})),
        body_xml: None,
        instance_path: None,
    }
}

/// Text for a step's output: dry-run devices, NSO text leaves, else JSON.
pub fn output_text(v: &Value) -> String {
    if let Some(root) = find_key(v, &|k| local(k) == "dry-run-result") {
        let mut parts: Vec<(String, String)> = Vec::new();
        collect_data(root, "NSO", &mut parts);
        if parts.is_empty() {
            return "No changes".to_string();
        }
        return parts
            .iter()
            .map(|(n, d)| format!("=== {} ===\n{}", n, d.trim_end()))
            .collect::<Vec<_>>()
            .join("\n\n");
    }
    let mut parts: Vec<(String, String)> = Vec::new();
    collect_data(v, "NSO", &mut parts);
    if let Some(Value::String(c)) = find_key(v, &|k| local(k) == "content") {
        return c.clone();
    }
    if !parts.is_empty() {
        return parts.iter().map(|(_, d)| d.trim_end().to_string()).collect::<Vec<_>>().join("\n");
    }
    serde_json::to_string_pretty(v).unwrap_or_default()
}

fn collect_data(v: &Value, fallback: &str, out: &mut Vec<(String, String)>) {
    match v {
        Value::Array(items) => items.iter().for_each(|i| collect_data(i, fallback, out)),
        Value::Object(map) => {
            if let Some(Value::String(d)) = map.get("data") {
                if !d.trim().is_empty() {
                    let name = map.get("name").and_then(|n| n.as_str()).unwrap_or(fallback);
                    out.push((name.to_string(), d.clone()));
                }
                return;
            }
            for (k, child) in map {
                let next = match local(k) {
                    "local-node" => "NSO",
                    "device" => fallback,
                    other => other,
                };
                collect_data(child, next, out);
            }
        }
        _ => {}
    }
}

/// The commit comment: the execution's comment plus a tag naming the step,
/// so a CLI commit's rollback file can be found again.
pub fn mop_comment(comment: Option<&str>, exec_id: &str, step_id: &str) -> String {
    let short = |s: &str| s.chars().take(8).collect::<String>();
    let tag = format!("[mop {}/{}]", short(exec_id), short(step_id));
    match comment.map(str::trim).filter(|c| !c.is_empty()) {
        Some(c) => format!("{} {}", c, tag),
        None => tag,
    }
}

/// Newest rollback file (highest fixed-number) whose comment is `comment`.
pub fn rollback_by_comment(files: &Value, comment: &str) -> Option<i64> {
    let list = find_key(files, &|k| local(k) == "file")?.as_array()?;
    list.iter()
        .filter(|f| f.get("comment").and_then(|c| c.as_str()) == Some(comment))
        .filter_map(|f| f.get("fixed-number").and_then(as_i64))
        .max()
}

fn nso_err(code: &str, msg: impl Into<String>) -> ApiError {
    ApiError {
        error: msg.into(),
        code: code.to_string(),
    }
}

/// Commit is allowed only from `awaiting_approval`, for the request that was dry-run.
pub fn check_approvable(step: &MopExecutionStep, hash: &str) -> Result<(), ApiError> {
    if step.status != StepExecutionStatus::AwaitingApproval {
        return Err(nso_err(
            "NSO_NOT_APPROVABLE",
            format!("Step is {}, not waiting for approval", step.status),
        ));
    }
    if step.nso_result.nso_dry_run_hash.as_deref() != Some(hash) {
        return Err(nso_err(
            "NSO_NOT_APPROVABLE",
            "The step changed after its dry-run; run it again",
        ));
    }
    Ok(())
}

pub enum NsoStage {
    /// Run: checks finish; changes dry-run and wait for approval.
    Auto,
    /// Approve & commit a step waiting for approval.
    Commit { approved_by: String },
}

/// What a run produced; `api.rs` persists it.
pub enum NsoOutcome {
    Finished {
        status: StepExecutionStatus,
        output: String,
        error: Option<String>,
        result: NsoStepResult,
        /// Apply the step's expected-output assertions (checks).
        assert: bool,
    },
    AwaitingApproval {
        output: String,
        result: NsoStepResult,
    },
}

impl NsoOutcome {
    fn failed(output: String, error: impl Into<String>, result: NsoStepResult) -> Self {
        NsoOutcome::Finished {
            status: StepExecutionStatus::Failed,
            output,
            error: Some(error.into()),
            result,
            assert: false,
        }
    }
}

/// What one request answered: ok, text, error.
struct Sent {
    ok: bool,
    data: Option<Value>,
    text: String,
    error: Option<String>,
    confirmed: bool,
}

async fn send(client: &NsoClient, req: &NsoStepRequest, query: &str, dry_run: Option<&str>) -> Result<Sent, ApiError> {
    let method = parse_method(&req.method)?;
    check_restconf_path(&req.path)?;
    let body = body_of(&req.body, &req.body_xml)?;
    let path = with_query(&req.path, query);
    let r = match dry_run {
        Some(fmt) => send_dry_run(client, &method, &path, body.as_ref(), fmt).await,
        None => client.restconf(&method, &path, body.as_ref()).await,
    };
    let text = match (&r.data, &r.text) {
        (Some(d), _) => output_text(d),
        (None, Some(t)) => t.clone(),
        (None, None) => String::new(),
    };
    Ok(Sent {
        ok: r.ok,
        data: r.data,
        text,
        error: r.error,
        confirmed: r.dry_run_confirmed,
    })
}

/// Dry-run a change and report the text the approver will see.
async fn dry_run(client: &NsoClient, req: &NsoStepRequest, format: &str) -> Result<Result<String, String>, ApiError> {
    let s = send(client, req, "", Some(format)).await?;
    if !s.ok {
        return Ok(Err(s.error.unwrap_or_else(|| "NSO rejected the dry-run".into())));
    }
    if s.data.is_none() {
        return Ok(Ok("No changes".to_string()));
    }
    if !s.confirmed {
        return Ok(Err(
            "NSO answered without a dry-run result; check NSO before going on".to_string(),
        ));
    }
    Ok(Ok(s.text))
}

/// The text the approver reviews: a dry-run, or a rollback's file.
async fn preview_text(
    client: &NsoClient,
    preview: &NsoStepRequest,
    is_rollback: bool,
    format: &str,
) -> Result<Result<String, String>, ApiError> {
    if is_rollback {
        let s = send(client, preview, "", None).await?;
        Ok(if s.ok {
            Ok(s.text)
        } else {
            Err(s.error.unwrap_or_else(|| "NSO could not read the rollback file".into()))
        })
    } else {
        dry_run(client, preview, format).await
    }
}

/// Control characters other than tab / CR / LF. In CLI text a Ctrl-D ends
/// `load merge terminal` early and the rest would run as commands.
fn has_control_chars(text: &str, allow_newlines: bool) -> bool {
    text.chars().any(|c| {
        c.is_control() && c != '\t' && !(allow_newlines && (c == '\n' || c == '\r'))
    })
}

const DRY_RUN_FORMATS: [&str; 3] = ["native", "cli", "xml"];
const COMMIT_QUEUES: [&str; 4] = ["none", "async", "sync", "bypass"];

/// Why this step must not be sent at all (checked before any NSO call):
/// unresolved `{{placeholders}}`, a check that would write, control
/// characters, or execution options outside what NSO's CLI / query take.
pub(crate) fn preflight(step: &MopExecutionStep, opts: &NsoExecutionOptions) -> Option<String> {
    let kind = step.nso.nso_kind.as_deref().unwrap_or("payload");
    let mut missing: Vec<String> = Vec::new();
    if let Some(req) = &step.nso.nso_request {
        missing.extend(crate::api::unresolved_placeholders_json(req));
    }
    if kind == "config" {
        missing.extend(crate::api::unresolved_placeholders(&step.command));
    }
    missing.dedup();
    if !missing.is_empty() {
        let list: Vec<String> = missing.iter().map(|m| format!("{{{{{}}}}}", m)).collect();
        return Some(format!("Unresolved variables: {}", list.join(", ")));
    }
    if kind == "config" && has_control_chars(&step.command, true) {
        return Some("The device commands contain control characters".to_string());
    }
    if let Some(req) = &step.nso.nso_request {
        if let Some(xml) = req.get("body_xml").and_then(Value::as_str) {
            if has_control_chars(xml, true) {
                return Some("The XML payload contains control characters".to_string());
            }
        }
        if kind == "check" {
            let method = req.get("method").and_then(Value::as_str).unwrap_or("").to_ascii_uppercase();
            if method != "GET" && method != "POST" {
                return Some(format!("A check step reads or runs an action; {} is not allowed", method));
            }
        }
    }
    if let Some(f) = opts.nso_dry_run_format.as_deref() {
        if !DRY_RUN_FORMATS.contains(&f) {
            return Some(format!("Dry-run format '{}' is not one of {}", f.escape_debug(), DRY_RUN_FORMATS.join(", ")));
        }
    }
    if let Some(q) = opts.nso_commit_queue.as_deref() {
        if !COMMIT_QUEUES.contains(&q) {
            return Some(format!("Commit queue '{}' is not one of {}", q.escape_debug(), COMMIT_QUEUES.join(", ")));
        }
    }
    for (name, v) in [("label", &opts.nso_commit_label), ("comment", &opts.nso_commit_comment)] {
        if v.as_deref().is_some_and(|t| has_control_chars(t, false)) {
            return Some(format!("The commit {} contains control characters or line breaks", name));
        }
    }
    None
}

/// Why device-config CLI text can't be test-dry-run as given.
fn cli_test_issue(text: &str, format: &str) -> Option<String> {
    if text.trim().is_empty() {
        return Some("There are no device commands to test".to_string());
    }
    let missing = crate::api::unresolved_placeholders(text);
    if !missing.is_empty() {
        let list: Vec<String> = missing.iter().map(|m| format!("{{{{{}}}}}", m)).collect();
        return Some(format!("Unresolved variables: {}", list.join(", ")));
    }
    if has_control_chars(text, true) {
        return Some("The device commands contain control characters".to_string());
    }
    if !DRY_RUN_FORMATS.contains(&format) {
        return Some(format!("Dry-run format '{}' is not one of {}", format.escape_debug(), DRY_RUN_FORMATS.join(", ")));
    }
    None
}

#[derive(Debug, Deserialize)]
pub struct NsoCliTestRequest {
    pub text: String,
    #[serde(default)]
    pub format: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct NsoCliTestResponse {
    pub ok: bool,
    pub output: String,
    pub error: Option<String>,
}

/// `POST /nso-sources/:id/cli-dry-run`: the MOP Test Terminal's preview of a
/// device-config step. Loads the text in NSO's CLI, dry-runs it and reverts;
/// nothing is ever committed.
pub async fn nso_cli_dry_run(
    axum::extract::State(state): axum::extract::State<std::sync::Arc<AppState>>,
    axum::extract::Path(id): axum::extract::Path<String>,
    axum::Json(req): axum::Json<NsoCliTestRequest>,
) -> Result<axum::Json<NsoCliTestResponse>, ApiError> {
    use crate::nso_cli::{CliMode, CliOutcome};
    let format = req.format.unwrap_or_else(|| "cli".to_string());
    if let Some(why) = cli_test_issue(&req.text, &format) {
        return Ok(axum::Json(NsoCliTestResponse { ok: false, output: String::new(), error: Some(why) }));
    }
    let source = state.provider.get_nso_source(&id).await?;
    let out = match crate::nso_cli::run(&state, &source, &req.text, CliMode::DryRun { format }).await? {
        CliOutcome::DryRun(t) => NsoCliTestResponse {
            ok: true,
            output: if t.trim().is_empty() { "No changes".to_string() } else { t },
            error: None,
        },
        CliOutcome::Failed(e) | CliOutcome::Changed(e) => NsoCliTestResponse { ok: false, output: String::new(), error: Some(e) },
        CliOutcome::Committed { .. } => NsoCliTestResponse {
            ok: false,
            output: String::new(),
            error: Some("Unexpected commit outcome for a dry-run".to_string()),
        },
    };
    Ok(axum::Json(out))
}

fn request_of(step: &MopExecutionStep) -> Result<NsoStepRequest, String> {
    let raw = step
        .nso
        .nso_request
        .clone()
        .ok_or_else(|| "This NSO step has no request".to_string())?;
    serde_json::from_value(raw).map_err(|e| format!("This NSO step's request is not valid: {}", e))
}

/// The commit this rollback step undoes: (preview, apply), or why there is none.
async fn rollback_target(
    state: &AppState,
    device: &MopExecutionDevice,
    step: &MopExecutionStep,
) -> Result<Result<(NsoStepRequest, NsoStepRequest), String>, ApiError> {
    let Some(target_id) = step.nso.nso_rollback_of.as_deref() else {
        return Ok(Err("This rollback step names no NSO step to undo".into()));
    };
    let steps = state.provider.list_mop_execution_steps(&device.id).await?;
    let target = steps.iter().find(|s| s.id == target_id);
    let label = target
        .and_then(|t| t.nso.nso_target_label.clone().or_else(|| t.description.clone()))
        .unwrap_or_else(|| target_id.to_string());
    match target {
        Some(t) if t.status == StepExecutionStatus::Passed => match t.nso_result.nso_rollback_id {
            Some(n) => Ok(Ok((rollback_preview_request(n), rollback_apply_request(n)))),
            None => Ok(Err(format!("nothing to roll back: {} did not commit", label))),
        },
        _ => Ok(Err(format!("nothing to roll back: {} did not commit", label))),
    }
}

/// Device-config steps: NSO CLI text (`command`) through NSO's own CLI.
#[allow(clippy::too_many_arguments)]
async fn run_config_step(
    state: &AppState,
    client: &NsoClient,
    exec: &MopExecution,
    source_id: &str,
    step: &MopExecutionStep,
    stage: NsoStage,
    format: &str,
    comment: &str,
    mut result: NsoStepResult,
) -> Result<NsoOutcome, ApiError> {
    use crate::nso_cli::{CliMode, CliOutcome};
    let text = step.command.clone();
    if text.trim().is_empty() {
        return Ok(NsoOutcome::failed(String::new(), "This NSO step has no CLI text", result));
    }
    let source = state.provider.get_nso_source(source_id).await?;
    let hash = request_hash(&NsoStepRequest {
        method: "CLI".into(),
        path: "load merge terminal".into(),
        body: Some(Value::String(text.clone())),
        body_xml: None,
        instance_path: None,
    });
    match stage {
        NsoStage::Auto => {
            let mode = CliMode::DryRun { format: format.to_string() };
            match crate::nso_cli::run(state, &source, &text, mode).await? {
                CliOutcome::DryRun(t) => {
                    let t = if t.trim().is_empty() { "No changes".to_string() } else { t };
                    result.nso_dry_run_output = Some(t.clone());
                    result.nso_dry_run_hash = Some(hash);
                    result.approved_by = None;
                    result.approved_at = None;
                    Ok(NsoOutcome::AwaitingApproval { output: t, result })
                }
                CliOutcome::Failed(e) => Ok(NsoOutcome::failed(String::new(), e, result)),
                other => Ok(NsoOutcome::failed(String::new(), format!("Unexpected NSO CLI result: {:?}", other), result)),
            }
        }
        NsoStage::Commit { approved_by } => {
            check_approvable(step, &hash)?;
            let expected = result.nso_dry_run_output.clone().unwrap_or_default();
            let mode = CliMode::Commit {
                label: exec.nso.nso_commit_label.clone(),
                comment: comment.to_string(),
                queue: exec.nso.nso_commit_queue.clone(),
                dry_run_format: format.to_string(),
                expected_dry_run: if expected == "No changes" { String::new() } else { expected },
            };
            match crate::nso_cli::run(state, &source, &text, mode).await? {
                CliOutcome::Changed(new) => {
                    result.nso_dry_run_output = Some(new.clone());
                    state
                        .provider
                        .update_mop_execution_step(
                            &step.id,
                            UpdateMopExecutionStep {
                                output: Some(Some(new)),
                                nso_result: Some(result),
                                ..Default::default()
                            },
                        )
                        .await?;
                    Err(nso_err(
                        "NSO_DRY_RUN_CHANGED",
                        "NSO's dry-run changed since it was reviewed; review the new one",
                    ))
                }
                CliOutcome::Committed { output } => {
                    result.approved_by = Some(approved_by);
                    result.approved_at = Some(chrono::Utc::now());
                    let files = client
                        .restconf(
                            &reqwest::Method::GET,
                            "/data/tailf-rollback:rollback-files/file?fields=fixed-number;comment",
                            None,
                        )
                        .await;
                    result.nso_rollback_id = files.data.as_ref().and_then(|d| rollback_by_comment(d, comment));
                    let mut out = output;
                    match result.nso_rollback_id {
                        Some(n) => out.push_str(&format!("\n\nCommitted (rollback {})", n)),
                        None => out.push_str("\n\nCommitted"),
                    }
                    Ok(NsoOutcome::Finished {
                        status: StepExecutionStatus::Passed,
                        output: out,
                        error: None,
                        result,
                        assert: false,
                    })
                }
                CliOutcome::Failed(e) => {
                    result.approved_by = Some(approved_by);
                    result.approved_at = Some(chrono::Utc::now());
                    Ok(NsoOutcome::failed(String::new(), e, result))
                }
                CliOutcome::DryRun(_) => Ok(NsoOutcome::failed(String::new(), "NSO's CLI did not commit", result)),
            }
        }
    }
}

/// Run (or commit) one NSO step on the NSO lane.
pub async fn run_step(
    state: &AppState,
    exec: &MopExecution,
    device: &MopExecutionDevice,
    step: &MopExecutionStep,
    stage: NsoStage,
) -> Result<NsoOutcome, ApiError> {
    let mut result = step.nso_result.clone();
    let Some(source_id) = device.nso_source_id.as_deref() else {
        return Ok(NsoOutcome::failed(String::new(), "This NSO step has no NSO server", result));
    };
    let kind = step.nso.nso_kind.as_deref().unwrap_or("payload");
    if let Some(why) = preflight(step, &exec.nso) {
        return Ok(NsoOutcome::failed(String::new(), why, result));
    }
    let client = NsoClient::for_source(state, source_id).await?;
    let format = exec.nso.nso_dry_run_format.clone().unwrap_or_else(|| "native".into());
    let comment = mop_comment(exec.nso.nso_commit_comment.as_deref(), &exec.id, &step.id);

    if kind == "config" {
        return run_config_step(state, &client, exec, source_id, step, stage, &format, &comment, result).await;
    }

    // check: one request, no dry-run, assertions on its text.
    if kind == "check" {
        let req = match request_of(step) {
            Ok(r) => r,
            Err(e) => return Ok(NsoOutcome::failed(String::new(), e, result)),
        };
        let s = send(&client, &req, "", None).await?;
        return Ok(NsoOutcome::Finished {
            status: if s.ok { StepExecutionStatus::Passed } else { StepExecutionStatus::Failed },
            output: s.text,
            error: if s.ok { None } else { s.error },
            result,
            assert: s.ok,
        });
    }

    // What the approver sees (preview) and what the commit sends (apply).
    let (preview, apply, is_rollback) = if kind == "rollback" {
        match rollback_target(state, device, step).await? {
            Ok((p, a)) => (p, a, true),
            Err(note) => {
                return Ok(NsoOutcome::Finished {
                    status: StepExecutionStatus::Skipped,
                    output: String::new(),
                    error: Some(note),
                    result,
                    assert: false,
                })
            }
        }
    } else {
        match request_of(step) {
            Ok(r) => (r.clone(), r, false),
            Err(e) => return Ok(NsoOutcome::failed(String::new(), e, result)),
        }
    };
    let hash = request_hash(&apply);
    match stage {
        NsoStage::Auto => match preview_text(&client, &preview, is_rollback, &format).await? {
            Ok(text) => {
                result.nso_dry_run_output = Some(text.clone());
                result.nso_dry_run_hash = Some(hash);
                result.approved_by = None;
                result.approved_at = None;
                Ok(NsoOutcome::AwaitingApproval { output: text, result })
            }
            Err(e) => Ok(NsoOutcome::failed(String::new(), e, result)),
        },
        NsoStage::Commit { approved_by } => {
            check_approvable(step, &hash)?;
            let text = match preview_text(&client, &preview, is_rollback, &format).await? {
                Ok(t) => t,
                Err(e) => return Ok(NsoOutcome::failed(String::new(), e, result)),
            };
            if Some(&text) != result.nso_dry_run_output.as_ref() {
                result.nso_dry_run_output = Some(text.clone());
                state
                    .provider
                    .update_mop_execution_step(
                        &step.id,
                        UpdateMopExecutionStep {
                            output: Some(Some(text)),
                            nso_result: Some(result),
                            ..Default::default()
                        },
                    )
                    .await?;
                return Err(nso_err(
                    "NSO_DRY_RUN_CHANGED",
                    "NSO's dry-run changed since it was reviewed; review the new one",
                ));
            }
            let query = if is_rollback {
                String::new() // NSO allows no query parameters on actions
            } else {
                let mut opts = NsoCommitOptions::from_execution(&exec.nso);
                opts.comment = Some(comment.clone());
                commit_query(&opts, None, true)
            };
            let sent = send(&client, &apply, &query, None).await?;
            result.approved_by = Some(approved_by);
            result.approved_at = Some(chrono::Utc::now());
            if !sent.ok {
                let err = sent.error.unwrap_or_else(|| "NSO rejected the commit".into());
                return Ok(NsoOutcome::failed(text, err, result));
            }
            let mut output = text;
            if let Some(d) = sent.data.as_ref() {
                result.nso_rollback_id = rollback_id_of(d);
                result.nso_commit_queue_id = commit_queue_id_of(d);
            }
            if let Some(n) = result.nso_rollback_id {
                output.push_str(&format!("\n\nCommitted (rollback {})", n));
            } else {
                output.push_str("\n\nCommitted");
            }
            if let Some(q) = result.nso_commit_queue_id.as_deref() {
                output.push_str(&format!(", commit queue item {}", q));
            }
            if kind == "service" && apply.method != "DELETE" {
                if let Some(inst) = apply.instance_path.as_deref() {
                    let mods = NsoStepRequest {
                        method: "POST".into(),
                        path: format!("{}/get-modifications", inst.trim_end_matches('/')),
                        body: Some(json!({"input": {"outformat": "cli-c"}})),
                        body_xml: None,
                        instance_path: None,
                    };
                    if let Ok(m) = send(&client, &mods, "", None).await {
                        if m.ok {
                            result.nso_modifications = Some(m.text);
                        }
                    }
                }
            }
            Ok(NsoOutcome::Finished {
                status: StepExecutionStatus::Passed,
                output,
                error: None,
                result,
                assert: false,
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn pf_step(kind: &str, request: Option<Value>, command: &str) -> MopExecutionStep {
        let mut v = json!({
            "id": "s1", "execution_device_id": "lane", "step_order": 0, "step_type": "change",
            "command": command, "mock_enabled": false, "status": "pending", "execution_source": "nso",
            "nso_kind": kind,
        });
        if let Some(r) = request {
            v["nso_request"] = r;
        }
        serde_json::from_value(v).unwrap()
    }

    #[test]
    fn test_dry_run_accepts_only_clean_cli_and_a_known_format() {
        assert_eq!(cli_test_issue("devices device a config\n x\n", "cli"), None);
        assert!(cli_test_issue("   ", "cli").is_some());
        assert!(cli_test_issue("x {{vlan}}", "cli").unwrap().contains("{{vlan}}"));
        assert!(cli_test_issue("a\u{4}\ncommit", "cli").is_some());
        assert!(cli_test_issue("a", "cli\ncommit").is_some());
    }

    #[test]
    fn preflight_refuses_what_must_never_reach_nso() {
        let ok = NsoExecutionOptions::default();
        // Unresolved placeholders anywhere in the request or CLI text.
        let s = pf_step("service", Some(json!({"method":"PUT","path":"/data/x","body":{"a":["{{vlan}}"]}})), "");
        assert!(preflight(&s, &ok).unwrap().contains("{{vlan}}"));
        let s = pf_step("payload", Some(json!({"method":"PATCH","path":"/data","body_xml":"<a>{{x}}</a>"})), "");
        assert!(preflight(&s, &ok).unwrap().contains("{{x}}"));
        let s = pf_step("config", None, "devices device {{device.name}}");
        assert!(preflight(&s, &ok).unwrap().contains("{{device.name}}"));
        // A check only reads or runs an action.
        for m in ["PUT", "PATCH", "DELETE"] {
            let s = pf_step("check", Some(json!({"method": m, "path":"/data/x"})), "");
            assert!(preflight(&s, &ok).is_some(), "{m}");
        }
        assert!(preflight(&pf_step("check", Some(json!({"method":"POST","path":"/data/ncs:devices/device=a/check-sync"})), ""), &ok).is_none());
        assert!(preflight(&pf_step("check", Some(json!({"method":"GET","path":"/data/x"})), ""), &ok).is_none());
        // Control characters (Ctrl-D ends `load merge terminal` early).
        let s = pf_step("config", None, "devices device a\n config\u{4}\ncommit");
        assert!(preflight(&s, &ok).is_some());
        assert!(preflight(&pf_step("config", None, "interface x\n\tdescription y\r\n"), &ok).is_none());
        // Execution options that land on NSO's CLI / query string.
        let s = pf_step("payload", Some(json!({"method":"PATCH","path":"/data","body":{}})), "");
        let bad = |o: NsoExecutionOptions| preflight(&s, &o).is_some();
        assert!(bad(NsoExecutionOptions { nso_dry_run_format: Some("cli\nrevert".into()), ..Default::default() }));
        assert!(bad(NsoExecutionOptions { nso_commit_queue: Some("bogus".into()), ..Default::default() }));
        assert!(bad(NsoExecutionOptions { nso_commit_label: Some("a\nb".into()), ..Default::default() }));
        assert!(bad(NsoExecutionOptions { nso_commit_comment: Some("c\rd".into()), ..Default::default() }));
        assert!(!bad(NsoExecutionOptions {
            nso_dry_run_format: Some("xml".into()),
            nso_commit_queue: Some("async".into()),
            nso_commit_label: Some("CHG-1".into()),
            nso_commit_comment: Some("swap \"peer\"".into()),
        }));
    }

    fn opts(label: Option<&str>, comment: Option<&str>, queue: Option<&str>) -> NsoCommitOptions {
        NsoCommitOptions {
            label: label.map(String::from),
            comment: comment.map(String::from),
            queue: queue.map(String::from),
        }
    }

    #[test]
    fn commit_query_builds_nso_params() {
        assert_eq!(
            commit_query(&opts(Some("MOP run"), Some("CHG 1&2"), Some("async")), None, true),
            "label=MOP%20run&comment=CHG%201%262&commit-queue=async&rollback-id=true"
        );
        assert_eq!(commit_query(&opts(None, None, Some("none")), Some("native"), false), "dry-run=native");
        assert_eq!(commit_query(&opts(Some(""), None, None), None, false), "");
    }

    #[test]
    fn request_hash_is_stable_and_order_independent() {
        let a = NsoStepRequest {
            method: "PATCH".into(),
            path: "/data".into(),
            body: Some(json!({"a": 1, "b": {"x": [1, 2], "y": true}})),
            body_xml: None,
            instance_path: None,
        };
        let b = NsoStepRequest {
            body: Some(json!({"b": {"y": true, "x": [1, 2]}, "a": 1})),
            ..a.clone()
        };
        assert_eq!(request_hash(&a), request_hash(&b));
        assert_eq!(request_hash(&a).len(), 64);
        let c = NsoStepRequest { method: "PUT".into(), ..a.clone() };
        assert_ne!(request_hash(&a), request_hash(&c));
    }

    #[test]
    fn rollback_id_is_read_from_nso_response() {
        // NSO 6.7: what a `?rollback-id=true` commit answers.
        assert_eq!(rollback_id_of(&json!({"tailf-restconf:result": {"rollback": {"id": 16463}}})), Some(16463));
        assert_eq!(rollback_id_of(&json!({"tailf-restconf:result": {"rollback-id": {"id": 7}}})), Some(7));
        assert_eq!(rollback_id_of(&json!({"x": {"rollback-id": 7}})), Some(7));
        assert_eq!(rollback_id_of(&json!({"x": {"rollback-id": "9"}})), Some(9));
        assert_eq!(rollback_id_of(&json!({"x": 1})), None);
        assert_eq!(
            commit_queue_id_of(&json!({"tailf-restconf:result": {"commit-queue": {"id": 1700000000}}})),
            Some("1700000000".to_string())
        );
    }

    #[test]
    fn rollback_request_targets_selective_apply() {
        let apply = rollback_apply_request(16463);
        assert_eq!(apply.method, "POST");
        assert_eq!(apply.path, "/data/tailf-rollback:rollback-files/apply-rollback-file");
        assert_eq!(apply.body, Some(json!({"input": {"fixed-number": 16463, "selective": [null]}})));
        let preview = rollback_preview_request(16463);
        assert_eq!(preview.path, "/data/tailf-rollback:rollback-files/get-rollback-file");
        assert_eq!(preview.body, Some(json!({"input": {"fixed-number": 16463}})));
    }

    fn nso_step(status: StepExecutionStatus, hash: Option<&str>) -> MopExecutionStep {
        let mut s = MopExecutionStep::new(NewMopExecutionStep {
            execution_device_id: "lane".into(),
            step_order: 0,
            step_type: MopStepType::Change,
            command: String::new(),
            description: None,
            expected_output: None,
            mock_enabled: false,
            mock_output: None,
            execution_source: "nso".into(),
            quick_action_id: None,
            quick_action_variables: None,
            script_id: None,
            script_args: None,
            paired_step_id: None,
            output_format: None,
            nso: NsoStepSpec {
                nso_kind: Some("payload".into()),
                ..Default::default()
            },
        });
        s.status = status;
        s.nso_result.nso_dry_run_hash = hash.map(String::from);
        s
    }

    #[test]
    fn nso_commit_refuses_without_approval_state() {
        let pending = nso_step(StepExecutionStatus::Pending, None);
        assert_eq!(check_approvable(&pending, "h").unwrap_err().code, "NSO_NOT_APPROVABLE");
        let changed = nso_step(StepExecutionStatus::AwaitingApproval, Some("old"));
        assert_eq!(check_approvable(&changed, "new").unwrap_err().code, "NSO_NOT_APPROVABLE");
        let ok = nso_step(StepExecutionStatus::AwaitingApproval, Some("h"));
        assert!(check_approvable(&ok, "h").is_ok());
        assert_eq!(
            crate::api::status_for_error_code("NSO_NOT_APPROVABLE"),
            axum::http::StatusCode::CONFLICT
        );
        assert_eq!(
            crate::api::status_for_error_code("NSO_DRY_RUN_CHANGED"),
            axum::http::StatusCode::CONFLICT
        );
    }

    #[test]
    fn mop_comment_is_unique_per_step() {
        assert_eq!(
            mop_comment(Some("CHG1"), "abcdef1234567", "0123456789ab"),
            "CHG1 [mop abcdef12/01234567]"
        );
        assert_eq!(mop_comment(None, "ab", "cd"), "[mop ab/cd]");
    }

    #[test]
    fn cli_rollback_is_found_by_comment() {
        let files = json!({"tailf-rollback:file": [
            {"fixed-number": 10, "comment": "CHG1 [mop a/b]"},
            {"fixed-number": 12, "comment": "other"},
            {"fixed-number": 11, "comment": "CHG1 [mop a/b]"}
        ]});
        assert_eq!(rollback_by_comment(&files, "CHG1 [mop a/b]"), Some(11));
        assert_eq!(rollback_by_comment(&files, "missing"), None);
    }

    #[test]
    fn output_text_lists_dry_run_devices() {
        let native = json!({"dry-run-result": {"native": {"device": [
            {"name": "pe1", "data": "interface x\n description y"},
            {"name": "pe2", "data": "hostname z"}
        ]}}});
        assert_eq!(output_text(&native), "=== pe1 ===\ninterface x\n description y\n\n=== pe2 ===\nhostname z");
        let cli = json!({"dry-run-result": {"cli": {"local-node": {"data": "+ a\n- b"}}}});
        assert_eq!(output_text(&cli), "=== NSO ===\n+ a\n- b");
        assert_eq!(output_text(&json!({"dry-run-result": {}})), "No changes");
        assert_eq!(output_text(&json!({"tailf-rollback:output": {"content": "# x\nfoo"}})), "# x\nfoo");
        assert_eq!(output_text(&json!({"a": 1})), "{\n  \"a\": 1\n}");
    }
}
