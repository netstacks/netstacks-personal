# NetStacks Terminal

NetStacks Terminal is a Tauri v2 desktop app for network engineers: a Rust agent
(`agent/`, Axum, bundled as the app's sidecar) and a React + Vite frontend with
the Tauri shell (`frontend/`, `frontend/src-tauri`).

@AGENTS.md

## This repository

- It is a read-only mirror, published automatically from NetStacks' development
  repository. Pull requests opened here are closed automatically; see
  `CONTRIBUTING.md` for how to send a fix.
- `AGENTS.md` is written for the development repository. A few paths it names
  (`docs/`, `.github/workflows/ci.yml`) are not part of this tree; everything
  under `agent/`, `frontend/`, `builds/` and `nix/` is.

## Build and run

The toolchain versions and Linux packages are listed under "Build from source"
in `README.md`.

```sh
# The local agent (HTTPS on the given port, self-signed certificate)
cd agent && cargo run -- --port 8080

# The frontend in a browser, against that agent
cd frontend && npm ci && npm run dev

# The desktop app (starts the agent itself)
cd frontend && npm run tauri:dev
```

A release build is described under "Build from source" in `README.md`.

## Check your work

```sh
cd agent && cargo test --bin netstacks-agent
cd frontend && npm run typecheck && npm run test && npm run lint
```

## Features

The app is a small core (terminal sessions, vault, settings) plus optional
features that are off by default; each is a switch on Settings → Features. The
rules, the registries and the steps to add a feature are in `AGENTS.md` under
"Features".
