//! Optional features and their on/off switches.
//!
//! Everything outside the core (terminal, sessions, vault, settings) is a
//! feature that is off until the user turns it on in Settings → Features.
//! The switch values live in the `settings` table (`features.<id>`), are held
//! in memory in [`FeatureSet`], and are enforced here: the agent refuses the
//! routes of a feature that is off and does not run its background work.
//!
//! To add a feature: add a variant and its row in `Feature::ALL` / `id` /
//! `name`, assign its routes in `route_owner`, and mirror the id in
//! `frontend/src/features/registry.ts`.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, RwLock};

use axum::extract::{MatchedPath, Path, Request, State};
use axum::middleware::Next;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;
use serde_json::json;
use tokio::task::AbortHandle;

use crate::api::{ApiError, AppState};
use crate::providers::{DataProvider, ProviderError};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Feature {
    Ai,
    Enrichment,
    Integrations,
    Nso,
    CustomActions,
    Apis,
    Workspaces,
    Scripts,
    Topology,
    Mops,
    Docs,
    Recording,
    Sftp,
    Tunnels,
    Snippets,
    Scratchpad,
    Highlighting,
    ClipboardHistory,
    Layouts,
    RemoteAgents,
}

impl Feature {
    /// Every feature, in the order the Features page lists them.
    pub const ALL: [Feature; 20] = [
        Feature::Ai,
        Feature::Enrichment,
        Feature::Integrations,
        Feature::Nso,
        Feature::CustomActions,
        Feature::Apis,
        Feature::Workspaces,
        Feature::Scripts,
        Feature::Topology,
        Feature::Mops,
        Feature::Docs,
        Feature::Recording,
        Feature::Sftp,
        Feature::Tunnels,
        Feature::Snippets,
        Feature::Scratchpad,
        Feature::Highlighting,
        Feature::ClipboardHistory,
        Feature::Layouts,
        Feature::RemoteAgents,
    ];

    /// The stable id used in the setting key, the API and the frontend.
    pub fn id(self) -> &'static str {
        match self {
            Feature::Ai => "ai",
            Feature::Enrichment => "enrichment",
            Feature::Integrations => "integrations",
            Feature::Nso => "nso",
            Feature::CustomActions => "custom_actions",
            Feature::Apis => "apis",
            Feature::Workspaces => "workspaces",
            Feature::Scripts => "scripts",
            Feature::Topology => "topology",
            Feature::Mops => "mops",
            Feature::Docs => "docs",
            Feature::Recording => "recording",
            Feature::Sftp => "sftp",
            Feature::Tunnels => "tunnels",
            Feature::Snippets => "snippets",
            Feature::Scratchpad => "scratchpad",
            Feature::Highlighting => "highlighting",
            Feature::ClipboardHistory => "clipboard_history",
            Feature::Layouts => "layouts",
            Feature::RemoteAgents => "remote_agents",
        }
    }

    /// The name shown to the user.
    pub fn name(self) -> &'static str {
        match self {
            Feature::Ai => "AI",
            Feature::Enrichment => "Hover lookups",
            Feature::Integrations => "Integrations",
            Feature::Nso => "Cisco NSO",
            Feature::CustomActions => "Custom actions",
            Feature::Apis => "API client",
            Feature::Workspaces => "Workspaces",
            Feature::Scripts => "Python scripts",
            Feature::Topology => "Topology",
            Feature::Mops => "MOPs",
            Feature::Docs => "Documents",
            Feature::Recording => "Recording and logs",
            Feature::Sftp => "SFTP",
            Feature::Tunnels => "Tunnels",
            Feature::Snippets => "Snippets",
            Feature::Scratchpad => "Scratchpad",
            Feature::Highlighting => "Highlighting",
            Feature::ClipboardHistory => "Clipboard history",
            Feature::Layouts => "Layouts",
            Feature::RemoteAgents => "Remote agents",
        }
    }

    pub fn from_id(s: &str) -> Option<Feature> {
        Feature::ALL.into_iter().find(|f| f.id() == s)
    }

    /// The `settings` key holding this feature's switch.
    pub fn setting_key(self) -> String {
        format!("{}{}", SETTING_PREFIX, self.id())
    }
}

/// Prefix of the switch keys in the `settings` table. The generic settings
/// routes refuse these keys so a switch can only change through `/features`.
pub const SETTING_PREFIX: &str = "features.";

/// Which features are on. Reads are synchronous and cheap so any code path
/// (including the model-call wrapper) can check without awaiting.
#[derive(Debug, Default)]
pub struct FeatureSet {
    on: RwLock<HashSet<Feature>>,
}

impl FeatureSet {
    pub fn all_off() -> Self {
        Self::default()
    }

    #[cfg_attr(not(test), allow(dead_code))]
    pub fn all_on() -> Self {
        let s = Self::default();
        s.replace(&Feature::ALL);
        s
    }

    pub fn is_on(&self, f: Feature) -> bool {
        // A poisoned lock still holds a valid set; never fail open or panic.
        match self.on.read() {
            Ok(g) => g.contains(&f),
            Err(p) => p.into_inner().contains(&f),
        }
    }

    /// Make exactly these features on.
    pub fn replace(&self, on: &[Feature]) {
        let next: HashSet<Feature> = on.iter().copied().collect();
        match self.on.write() {
            Ok(mut g) => *g = next,
            Err(p) => *p.into_inner() = next,
        }
    }

    pub fn set(&self, f: Feature, enabled: bool) {
        let apply = |g: &mut HashSet<Feature>| {
            if enabled {
                g.insert(f);
            } else {
                g.remove(&f);
            }
        };
        match self.on.write() {
            Ok(mut g) => apply(&mut g),
            Err(p) => apply(&mut p.into_inner()),
        }
    }

    /// Every feature with its state, in `Feature::ALL` order.
    pub fn snapshot(&self) -> Vec<(Feature, bool)> {
        Feature::ALL.into_iter().map(|f| (f, self.is_on(f))).collect()
    }

    pub fn enabled(&self) -> Vec<Feature> {
        Feature::ALL.into_iter().filter(|f| self.is_on(*f)).collect()
    }
}

/// Read the switches from settings. Only a stored JSON `true` turns a
/// feature on; a missing, unreadable or non-boolean value is off.
pub async fn load(provider: &dyn DataProvider) -> FeatureSet {
    let set = FeatureSet::all_off();
    for f in Feature::ALL {
        if let Ok(serde_json::Value::Bool(true)) = provider.get_setting(&f.setting_key()).await {
            set.set(f, true);
        }
    }
    set
}

pub async fn persist(provider: &dyn DataProvider, f: Feature, on: bool) -> Result<(), ProviderError> {
    provider.set_setting(&f.setting_key(), serde_json::Value::Bool(on)).await
}

/// The answer for any route of a feature that is off.
pub fn disabled_error(f: Feature) -> Response {
    (
        StatusCode::FORBIDDEN,
        Json(json!({
            "error": format!("{} is turned off in Settings → Features", f.name()),
            "code": "FEATURE_DISABLED",
            "feature": f.id(),
        })),
    )
        .into_response()
}

/// Who a route belongs to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Owner {
    /// Always available.
    Core,
    /// Available only while this feature is on.
    Feature(Feature),
}

/// The owner of a route, by its matched pattern (`/api/sessions/:id`,
/// `/ws/terminal`, `/lsp/plugins`). This is the one place a route is assigned
/// to a feature. `None` means nobody assigned it: the gate refuses such a
/// route and a test fails, so a new route cannot ship unowned.
pub fn route_owner(matched_path: &str) -> Option<Owner> {
    use Feature as F;
    let segs: Vec<&str> = matched_path.split('/').filter(|s| !s.is_empty()).collect();
    let feature = |f: Feature| Some(Owner::Feature(f));
    match segs.as_slice() {
        ["ws", "terminal"] => Some(Owner::Core),
        ["ws", "topology-live"] => feature(F::Topology),
        ["ws", "tasks"] => feature(F::Ai),
        // Language servers back the workspace editors.
        ["lsp", ..] => feature(F::Workspaces),
        ["api", rest @ ..] => api_owner(rest),
        _ => None,
    }
}

fn api_owner(segs: &[&str]) -> Option<Owner> {
    use Feature as F;
    let feature = |f: Feature| Some(Owner::Feature(f));
    let (first, rest) = segs.split_first()?;
    match *first {
        // ── Core: terminal, sessions, vault, settings ──
        "health" | "info" | "features" | "settings" | "folders" | "groups" | "profiles" | "credentials"
        | "jump-hosts" | "host-keys" | "vault" | "mapped-keys" | "history" | "db" | "cert" | "dev" | "search"
        // Session notes, broadcast, the built-in lookups behind detected
        // addresses, and SNMP are each used by more than one feature and by
        // the terminal itself.
        | "context" | "bulk-command" | "lookup" | "snmp" => Some(Owner::Core),
        // A session's own record is core; what a feature hangs off it is not.
        "sessions" => match rest {
            [_, "snippets", ..] => feature(F::Snippets),
            [_, "highlight-rules", ..] => feature(F::Highlighting),
            [_, "nso-link"] => feature(F::Nso),
            [_, "device-memory", ..] => feature(F::Ai),
            _ => Some(Owner::Core),
        },
        // Local file access is shared by the terminal, scratchpad and
        // workspaces; running Python is the scripts feature.
        "local" => match rest {
            ["run-python"] => feature(F::Scripts),
            _ => Some(Owner::Core),
        },

        "ai" | "agent-chat" | "agent-chat-stream" | "agent-definitions" | "ai-conversations" | "tasks"
        | "task-approvals" | "task-interactions" | "mcp" | "quick-prompts" | "docs-kb" | "device-memory" => {
            feature(F::Ai)
        }
        "enrich" | "enrichment" | "enrichment-matchers" | "enrichment-sources" => feature(F::Enrichment),
        "netbox" | "netbox-sources" | "librenms" | "librenms-sources" | "netstacks-crawler"
        | "netstacks-crawler-sources" | "smtp" => feature(F::Integrations),
        "nso-sources" | "nso-links" => feature(F::Nso),
        "custom-commands" => feature(F::CustomActions),
        "api-resources" | "quick-actions" => feature(F::Apis),
        "workspace" => feature(F::Workspaces),
        "scripts" => feature(F::Scripts),
        "topologies" | "discovery" => feature(F::Topology),
        "changes" | "mop-executions" | "mop-templates" | "mop" | "snapshots" => feature(F::Mops),
        "docs" => feature(F::Docs),
        "recordings" | "terminals" | "logs" => feature(F::Recording),
        "sftp" => feature(F::Sftp),
        "tunnels" => feature(F::Tunnels),
        "snippets" => feature(F::Snippets),
        "highlight-rules" => feature(F::Highlighting),
        "clips" => feature(F::ClipboardHistory),
        "layouts" => feature(F::Layouts),
        "remote-agents" => feature(F::RemoteAgents),
        _ => None,
    }
}

/// Middleware: let a request through only if its route is core or belongs to
/// a feature that is on. Runs after authentication.
pub async fn feature_gate(
    State(state): State<Arc<AppState>>,
    matched: Option<MatchedPath>,
    req: Request,
    next: Next,
) -> Response {
    let pattern = matched.as_ref().map(|m| m.as_str().to_string()).unwrap_or_else(|| req.uri().path().to_string());
    gate(&state, &pattern, req, next).await
}

/// The same check for the `/lsp` routers, which are nested separately.
pub async fn lsp_feature_gate(State(state): State<Arc<AppState>>, req: Request, next: Next) -> Response {
    gate(&state, "/lsp", req, next).await
}

async fn gate(state: &AppState, pattern: &str, req: Request, next: Next) -> Response {
    match route_owner(pattern) {
        Some(Owner::Core) => next.run(req).await,
        Some(Owner::Feature(f)) if state.features.is_on(f) => next.run(req).await,
        Some(Owner::Feature(f)) => disabled_error(f),
        None => (
            StatusCode::FORBIDDEN,
            Json(json!({
                "error": format!("Route {} is not assigned to the core or to a feature", pattern),
                "code": "ROUTE_UNASSIGNED",
            })),
        )
            .into_response(),
    }
}

fn list_body(set: &FeatureSet) -> serde_json::Value {
    let features: Vec<serde_json::Value> = set
        .snapshot()
        .into_iter()
        .map(|(f, enabled)| json!({ "id": f.id(), "name": f.name(), "enabled": enabled }))
        .collect();
    json!({ "features": features })
}

/// `GET /api/features`
pub async fn list_features(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    Json(list_body(&state.features))
}

// ── Background work ──────────────────────────────────────────────────────────

/// Handles of the background work started for features that are on.
#[derive(Default)]
pub struct Background {
    tasks: Mutex<HashMap<Feature, Vec<AbortHandle>>>,
}

impl Background {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<Feature, Vec<AbortHandle>>> {
        self.tasks.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// Features whose background work has been started, in `Feature::ALL` order.
    #[cfg_attr(not(test), allow(dead_code))]
    pub fn running(&self) -> Vec<Feature> {
        let tasks = self.lock();
        Feature::ALL.into_iter().filter(|f| tasks.contains_key(f)).collect()
    }
}

/// Start the background work of every feature that is on. Called once at
/// startup; nothing optional runs for a feature that is off.
pub async fn start_enabled_background(state: &Arc<AppState>) {
    for f in state.features.enabled() {
        start_background(state, f).await;
    }
}

/// Start one feature's background work (a no-op for features that have none,
/// and when it is already running).
pub async fn start_background(state: &Arc<AppState>, f: Feature) {
    if state.background.lock().contains_key(&f) {
        return;
    }
    let handles: Vec<AbortHandle> = match f {
        // Probes each connected tunnel and reconnects dropped ones.
        Feature::Tunnels => {
            vec![state.tunnel_manager.start_health_monitor(state.tunnel_manager.clone()).abort_handle()]
        }
        // Refreshes the local OUI vendor table the hover lookups use.
        Feature::Enrichment => vec![crate::enrich::oui::spawn_refresh(state.provider.clone()).abort_handle()],
        // Connects the enabled MCP servers (child processes).
        Feature::Ai => vec![tokio::spawn(crate::mcp_autoconnect(state.clone())).abort_handle()],
        _ => return,
    };
    state.background.lock().insert(f, handles);
}

/// Stop everything a feature has running: its background tasks and whatever
/// its routes started.
pub async fn stop_background(state: &Arc<AppState>, f: Feature) {
    let handles = state.background.lock().remove(&f).unwrap_or_default();
    for h in handles {
        h.abort();
    }
    match f {
        Feature::Ai => {
            state.task_registry.cancel_all().await;
            state.mcp_client_manager.read().await.disconnect_all().await;
        }
        Feature::Tunnels => state.tunnel_manager.stop_all().await,
        Feature::Sftp => state.sftp_manager.close_all().await,
        Feature::RemoteAgents => {
            for id in state.remote_agent_manager.agent_ids().await {
                if let Err(e) = state.remote_agent_manager.stop(state, &id).await {
                    tracing::warn!(agent_id = %id, error = %e.error, "Could not stop remote agent");
                }
            }
        }
        _ => {}
    }
}

fn counted(n: usize, one: &str) -> Option<String> {
    match n {
        0 => None,
        1 => Some(format!("1 {}", one)),
        n => Some(format!("{} {}s", n, one)),
    }
}

/// What switching this feature off would interrupt, in words for the user.
pub async fn busy(state: &Arc<AppState>, f: Feature) -> Vec<String> {
    let mut items = Vec::new();
    match f {
        Feature::Ai => {
            items.extend(counted(state.task_registry.running_count().await, "AI task"));
            for name in state.mcp_client_manager.read().await.connected_names().await {
                items.push(format!("MCP server {}", name));
            }
        }
        Feature::Tunnels => items.extend(counted(state.tunnel_manager.get_all_states().await.len(), "open tunnel")),
        Feature::Sftp => items.extend(counted(state.sftp_manager.session_count().await, "SFTP connection")),
        Feature::RemoteAgents => {
            items.extend(counted(state.remote_agent_manager.agent_ids().await.len(), "remote agent"))
        }
        _ => {}
    }
    items
}

async fn mop_execution_in_progress(state: &AppState) -> bool {
    sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM mop_executions WHERE status IN ('running', 'paused')")
        .fetch_one(&state.pool)
        .await
        // If it cannot be checked, do not let the switch interrupt a run.
        .map(|n| n > 0)
        .unwrap_or(true)
}

fn refusal(status: StatusCode, body: serde_json::Value) -> Response {
    (status, Json(body)).into_response()
}

#[derive(Debug, Deserialize)]
pub struct PutFeature {
    pub enabled: bool,
    #[serde(default)]
    pub force: bool,
}

/// `PUT /api/features/:id` — turn one feature on or off (local agent only).
pub async fn put_feature(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<PutFeature>,
) -> Result<Response, ApiError> {
    let Some(feature) = Feature::from_id(&id) else {
        return Err(ApiError { error: format!("Unknown feature: {}", id), code: "NOT_FOUND".to_string() });
    };
    if state.remote_mode {
        return Ok(refusal(
            StatusCode::FORBIDDEN,
            json!({ "error": "A remote agent's features follow the app that deployed it", "code": "REMOTE_MANAGED" }),
        ));
    }
    if req.enabled {
        persist(state.provider.as_ref(), feature, true).await?;
        state.features.set(feature, true);
        start_background(&state, feature).await;
    } else {
        // An execution in progress is never interrupted, forced or not.
        if feature == Feature::Mops && mop_execution_in_progress(&state).await {
            return Ok(refusal(
                StatusCode::CONFLICT,
                json!({ "error": "A MOP execution is running. Finish or abort it first.", "code": "FEATURE_IN_USE" }),
            ));
        }
        let running = busy(&state, feature).await;
        if !running.is_empty() && !req.force {
            return Ok(refusal(
                StatusCode::CONFLICT,
                json!({
                    "error": format!("Turning off {} will stop work in progress", feature.name()),
                    "code": "FEATURE_BUSY",
                    "running": running,
                }),
            ));
        }
        // Off first, so nothing new starts while the running work is stopped.
        state.features.set(feature, false);
        persist(state.provider.as_ref(), feature, false).await?;
        stop_background(&state, feature).await;
    }
    let enabled = state.features.enabled();
    let pusher = state.clone();
    tokio::spawn(async move { pusher.remote_agent_manager.push_features(&enabled).await });
    Ok(Json(list_body(&state.features)).into_response())
}

#[derive(Debug, Deserialize)]
pub struct PutFeatureSet {
    pub enabled: Vec<String>,
}

/// `PUT /api/features` — replace the whole set. Accepted only by a remote
/// agent, which mirrors the switches of the app that deployed it and keeps
/// nothing across a restart. Unknown ids are ignored (a newer app may know
/// features this agent does not).
pub async fn put_feature_set(State(state): State<Arc<AppState>>, Json(req): Json<PutFeatureSet>) -> Response {
    if !state.remote_mode {
        return refusal(
            StatusCode::FORBIDDEN,
            json!({ "error": "Features are changed one at a time in Settings → Features", "code": "LOCAL_ONLY" }),
        );
    }
    let next: Vec<Feature> = req.enabled.iter().filter_map(|id| Feature::from_id(id)).collect();
    let before = state.features.enabled();
    state.features.replace(&next);
    for f in before.iter().filter(|f| !next.contains(f)) {
        stop_background(&state, *f).await;
    }
    for f in next.iter().filter(|f| !before.contains(f)) {
        start_background(&state, *f).await;
    }
    Json(list_body(&state.features)).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::providers::local::tests::setup_provider;

    #[test]
    fn ids_round_trip_and_are_the_twenty_in_order() {
        let ids: Vec<&str> = Feature::ALL.iter().map(|f| f.id()).collect();
        assert_eq!(
            ids,
            [
                "ai", "enrichment", "integrations", "nso", "custom_actions", "apis", "workspaces", "scripts",
                "topology", "mops", "docs", "recording", "sftp", "tunnels", "snippets", "scratchpad", "highlighting",
                "clipboard_history", "layouts", "remote_agents"
            ]
        );
        for f in Feature::ALL {
            assert_eq!(Feature::from_id(f.id()), Some(f));
        }
        assert_eq!(Feature::from_id("AI"), None);
    }

    #[test]
    fn a_new_set_is_all_off_and_replace_is_total() {
        let s = FeatureSet::all_off();
        assert!(Feature::ALL.iter().all(|f| !s.is_on(*f)));
        s.replace(&[Feature::Ai, Feature::Mops]);
        assert!(s.is_on(Feature::Ai) && s.is_on(Feature::Mops) && !s.is_on(Feature::Docs));
        s.replace(&[Feature::Docs]);
        assert!(!s.is_on(Feature::Ai) && s.is_on(Feature::Docs));
        assert!(Feature::ALL.iter().all(|f| FeatureSet::all_on().is_on(*f)));
    }

    #[test]
    fn owners_of_representative_routes() {
        use Feature as F;
        let own = |p: &str| route_owner(p);
        for core in ["/api/health", "/api/features/:id", "/api/sessions/:id", "/api/sessions/:id/export", "/ws/terminal",
            "/api/local/read-file", "/api/lookup/dns/:query", "/api/snmp/get", "/api/context/:id", "/api/search"] {
            assert_eq!(own(core), Some(Owner::Core), "{core}");
        }
        for (path, f) in [
            ("/api/ai/chat", F::Ai), ("/api/tasks/:id", F::Ai), ("/ws/tasks", F::Ai), ("/api/docs-kb/search", F::Ai),
            ("/api/sessions/:session_id/device-memory", F::Ai), ("/api/device-memory/entries/:id", F::Ai),
            ("/api/local/run-python", F::Scripts), ("/api/scripts/:id", F::Scripts),
            ("/api/mop-executions/:id/start", F::Mops), ("/api/mop/diff", F::Mops), ("/api/snapshots/:id", F::Mops),
            ("/api/terminals/:id/log/start", F::Recording), ("/api/logs/append", F::Recording),
            ("/api/netbox-sources", F::Integrations), ("/api/netstacks-crawler-sources/:id", F::Integrations),
            ("/api/sessions/:id/snippets", F::Snippets), ("/api/sessions/:session_id/snippets/:snippet_id", F::Snippets),
            ("/api/sessions/:session_id/highlight-rules/effective", F::Highlighting),
            ("/api/sessions/:id/nso-link", F::Nso), ("/api/nso-sources/:id/cli-dry-run", F::Nso),
            ("/api/workspace/git/status", F::Workspaces), ("/lsp/plugins", F::Workspaces),
            ("/ws/topology-live", F::Topology), ("/api/remote-agents/deploy", F::RemoteAgents),
            ("/api/custom-commands/:id", F::CustomActions), ("/api/quick-actions", F::Apis), ("/api/clips", F::ClipboardHistory),
        ] {
            assert_eq!(own(path), Some(Owner::Feature(f)), "{path}");
        }
        assert_eq!(own("/api/netboxy"), None, "a prefix must end at a path segment");
        assert_eq!(own("/api/brand-new"), None);
        assert_eq!(own("/elsewhere"), None);
    }

    #[tokio::test]
    async fn load_reads_only_true_booleans_and_persist_round_trips() {
        let p = setup_provider().await;
        p.set_setting("features.ai", json!(true)).await.unwrap();
        p.set_setting("features.docs", json!("yes")).await.unwrap();
        p.set_setting("features.mops", json!(false)).await.unwrap();
        let s = load(&p).await;
        assert_eq!(s.enabled(), vec![Feature::Ai]);
        persist(&p, Feature::Tunnels, true).await.unwrap();
        assert_eq!(load(&p).await.enabled(), vec![Feature::Ai, Feature::Tunnels]);
        persist(&p, Feature::Ai, false).await.unwrap();
        assert_eq!(load(&p).await.enabled(), vec![Feature::Tunnels]);
    }

    #[tokio::test]
    async fn disabled_error_is_a_403_naming_the_feature() {
        let res = disabled_error(Feature::CustomActions);
        assert_eq!(res.status(), StatusCode::FORBIDDEN);
        let bytes = axum::body::to_bytes(res.into_body(), 4096).await.unwrap();
        let body: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(body["code"], "FEATURE_DISABLED");
        assert_eq!(body["feature"], "custom_actions");
        assert_eq!(body["error"], "Custom actions is turned off in Settings → Features");
    }
}
