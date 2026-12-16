//! NSO's own CLI (ncs_cli over SSH) for MOP device-config steps: RESTCONF
//! cannot load CLI text, so `load merge terminal` + `commit dry-run` it is.

use std::time::Duration;

use crate::api::{ApiError, AppState};
use crate::models::{AuthType, NsoSource};
use crate::ssh::{strip_ansi, ShellOptions, SshAuth, SshConfig, SshSession};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CliStyle {
    /// Cisco-style (`admin@ncs# `).
    C,
    /// Juniper-style (`admin@ncs> `); switched to C before anything else.
    J,
}

fn clean(s: &str) -> String {
    strip_ansi(s).replace('\r', "")
}

/// The prompt at the end of what NSO printed, if it is waiting for input.
pub fn prompt_style(tail: &str) -> Option<CliStyle> {
    let text = clean(tail);
    let last = text.rsplit('\n').next().unwrap_or("");
    let line = last.trim();
    if line.is_empty() || line.chars().any(char::is_whitespace) {
        return None;
    }
    match line.chars().last() {
        Some('#') => Some(CliStyle::C),
        Some('>') | Some('%') => Some(CliStyle::J),
        _ => None,
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum CliMode {
    /// Load, dry-run, revert: nothing is committed.
    DryRun { format: String },
    /// Load, dry-run, compare with what was approved, then commit.
    Commit {
        label: Option<String>,
        comment: String,
        queue: Option<String>,
        dry_run_format: String,
        expected_dry_run: String,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub enum CliAction {
    /// A command line; waits for the prompt (except `load merge terminal`).
    Line(String),
    /// Body for `load merge terminal`.
    Text(String),
    /// End the load (Ctrl-D); waits for the prompt.
    CtrlD,
    /// Refuse to go on when the dry-run differs from the approved one.
    CompareDryRun,
}

#[derive(Debug, Clone, PartialEq)]
pub enum CliOutcome {
    DryRun(String),
    Committed { output: String },
    /// The dry-run no longer matches the approved one; nothing was committed.
    Changed(String),
    Failed(String),
}

fn quote(s: &str) -> String {
    format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""))
}

/// The command sequence for one step.
pub fn script(text: &str, mode: &CliMode) -> Vec<CliAction> {
    let format = match mode {
        CliMode::DryRun { format } => format,
        CliMode::Commit { dry_run_format, .. } => dry_run_format,
    };
    let mut out = vec![
        CliAction::Line("screen-length 0".into()),
        CliAction::Line("config".into()),
        CliAction::Line("load merge terminal".into()),
        CliAction::Text(format!("{}\n", text.trim_end_matches('\n'))),
        CliAction::CtrlD,
        CliAction::Line(format!("commit dry-run outformat {}", format)),
    ];
    match mode {
        CliMode::DryRun { .. } => {
            out.push(CliAction::Line("revert no-confirm".into()));
        }
        CliMode::Commit {
            label,
            comment,
            queue,
            ..
        } => {
            out.push(CliAction::CompareDryRun);
            let mut cmd = String::from("commit");
            if let Some(l) = label.as_deref().map(str::trim).filter(|l| !l.is_empty()) {
                cmd.push_str(&format!(" label {}", quote(l)));
            }
            cmd.push_str(&format!(" comment {}", quote(comment)));
            if let Some(q) = queue.as_deref().map(str::trim).filter(|q| !q.is_empty() && *q != "none") {
                cmd.push_str(&format!(" commit-queue {}", q));
            }
            out.push(CliAction::Line(cmd));
        }
    }
    out.push(CliAction::Line("exit".into()));
    out
}

/// What `commit dry-run` printed: after its echo, before the next prompt.
pub fn dry_run_section(transcript: &str) -> String {
    let text = clean(transcript);
    let lines: Vec<&str> = text.split('\n').collect();
    let Some(start) = lines.iter().position(|l| l.contains("commit dry-run")) else {
        return String::new();
    };
    let mut body: Vec<&str> = lines[start + 1..].to_vec();
    if let Some(last) = body.last() {
        if prompt_style(last).is_some() || last.trim().is_empty() {
            body.pop();
        }
    }
    body.join("\n").trim_matches('\n').trim_end().to_string()
}

fn error_lines(transcript: &str) -> Option<String> {
    let text = clean(transcript);
    let errs: Vec<&str> = text
        .lines()
        .map(str::trim)
        .filter(|l| {
            let lower = l.to_ascii_lowercase();
            lower.starts_with("error") || lower.starts_with("aborted") || lower.starts_with("syntax error")
        })
        .collect();
    if errs.is_empty() {
        None
    } else {
        Some(errs.join("\n"))
    }
}

/// NSO's complaint about the loaded text, if any.
pub fn load_error(transcript: &str) -> Option<String> {
    error_lines(transcript)
}

/// A byte stream to NSO's CLI (the SSH shell, or a test double).
#[async_trait::async_trait]
pub trait CliChannel: Send + Sync {
    async fn send(&self, data: &[u8]) -> Result<(), String>;
    /// `None` when the session closed.
    async fn recv(&self) -> Result<Option<Vec<u8>>, String>;
}

#[async_trait::async_trait]
impl CliChannel for SshSession {
    async fn send(&self, data: &[u8]) -> Result<(), String> {
        SshSession::send(self, data).await.map_err(|e| e.to_string())
    }
    async fn recv(&self) -> Result<Option<Vec<u8>>, String> {
        SshSession::recv(self).await.map_err(|e| e.to_string())
    }
}

async fn read_until_prompt(ch: &dyn CliChannel, timeout: Duration) -> Result<String, String> {
    let deadline = tokio::time::Instant::now() + timeout;
    let mut acc = String::new();
    loop {
        let left = deadline.saturating_duration_since(tokio::time::Instant::now());
        match tokio::time::timeout(left, ch.recv()).await {
            Err(_) => return Err(format!("NSO's CLI did not answer within {}s", timeout.as_secs())),
            Ok(Err(e)) => return Err(e),
            Ok(Ok(None)) => return Err("NSO's CLI closed the session".to_string()),
            Ok(Ok(Some(bytes))) => {
                acc.push_str(&String::from_utf8_lossy(&bytes));
                if prompt_style(&acc).is_some() {
                    return Ok(acc);
                }
            }
        }
    }
}

async fn line(ch: &dyn CliChannel, l: &str, timeout: Duration) -> Result<String, String> {
    ch.send(format!("{}\n", l).as_bytes()).await?;
    read_until_prompt(ch, timeout).await
}

/// Leave config mode without committing anything.
async fn abandon(ch: &dyn CliChannel, timeout: Duration) {
    let _ = line(ch, "revert no-confirm", timeout).await;
    let _ = line(ch, "exit", timeout).await;
}

fn same_dry_run(a: &str, b: &str) -> bool {
    let norm = |s: &str| s.trim().lines().map(str::trim_end).collect::<Vec<_>>().join("\n");
    norm(a) == norm(b)
}

/// Run one step's script over an open CLI session.
pub async fn drive(ch: &dyn CliChannel, text: &str, mode: &CliMode, timeout: Duration) -> CliOutcome {
    match drive_inner(ch, text, mode, timeout).await {
        Ok(o) => o,
        Err(e) => CliOutcome::Failed(e),
    }
}

async fn drive_inner(ch: &dyn CliChannel, text: &str, mode: &CliMode, timeout: Duration) -> Result<CliOutcome, String> {
    let banner = read_until_prompt(ch, timeout).await?;
    if prompt_style(&banner) == Some(CliStyle::J) {
        line(ch, "switch cli", timeout).await?;
    }
    let mut dry = String::new();
    for action in script(text, mode) {
        match action {
            CliAction::Line(l) if l == "load merge terminal" => {
                ch.send(format!("{}\n", l).as_bytes()).await?;
            }
            CliAction::Line(l) => {
                let seg = line(ch, &l, timeout).await?;
                if l.starts_with("commit dry-run") {
                    if let Some(e) = error_lines(&seg) {
                        abandon(ch, timeout).await;
                        return Ok(CliOutcome::Failed(e));
                    }
                    dry = dry_run_section(&seg);
                } else if l.starts_with("commit ") {
                    let cleaned = clean(&seg);
                    if !(cleaned.contains("Commit complete") || cleaned.contains("No modifications to commit")) {
                        let e = error_lines(&seg).unwrap_or_else(|| "NSO did not confirm the commit".to_string());
                        abandon(ch, timeout).await;
                        return Ok(CliOutcome::Failed(e));
                    }
                }
            }
            CliAction::Text(t) => ch.send(t.as_bytes()).await?,
            CliAction::CtrlD => {
                ch.send(b"\x04").await?;
                let seg = read_until_prompt(ch, timeout).await?;
                if let Some(e) = load_error(&seg) {
                    abandon(ch, timeout).await;
                    return Ok(CliOutcome::Failed(e));
                }
            }
            CliAction::CompareDryRun => {
                if let CliMode::Commit { expected_dry_run, .. } = mode {
                    if !same_dry_run(&dry, expected_dry_run) {
                        abandon(ch, timeout).await;
                        return Ok(CliOutcome::Changed(dry));
                    }
                }
            }
        }
    }
    Ok(match mode {
        CliMode::DryRun { .. } => CliOutcome::DryRun(dry),
        CliMode::Commit { .. } => CliOutcome::Committed { output: dry },
    })
}

/// Host of an http(s) base URL.
fn url_host(base_url: &str) -> Option<String> {
    reqwest::Url::parse(base_url.trim()).ok()?.host_str().map(String::from)
}

/// Log in to the NSO server's CLI and run the step.
pub async fn run(state: &AppState, source: &NsoSource, text: &str, mode: CliMode) -> Result<CliOutcome, ApiError> {
    let Some(profile_id) = source.cli_profile_id.as_deref().filter(|p| !p.is_empty()) else {
        return Ok(CliOutcome::Failed(format!(
            "Set a CLI login for {} in Settings → NSO",
            source.name
        )));
    };
    let profile = state.provider.get_profile(profile_id).await?;
    let credential = state.provider.get_profile_credential(profile_id).await?;
    let auth = match profile.auth_type {
        AuthType::Password => match credential.as_ref().and_then(|c| c.password.clone()) {
            Some(p) => SshAuth::Password(p),
            None => {
                return Ok(CliOutcome::Failed(format!(
                    "The CLI login '{}' for {} has no saved password. A MOP run can't stop to ask for one: save the password on that profile.",
                    profile.name, source.name
                )))
            }
        },
        AuthType::Key => match profile.key_path.clone() {
            Some(path) => SshAuth::KeyFile {
                path,
                passphrase: credential.as_ref().and_then(|c| c.key_passphrase.clone()),
            },
            None => {
                return Ok(CliOutcome::Failed(format!(
                    "The CLI login for {} has no key file",
                    source.name
                )))
            }
        },
    };
    let host = match source.cli_host.clone().filter(|h| !h.trim().is_empty()) {
        Some(h) => h,
        None => {
            let resource = state.provider.get_api_resource(&source.api_resource_id).await?;
            match resource.and_then(|r| url_host(&r.base_url)) {
                Some(h) => h,
                None => return Ok(CliOutcome::Failed(format!("No CLI host for {}", source.name))),
            }
        }
    };
    let config = SshConfig {
        host,
        port: source.cli_port.filter(|p| *p > 0 && *p <= 65535).unwrap_or(2024) as u16,
        username: profile.username.clone(),
        auth,
        legacy_ssh: false,
        skip_keyboard_interactive: false,
    };
    let session = match SshSession::connect(
        config,
        ShellOptions {
            cols: 400,
            rows: 50,
            approvals: Some(state.host_key_approvals.clone()),
            keepalive_interval: Some(Duration::from_secs(30)),
        },
    )
    .await
    {
        Ok(s) => s,
        Err(e) => return Ok(CliOutcome::Failed(format!("Could not log in to NSO's CLI: {}", e))),
    };
    Ok(drive(&session, text, &mode, Duration::from_secs(300)).await)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::VecDeque;
    use std::sync::Mutex;

    #[test]
    fn prompt_style_detects_c_and_j() {
        assert_eq!(prompt_style("banner\r\nadmin@ncs# "), Some(CliStyle::C));
        assert_eq!(prompt_style("x\nadmin@ncs(config)# "), Some(CliStyle::C));
        assert_eq!(prompt_style("\x1b[0madmin@ncs> "), Some(CliStyle::J));
        assert_eq!(prompt_style("admin@ncs% "), Some(CliStyle::J));
        assert_eq!(prompt_style("Commit complete.\r\n"), None);
        assert_eq!(prompt_style("  data hostname r1#\n more"), None);
    }

    fn dry(fmt: &str) -> CliMode {
        CliMode::DryRun { format: fmt.into() }
    }

    #[test]
    fn script_for_dry_run_reverts() {
        let s = script("devices device r1\n config\n  hostname x\n !\n!", &dry("native"));
        assert_eq!(
            s,
            vec![
                CliAction::Line("screen-length 0".into()),
                CliAction::Line("config".into()),
                CliAction::Line("load merge terminal".into()),
                CliAction::Text("devices device r1\n config\n  hostname x\n !\n!\n".into()),
                CliAction::CtrlD,
                CliAction::Line("commit dry-run outformat native".into()),
                CliAction::Line("revert no-confirm".into()),
                CliAction::Line("exit".into()),
            ]
        );
    }

    #[test]
    fn script_for_commit_carries_label_comment_queue() {
        let mode = CliMode::Commit {
            label: Some("MOP run".into()),
            comment: "CHG \"1\" [mop abcd1234/ef567890]".into(),
            queue: Some("async".into()),
            dry_run_format: "cli".into(),
            expected_dry_run: "x".into(),
        };
        let s = script("t", &mode);
        assert_eq!(s[5], CliAction::Line("commit dry-run outformat cli".into()));
        assert_eq!(s[6], CliAction::CompareDryRun);
        assert_eq!(
            s[7],
            CliAction::Line(
                "commit label \"MOP run\" comment \"CHG \\\"1\\\" [mop abcd1234/ef567890]\" commit-queue async"
                    .into()
            )
        );
        assert_eq!(s[8], CliAction::Line("exit".into()));
        let none = CliMode::Commit {
            label: None,
            comment: "c".into(),
            queue: Some("none".into()),
            dry_run_format: "native".into(),
            expected_dry_run: String::new(),
        };
        assert_eq!(script("t", &none)[7], CliAction::Line("commit comment \"c\"".into()));
    }

    const DRY_RUN_TRANSCRIPT: &str = "commit dry-run outformat native\r\n\x1b[32mnative {\x1b[0m\r\n    device {\r\n        name pe1\r\n        data hostname x\r\n    }\r\n}\r\nadmin@ncs(config)# ";

    #[test]
    fn dry_run_section_extracts_native_output() {
        assert_eq!(
            dry_run_section(DRY_RUN_TRANSCRIPT),
            "native {\n    device {\n        name pe1\n        data hostname x\n    }\n}"
        );
        assert_eq!(dry_run_section("commit dry-run outformat native\r\nadmin@ncs(config)# "), "");
    }

    #[test]
    fn load_error_reports_syntax_errors() {
        let t = "load merge terminal\r\nLoading.\r\nsyntax error: unknown element: bogus\r\nadmin@ncs(config)# ";
        assert_eq!(load_error(t).as_deref(), Some("syntax error: unknown element: bogus"));
        let t2 = "Error: on line 3: devices device zz: no such device\r\nadmin@ncs(config)# ";
        assert_eq!(load_error(t2).as_deref(), Some("Error: on line 3: devices device zz: no such device"));
        assert_eq!(load_error("Loading.\r\n12 bytes parsed in 0.01 sec\r\nadmin@ncs(config)# "), None);
    }

    /// A scripted NSO CLI: answers each line it is sent.
    struct FakeShell {
        out: Mutex<VecDeque<Vec<u8>>>,
        sent: Mutex<Vec<String>>,
        buf: Mutex<String>,
        loading: Mutex<bool>,
        config: Mutex<bool>,
        dry_run: String,
        j_style: Mutex<bool>,
    }

    impl FakeShell {
        fn new(dry_run: &str, j_style: bool) -> Self {
            let prompt = if j_style { "admin@ncs> " } else { "admin@ncs# " };
            Self {
                out: Mutex::new(VecDeque::from(vec![format!("Welcome\r\n{}", prompt).into_bytes()])),
                sent: Mutex::new(Vec::new()),
                buf: Mutex::new(String::new()),
                loading: Mutex::new(false),
                config: Mutex::new(false),
                dry_run: dry_run.into(),
                j_style: Mutex::new(j_style),
            }
        }
        fn prompt(&self) -> String {
            if *self.j_style.lock().unwrap() {
                "admin@ncs> ".into()
            } else if *self.config.lock().unwrap() {
                "admin@ncs(config)# ".into()
            } else {
                "admin@ncs# ".into()
            }
        }
        fn answer(&self, line: &str) -> String {
            match line {
                "switch cli" => {
                    *self.j_style.lock().unwrap() = false;
                    String::new()
                }
                "config" => {
                    *self.config.lock().unwrap() = true;
                    "Entering configuration mode terminal\r\n".into()
                }
                "load merge terminal" => {
                    *self.loading.lock().unwrap() = true;
                    return "Loading.\r\n".into();
                }
                "exit" => {
                    *self.config.lock().unwrap() = false;
                    String::new()
                }
                l if l.starts_with("commit dry-run") => format!("{}\r\n", self.dry_run.replace('\n', "\r\n")),
                l if l.starts_with("commit") => "Commit complete.\r\n".into(),
                _ => String::new(),
            }
        }
    }

    #[async_trait::async_trait]
    impl CliChannel for FakeShell {
        async fn send(&self, data: &[u8]) -> Result<(), String> {
            let text = String::from_utf8_lossy(data).to_string();
            let mut buf = self.buf.lock().unwrap();
            for ch in text.chars() {
                if ch == '\x04' {
                    *self.loading.lock().unwrap() = false;
                    buf.clear();
                    let p = self.prompt();
                    self.out.lock().unwrap().push_back(format!("12 bytes parsed\r\n{}", p).into_bytes());
                } else if ch == '\n' {
                    let line = std::mem::take(&mut *buf);
                    self.sent.lock().unwrap().push(line.clone());
                    if *self.loading.lock().unwrap() {
                        continue;
                    }
                    let reply = self.answer(&line);
                    let tail = if *self.loading.lock().unwrap() { String::new() } else { self.prompt() };
                    self.out.lock().unwrap().push_back(format!("{}\r\n{}{}", line, reply, tail).into_bytes());
                } else {
                    buf.push(ch);
                }
            }
            Ok(())
        }
        async fn recv(&self) -> Result<Option<Vec<u8>>, String> {
            Ok(self.out.lock().unwrap().pop_front())
        }
    }

    const DRY: &str = "native {\n    device {\n        name pe1\n        data hostname x\n    }\n}";
    const LOAD: &str = "devices device pe1\n config\n  hostname x\n !\n!";

    #[tokio::test]
    async fn run_dry_run_over_fake_shell_returns_dry_run_text() {
        let shell = FakeShell::new(DRY, true);
        let out = drive(&shell, LOAD, &dry("native"), std::time::Duration::from_secs(2)).await;
        assert_eq!(out, CliOutcome::DryRun(DRY.to_string()));
        let sent = shell.sent.lock().unwrap().clone();
        assert_eq!(sent[0], "switch cli");
        assert!(sent.contains(&"revert no-confirm".to_string()));
        assert!(!sent.iter().any(|l| l.starts_with("commit label") || l.starts_with("commit comment")));
    }

    fn commit_mode(expected: &str) -> CliMode {
        CliMode::Commit {
            label: None,
            comment: "c [mop a/b]".into(),
            queue: None,
            dry_run_format: "native".into(),
            expected_dry_run: expected.into(),
        }
    }

    #[tokio::test]
    async fn run_commit_refuses_when_dry_run_changed() {
        let shell = FakeShell::new(DRY, false);
        let out = drive(&shell, LOAD, &commit_mode("something else"), std::time::Duration::from_secs(2)).await;
        assert_eq!(out, CliOutcome::Changed(DRY.to_string()));
        let sent = shell.sent.lock().unwrap().clone();
        assert!(sent.contains(&"revert no-confirm".to_string()));
        assert!(!sent.iter().any(|l| l.starts_with("commit comment")));
    }

    #[tokio::test]
    async fn run_commit_commits_when_dry_run_matches() {
        let shell = FakeShell::new(DRY, false);
        let out = drive(&shell, LOAD, &commit_mode(DRY), std::time::Duration::from_secs(2)).await;
        assert_eq!(out, CliOutcome::Committed { output: DRY.to_string() });
        assert!(shell.sent.lock().unwrap().iter().any(|l| l == "commit comment \"c [mop a/b]\""));
    }
}
