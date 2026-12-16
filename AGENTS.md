# NetStacks Terminal — Agent Instructions

NetStacks is a Tauri v2 desktop app for network engineers (SSH/Telnet/SFTP, AI assistant, SNMP, topology viz). Two-process architecture: **Rust Agent** (Axum backend, `agent/`) and **React Frontend** (Vite + Tauri shell, `frontend/`).

## Cursor Cloud specific instructions

### System dependencies (Linux, pre-installed in VM)

The Tauri build requires: `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `libssl-dev`, `librsvg2-dev`, `libayatana-appindicator3-dev`, `patchelf`, `build-essential`. These are installed via the VM setup and must not be removed.

### Rust toolchain

Rust 1.85+ is required (crate `block-buffer` uses `edition2024`). The VM has `rustup` with stable defaulted to 1.95+. If builds fail with `feature edition2024 is required`, run `rustup update stable && rustup default stable`.

### Running services for development

| Service | Command | Port | Notes |
|---|---|---|---|
| Rust Agent | `cd agent && cargo run -- --port 8080` | 8080 (HTTPS, self-signed) | Always uses TLS; pass `--port` to set a fixed port (default: ephemeral) |
| Vite Dev Server | `cd frontend && npm run dev` | 5173 | Serves React frontend with HMR |
| Tauri Desktop | `cd frontend && npm run tauri:dev` | — | Spawns agent sidecar + WebView window (requires display) |

In Cloud Agent VMs (headless), use the **Agent + Vite** combination. The Tauri desktop mode requires a display server and is not available in headless VMs.

The frontend in browser-only mode (`npm run dev`) connects directly to `https://127.0.0.1:<port>` — it does **not** route through the Vite proxy for API calls. A "Backend connection error" in the browser is expected because the self-signed TLS cert is not trusted and the Tauri auth token is absent. This does not affect the agent API or the build process.

### Key commands

| Task | Command | Working dir |
|---|---|---|
| Install frontend deps | `npm install` | `frontend/` |
| Lint (frontend) | `npm run lint` | `frontend/` |
| Typecheck (frontend) | `npm run typecheck` | `frontend/` |
| Unit tests (frontend) | `npm run test` | `frontend/` |
| Pact tests (frontend) | `npm run test:pact` | `frontend/` |
| Build agent | `cargo build` | `agent/` |
| Test agent | `cargo test` | `agent/` |
| Format agent | `cargo fmt` | `agent/` |

### Gate status

All gates are expected to be green; `.github/workflows/ci.yml` runs them on every pull request and push to main.

- `npm run typecheck`, `npm run test`, `npm run test:pact`: clean.
- `npm run lint`: 0 errors. Several hundred warnings remain (React-compiler advisory rules, `no-explicit-any`); see `docs/lint-debt.md`.
- `cargo clippy --bin netstacks-agent -- -D warnings` and `cargo test`: clean.
- If `cargo` reports that rustup has no default toolchain, name one: `cargo +1.95 test` (or any installed 1.85+).

### Database

SQLite is embedded — no external DB server needed. The agent auto-creates and migrates `netstacks.db` at startup in the platform's app-data directory.

### External dependency

The `netstacks-credential-vault` crate is fetched from `github.com/netstacks/netstacks-crypto.git` (tag `v0.1.0`) during `cargo build`. First builds require network access.

## Features (Settings → Features)

The app is a small core plus optional features that are **off by default**. Each optional feature has one switch on the Features page; turning it on or off takes effect without a restart.

- **Core (always on, no switch):** terminal sessions (SSH/Telnet/local shell), folders, profiles, credentials and the vault, jump hosts, host keys, mapped keys, history, settings, search, SNMP lookups.
- **Optional (20 switches):** everything else: AI, MOPs, topology, documents, API client, workspaces, Python scripts, NSO, integrations, SFTP, tunnels, snippets, custom actions, highlighting, enrichment, recording, layouts, remote agents, clipboard history, scratchpad.
- **Enterprise mode is unchanged:** the Controller's capabilities decide what a user sees; the local switches are ignored there. The frontend's `featureOn(id, enterpriseCapability?)` returns the Controller capability in enterprise mode.

Where it lives:

| What | Where |
|------|-------|
| Agent registry, storage (`features.<id>` settings), route gate, background start/stop, `/api/features` | `agent/src/features.rs` |
| Which feature owns each route (`route_owner`); an unassigned route answers 403 `ROUTE_UNASSIGNED` | `agent/src/features.rs` |
| Frontend registry (ids, names, descriptions) | `frontend/src/features/registry.ts` |
| Frontend checks (`featureOn`, `useFeature`, `useFeatures`, `localFeatureOn`) | `frontend/src/features/store.ts` |
| Tabs and sidebar views per feature | `frontend/src/features/tabFeatures.ts` |
| Commands, menu items and shortcuts per feature | `frontend/src/commands/commandFeatures.ts` |
| Settings tabs per feature | `frontend/src/lib/settingsTabs.ts` |
| Terminal menu groups and background lookups | `frontend/src/components/terminalMenuFeatures.ts` |
| AI agent tool families per feature | `frontend/src/lib/agentToolFeatures.ts` |

Rules:

- A feature that is off is **refused by the agent** (403 `{code: "FEATURE_DISABLED", feature}`), runs no background work, and has no UI: no sidebar entry, tab, settings tab, command, menu item, shortcut or status-bar item. Hiding the UI is not enough on its own; the agent gate is the guarantee.
- **AI off means no model call can happen.** Every model call goes through `SanitizingProvider` (`agent/src/ai/sanitizer.rs`), which checks the `ai` switch first; providers cannot be constructed outside `agent/src/ai`. Do not add a second path to a provider.
- Never ask a feature's routes when it is off. `frontend/src/__tests__/AppShell.features.test.tsx` renders the app with every feature off and fails on any such request.
- A remote agent takes its switches from the local app (pushed on deploy and on every change); it has no Features page of its own.

To add a feature:

1. Add the id to both registries (`agent/src/features.rs` `Feature`, `frontend/src/features/registry.ts` `FEATURES`).
2. Add its routes to `route_owner`, and its background work (if any) to `start_background` / `stop_background`.
3. Tag its tab types and sidebar view (`tabFeatures.ts`), commands and menu ids (`commandFeatures.ts`), settings tab (`settingsTabs.ts`), and status-bar items.
4. Add its request prefixes and surfaces to the tables in `AppShell.features.test.tsx`; the all-off and one-feature-on cases must pass.

