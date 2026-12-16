//! Tests that drive the real router over a temporary database.

use std::sync::Arc;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use axum::Router;
use serde_json::{json, Value};
use tower::Service;

use crate::api::AppState;
use crate::features::{Feature, FeatureSet};
use crate::lsp::{LspHost, LspState};

pub(crate) const TEST_TOKEN: &str = "tttttttttttttttttttttttttttttttt";

async fn build(features: FeatureSet, remote_mode: bool) -> (Router, Arc<AppState>, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let pool = crate::db::init_db(&dir.path().join("test.db")).await.unwrap();
    let state = crate::build_app_state(pool.clone(), TEST_TOKEN.to_string(), remote_mode).await;
    state.features.replace(&features.enabled());
    let lsp_state = LspState {
        host: Arc::new(LspHost::new(pool.clone(), dir.path().to_path_buf())),
        auth_token: TEST_TOKEN.to_string(),
    };
    (crate::create_app(state.clone(), pool, lsp_state), state, dir)
}

/// The real app with exactly these features on.
pub(crate) async fn test_app(features: FeatureSet) -> (Router, Arc<AppState>, tempfile::TempDir) {
    build(features, false).await
}

/// The same, as an agent launched with `--remote`.
#[allow(dead_code)]
pub(crate) async fn test_app_remote(features: FeatureSet) -> (Router, Arc<AppState>, tempfile::TempDir) {
    build(features, true).await
}

/// One authenticated request; the body is parsed as JSON (Null if it is not).
pub(crate) async fn call(app: &Router, method: &str, path: &str, body: Option<Value>) -> (StatusCode, Value) {
    let mut req = Request::builder()
        .method(method)
        .uri(path)
        .header("authorization", format!("Bearer {}", TEST_TOKEN));
    let body = match body {
        Some(v) => {
            req = req.header("content-type", "application/json");
            Body::from(v.to_string())
        }
        None => Body::empty(),
    };
    let res = app.clone().call(req.body(body).unwrap()).await.unwrap();
    let status = res.status();
    let bytes = axum::body::to_bytes(res.into_body(), 8 * 1024 * 1024).await.unwrap();
    (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
}

#[tokio::test]
async fn the_app_builds_over_a_temp_database_and_answers_health_and_features() {
    let (app, _state, _dir) = test_app(FeatureSet::all_off()).await;
    assert_eq!(call(&app, "GET", "/api/health", None).await.0, StatusCode::OK);
    let (status, body) = call(&app, "GET", "/api/features", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["features"].as_array().unwrap().len(), 20);
    assert_eq!(body["features"][0]["id"], "ai");
    assert_eq!(body["features"][0]["enabled"], false);
    let (_, body) = call(&app, "PUT", "/api/features/ai", Some(json!({"enabled": true}))).await;
    assert_eq!(body["features"][0]["enabled"], true);
    assert_eq!(
        call(&app, "PUT", "/api/features/nope", Some(json!({"enabled": true}))).await.0,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn a_switch_survives_a_restart_and_cannot_be_set_as_a_plain_setting() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("test.db");
    {
        let pool = crate::db::init_db(&db).await.unwrap();
        let state = crate::build_app_state(pool.clone(), TEST_TOKEN.to_string(), false).await;
        let lsp = LspState { host: Arc::new(LspHost::new(pool.clone(), dir.path().to_path_buf())), auth_token: TEST_TOKEN.to_string() };
        let app = crate::create_app(state, pool, lsp);
        call(&app, "PUT", "/api/features/docs", Some(json!({"enabled": true}))).await;
        // The generic settings route must not be a second way to flip a switch.
        let (status, _) = call(&app, "PUT", "/api/settings/features.ai", Some(json!(true))).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(call(&app, "DELETE", "/api/settings/features.docs", None).await.0, StatusCode::BAD_REQUEST);
    }
    let pool = crate::db::init_db(&db).await.unwrap();
    let state = crate::build_app_state(pool, TEST_TOKEN.to_string(), false).await;
    assert_eq!(state.features.enabled(), vec![Feature::Docs]);
}

fn concrete(pattern: &str) -> String {
    pattern.split('/').map(|seg| if seg.starts_with(':') || seg.starts_with('*') { "x" } else { seg }).collect::<Vec<_>>().join("/").trim_end_matches('/').to_string()
}

#[tokio::test]
async fn every_registered_route_has_an_owner() {
    let (_app, _state, _dir) = test_app(FeatureSet::all_off()).await;
    let routes = crate::tracked_router::get_global_routes();
    assert!(routes.len() > 300, "route capture is empty: {}", routes.len());
    let unowned: Vec<String> =
        routes.into_iter().filter(|r| crate::features::route_owner(&r.path).is_none()).map(|r| r.path).collect();
    assert!(unowned.is_empty(), "routes with no owner: {unowned:?}");
}

#[tokio::test]
async fn with_everything_off_every_feature_route_is_refused() {
    use crate::features::Owner;
    let (app, _state, _dir) = test_app(FeatureSet::all_off()).await;
    let mut refused = 0;
    for r in crate::tracked_router::get_global_routes() {
        let Some(Owner::Feature(f)) = crate::features::route_owner(&r.path) else { continue };
        let path = concrete(&r.path);
        for m in &r.methods {
            let (status, body) = call(&app, m, &path, None).await;
            assert_eq!(status, StatusCode::FORBIDDEN, "{m} {path}");
            assert_eq!(body["code"], "FEATURE_DISABLED", "{m} {path}");
            assert_eq!(body["feature"], f.id(), "{m} {path}");
            refused += 1;
        }
    }
    assert!(refused > 250, "only {refused} feature routes were exercised");
    // LSP routes are not in the tracked list.
    let (status, body) = call(&app, "GET", "/lsp/plugins", None).await;
    assert_eq!((status, body["feature"].as_str()), (StatusCode::FORBIDDEN, Some("workspaces")));
    let (status, body) = call(&app, "GET", "/lsp/ws/x", None).await;
    assert_eq!((status, body["feature"].as_str()), (StatusCode::FORBIDDEN, Some("workspaces")));
}

#[tokio::test]
async fn with_everything_off_core_routes_still_answer() {
    let (app, _state, _dir) = test_app(FeatureSet::all_off()).await;
    for path in ["/api/health", "/api/info", "/api/features", "/api/sessions", "/api/folders", "/api/profiles",
        "/api/jump-hosts", "/api/host-keys", "/api/mapped-keys", "/api/history", "/api/settings/theme", "/api/vault/status"] {
        let (status, body) = call(&app, "GET", path, None).await;
        assert_eq!(status, StatusCode::OK, "{path}: {body}");
    }
}

#[tokio::test]
async fn the_gate_runs_after_authentication() {
    let (app, _state, _dir) = test_app(FeatureSet::all_off()).await;
    let req = Request::builder().method("GET").uri("/api/snippets").body(Body::empty()).unwrap();
    let res = app.clone().call(req).await.unwrap();
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn switching_a_feature_on_opens_its_routes_at_once() {
    let (app, _state, _dir) = test_app(FeatureSet::all_off()).await;
    assert_eq!(call(&app, "GET", "/api/snippets", None).await.0, StatusCode::FORBIDDEN);
    call(&app, "PUT", "/api/features/snippets", Some(json!({"enabled": true}))).await;
    assert_eq!(call(&app, "GET", "/api/snippets", None).await.0, StatusCode::OK);
    assert_eq!(call(&app, "GET", "/api/layouts", None).await.0, StatusCode::FORBIDDEN);
    call(&app, "PUT", "/api/features/snippets", Some(json!({"enabled": false}))).await;
    assert_eq!(call(&app, "GET", "/api/snippets", None).await.0, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn with_ai_off_no_task_starts() {
    use crate::tasks::ExecutorError;
    let (_app, state, _dir) = test_app(FeatureSet::all_off()).await;
    let res = state.task_executor.spawn_task("any-task".to_string()).await;
    assert!(matches!(res, Err(ExecutorError::AiDisabled)), "{res:?}");
    assert_eq!(state.task_registry.running_and_queued().await, (0, 0));
}

#[tokio::test]
async fn the_mop_test_terminal_route_does_not_need_ai() {
    let only_mops = FeatureSet::all_off();
    only_mops.replace(&[Feature::Mops]);
    let (app, _state, _dir) = test_app(only_mops).await;
    let read_only = json!({"session_id": "missing", "command": "show version"});
    let (status, body) = call(&app, "POST", "/api/mop/test-command", Some(read_only.clone())).await;
    assert_ne!(status, StatusCode::FORBIDDEN, "{body}");
    assert_eq!(body["code"], "NOT_FOUND", "an unknown session is the handler's own answer: {body}");
    // The AI tool route stays shut.
    let (status, body) = call(&app, "POST", "/api/ai/ssh-execute", Some(read_only)).await;
    assert_eq!((status, body["feature"].as_str()), (StatusCode::FORBIDDEN, Some("ai")));
    // The same read-only filter applies before any device contact.
    let change = json!({"session_id": "missing", "command": "configure terminal"});
    let (mop_status, mop_body) = call(&app, "POST", "/api/mop/test-command", Some(change)).await;
    assert_eq!(mop_status, StatusCode::BAD_REQUEST, "{mop_body}");
    assert_eq!(mop_body["code"], "VALIDATION", "the filter runs before the session lookup");
    assert!(mop_body["error"].as_str().unwrap().contains("read-only filter"), "{mop_body}");
}

#[tokio::test]
async fn with_ai_off_a_chat_request_never_reaches_a_handler() {
    let (app, _state, _dir) = test_app(FeatureSet::all_off()).await;
    for path in ["/api/ai/chat", "/api/ai/agent-chat", "/api/ai/agent-chat-stream", "/api/tasks", "/api/agent-definitions/x/run"] {
        let (status, body) = call(&app, "POST", path, Some(json!({}))).await;
        assert_eq!((status, body["code"].as_str()), (StatusCode::FORBIDDEN, Some("FEATURE_DISABLED")), "{path}");
    }
}

fn only(on: &[Feature]) -> FeatureSet {
    let s = FeatureSet::all_off();
    s.replace(on);
    s
}

/// An enabled stdio MCP server whose "server" just creates a marker file, so
/// a test can tell whether the agent launched it.
async fn add_marker_mcp_server(state: &AppState, marker: &std::path::Path) {
    sqlx::query(
        "INSERT INTO mcp_servers (id, name, transport_type, command, args, url, auth_type, auth_token, auth_token_encrypted, server_type, enabled) VALUES ('m1', 'marker', 'stdio', '/bin/sh', ?, NULL, 'none', NULL, NULL, 'custom', 1)",
    )
    .bind(json!(["-c", format!("touch '{}'", marker.display())]).to_string())
    .execute(&state.pool)
    .await
    .unwrap();
}

async fn wait_for(path: &std::path::Path, ms: u64) -> bool {
    for _ in 0..(ms / 20) {
        if path.exists() {
            return true;
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    path.exists()
}

#[tokio::test]
async fn nothing_optional_runs_at_startup_when_everything_is_off() {
    let (_app, state, dir) = test_app(FeatureSet::all_off()).await;
    let marker = dir.path().join("mcp-launched");
    add_marker_mcp_server(&state, &marker).await;
    crate::features::start_enabled_background(&state).await;
    assert!(!wait_for(&marker, 600).await, "an MCP server process was launched with AI off");
    assert!(state.background.running().is_empty(), "{:?}", state.background.running());
}

#[tokio::test]
async fn with_ai_on_startup_launches_enabled_mcp_servers_and_switching_off_stops_the_work() {
    let (app, state, dir) = test_app(only(&[Feature::Ai, Feature::Tunnels])).await;
    let marker = dir.path().join("mcp-launched");
    add_marker_mcp_server(&state, &marker).await;
    crate::features::start_enabled_background(&state).await;
    assert!(wait_for(&marker, 5000).await, "the enabled MCP server was not launched with AI on");
    assert_eq!(state.background.running(), vec![Feature::Ai, Feature::Tunnels]);
    let (status, _) = call(&app, "PUT", "/api/features/tunnels", Some(json!({"enabled": false}))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(state.background.running(), vec![Feature::Ai]);
    // Turning a feature on while running starts its work without a restart.
    call(&app, "PUT", "/api/features/tunnels", Some(json!({"enabled": true}))).await;
    assert_eq!(state.background.running(), vec![Feature::Ai, Feature::Tunnels]);
    // AI off stops its work and leaves no MCP server connected.
    let (status, _) = call(&app, "PUT", "/api/features/ai", Some(json!({"enabled": false, "force": true}))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(state.background.running(), vec![Feature::Tunnels]);
    assert!(state.mcp_client_manager.read().await.connected_names().await.is_empty());
}

#[tokio::test]
async fn switching_ai_off_needs_force_while_a_task_is_running() {
    let (app, state, _dir) = test_app(only(&[Feature::Ai])).await;
    let token = tokio_util::sync::CancellationToken::new();
    let waiter = token.clone();
    let handle = tokio::spawn(async move { waiter.cancelled().await });
    state.task_registry.register("task-1".to_string(), token.clone(), handle).await;

    let (status, body) = call(&app, "PUT", "/api/features/ai", Some(json!({"enabled": false}))).await;
    assert_eq!(status, StatusCode::CONFLICT, "{body}");
    assert_eq!(body["code"], "FEATURE_BUSY");
    assert_eq!(body["running"], json!(["1 AI task"]));
    assert!(state.features.is_on(Feature::Ai) && !token.is_cancelled());

    let (status, body) = call(&app, "PUT", "/api/features/ai", Some(json!({"enabled": false, "force": true}))).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(!state.features.is_on(Feature::Ai));
    assert!(token.is_cancelled(), "the running task was not cancelled");
}

#[tokio::test]
async fn mops_cannot_be_switched_off_during_an_execution() {
    let (app, state, _dir) = test_app(only(&[Feature::Mops])).await;
    sqlx::query("INSERT INTO mop_executions (id, name, status, created_by) VALUES ('e1', 'night change', 'running', 'test')")
        .execute(&state.pool)
        .await
        .unwrap();
    let (status, body) = call(&app, "PUT", "/api/features/mops", Some(json!({"enabled": false, "force": true}))).await;
    assert_eq!(status, StatusCode::CONFLICT, "{body}");
    assert_eq!(body["code"], "FEATURE_IN_USE");
    assert_eq!(body["error"], "A MOP execution is running. Finish or abort it first.");
    assert!(state.features.is_on(Feature::Mops));

    sqlx::query("UPDATE mop_executions SET status = 'paused'").execute(&state.pool).await.unwrap();
    assert_eq!(call(&app, "PUT", "/api/features/mops", Some(json!({"enabled": false}))).await.0, StatusCode::CONFLICT);

    sqlx::query("UPDATE mop_executions SET status = 'complete'").execute(&state.pool).await.unwrap();
    assert_eq!(call(&app, "PUT", "/api/features/mops", Some(json!({"enabled": false}))).await.0, StatusCode::OK);
    assert!(!state.features.is_on(Feature::Mops));
}

#[tokio::test]
async fn a_remote_agent_takes_its_set_only_from_the_bulk_put() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("test.db");
    {
        // A switch saved in this database must not turn anything on remotely.
        let pool = crate::db::init_db(&db).await.unwrap();
        let state = crate::build_app_state(pool, TEST_TOKEN.to_string(), false).await;
        crate::features::persist(state.provider.as_ref(), Feature::Docs, true).await.unwrap();
    }
    let open = |db: std::path::PathBuf, data: std::path::PathBuf| async move {
        let pool = crate::db::init_db(&db).await.unwrap();
        let state = crate::build_app_state(pool.clone(), TEST_TOKEN.to_string(), true).await;
        let lsp = LspState { host: Arc::new(LspHost::new(pool.clone(), data)), auth_token: TEST_TOKEN.to_string() };
        (crate::create_app(state.clone(), pool, lsp), state)
    };
    let (app, state) = open(db.clone(), dir.path().to_path_buf()).await;
    assert!(state.features.enabled().is_empty(), "a remote agent starts with everything off");

    let (status, body) = call(&app, "PUT", "/api/features/ai", Some(json!({"enabled": true}))).await;
    assert_eq!((status, body["code"].as_str()), (StatusCode::FORBIDDEN, Some("REMOTE_MANAGED")));
    assert_eq!(call(&app, "GET", "/api/snippets", None).await.0, StatusCode::FORBIDDEN);

    let (status, body) = call(&app, "PUT", "/api/features", Some(json!({"enabled": ["snippets", "not-a-feature"]}))).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(state.features.enabled(), vec![Feature::Snippets]);
    assert_eq!(call(&app, "GET", "/api/snippets", None).await.0, StatusCode::OK);

    drop(app);
    let (_app, state) = open(db, dir.path().to_path_buf()).await;
    assert!(state.features.enabled().is_empty(), "the pushed set is not kept across a restart");
}

#[tokio::test]
async fn the_bulk_put_is_refused_on_a_local_agent() {
    let (app, state, _dir) = test_app(FeatureSet::all_off()).await;
    let (status, body) = call(&app, "PUT", "/api/features", Some(json!({"enabled": ["ai"]}))).await;
    assert_eq!((status, body["code"].as_str()), (StatusCode::FORBIDDEN, Some("LOCAL_ONLY")), "{body}");
    assert!(!state.features.is_on(Feature::Ai));
}
