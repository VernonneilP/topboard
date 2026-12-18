//! Headless Claude Code runner for the "AI task scan".
//! Read-only by construction: only read tools are allowed and every write tool is denied.

use std::io::{Read, Write};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

const READ_TOOLS: &str = "Read,Glob,Grep,\
mcp__Thunderbird_Mail__listAccounts,mcp__Thunderbird_Mail__listFolders,\
mcp__Thunderbird_Mail__getRecentMessages,mcp__Thunderbird_Mail__searchMessages,\
mcp__Thunderbird_Mail__getMessages,mcp__Thunderbird_Mail__getMessage,\
mcp__Thunderbird_Mail__listEvents,mcp__Thunderbird_Mail__listTasks,mcp__Thunderbird_Mail__listCalendars";

const DENY_TOOLS: &str = "Bash,PowerShell,Write,Edit,NotebookEdit,WebFetch,WebSearch,Agent,\
mcp__Thunderbird_Mail__sendMail,mcp__Thunderbird_Mail__replyToMessage,mcp__Thunderbird_Mail__forwardMessage,\
mcp__Thunderbird_Mail__deleteMessages,mcp__Thunderbird_Mail__updateMessage,mcp__Thunderbird_Mail__saveDraft,\
mcp__Thunderbird_Mail__emptyTrash,mcp__Thunderbird_Mail__emptyJunk,mcp__Thunderbird_Mail__createFilter,\
mcp__Thunderbird_Mail__updateFilter,mcp__Thunderbird_Mail__deleteFilter,mcp__Thunderbird_Mail__applyFilters,\
mcp__Thunderbird_Mail__createFolder,mcp__Thunderbird_Mail__deleteFolder,mcp__Thunderbird_Mail__moveFolder,\
mcp__Thunderbird_Mail__renameFolder,mcp__Thunderbird_Mail__createEvent,mcp__Thunderbird_Mail__updateEvent,\
mcp__Thunderbird_Mail__deleteEvent,mcp__Thunderbird_Mail__createTask,mcp__Thunderbird_Mail__updateTask,\
mcp__Thunderbird_Mail__createContact,mcp__Thunderbird_Mail__updateContact,mcp__Thunderbird_Mail__deleteContact,\
mcp__Thunderbird_Mail__reorderFilters,mcp__Thunderbird_Mail__displayMessage";

/// The server name must stay "Thunderbird_Mail" so the tool names above match.
const MAIL_SERVER: &str = "Thunderbird_Mail";
const MAIL_EXT: &str = "local.mcpb.mebwaycompany.thunderbird-mcp";

/// The headless CLI has no MCP servers of its own; the Thunderbird server is a Claude desktop
/// extension. Find its entry script wherever the desktop app installed it.
fn mail_server_script() -> Option<std::path::PathBuf> {
    let tail = std::path::Path::new("Claude Extensions").join(MAIL_EXT).join("mcpb-server.cjs");
    let mut roots: Vec<std::path::PathBuf> = vec![];
    if let Ok(a) = std::env::var("APPDATA") {
        roots.push(std::path::Path::new(&a).join("Claude"));
    }
    if let Ok(l) = std::env::var("LOCALAPPDATA") {
        let l = std::path::Path::new(&l);
        for (dir, sub) in [("Claude-Data", ""), ("Packages", "LocalCache/Roaming/Claude")] {
            if let Ok(rd) = std::fs::read_dir(l.join(dir)) {
                for e in rd.flatten() {
                    if e.file_name().to_string_lossy().to_lowercase().starts_with("claude") {
                        roots.push(if sub.is_empty() { e.path() } else { e.path().join(sub) });
                    }
                }
            }
        }
    }
    roots.into_iter().map(|r| r.join(&tail)).find(|p| p.is_file())
}

/// Writes an MCP config holding only the mail server; None if the extension is not installed.
fn write_mail_config(work_dir: &str) -> Option<String> {
    let script = mail_server_script()?;
    let cfg = serde_json::json!({ "mcpServers": { MAIL_SERVER: {
        "command": "node", "args": [script.to_string_lossy()] } } });
    let path = std::path::Path::new(work_dir).join("mcp-mail.json");
    std::fs::write(&path, cfg.to_string()).ok()?;
    Some(path.to_string_lossy().to_string())
}

fn claude_cmd() -> Command {
    let mut path = std::path::PathBuf::from("claude");
    if let Ok(home) = std::env::var("USERPROFILE") {
        let p = std::path::Path::new(&home).join(".local").join("bin").join("claude.exe");
        if p.exists() {
            path = p;
        }
    }
    let mut c = Command::new(path);
    #[cfg(windows)]
    c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    c
}

/// Claude Code's own memory notes about the owner: ~/.claude/projects/*/memory
pub fn memory_dirs() -> Vec<String> {
    let Ok(home) = std::env::var("USERPROFILE") else { return vec![] };
    let root = std::path::Path::new(&home).join(".claude").join("projects");
    let Ok(rd) = std::fs::read_dir(root) else { return vec![] };
    rd.filter_map(|e| e.ok())
        .map(|e| e.path().join("memory"))
        .filter(|p| p.is_dir())
        .map(|p| p.to_string_lossy().to_string())
        .collect()
}

/// `claude auth status` → its JSON (loggedIn etc). Err if the CLI is missing.
pub fn status() -> Result<String, String> {
    let out = claude_cmd()
        .args(["auth", "status"])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("Claude Code not found: {e}"))?;
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

/// Run one headless scan. Returns Claude's JSON envelope (stdout).
pub fn scan(prompt: String, dirs: Vec<String>, work_dir: String, timeout_s: u64) -> Result<String, String> {
    std::fs::create_dir_all(&work_dir).ok();
    let mut cmd = claude_cmd();
    cmd.args([
        "-p",
        "--output-format",
        "json",
        "--no-session-persistence",
        "--permission-mode",
        "dontAsk",
        "--allowedTools",
        READ_TOOLS,
        "--disallowedTools",
        DENY_TOOLS,
        "--max-budget-usd",
        "2",
    ]);
    // --strict-mcp-config: load only the mail server, never other user/project MCP servers.
    cmd.arg("--strict-mcp-config");
    if let Some(cfg) = write_mail_config(&work_dir) {
        cmd.args(["--mcp-config", &cfg]);
    }
    let dirs: Vec<String> = dirs.into_iter().filter(|d| std::path::Path::new(d).is_dir()).collect();
    if !dirs.is_empty() {
        cmd.arg("--add-dir");
        for d in &dirs {
            cmd.arg(d);
        }
    }
    let mut child = cmd
        .current_dir(&work_dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("could not start Claude Code: {e}"))?;

    if let Some(mut si) = child.stdin.take() {
        let _ = si.write_all(prompt.as_bytes());
    }
    let mut so = child.stdout.take().ok_or("no stdout")?;
    let mut se = child.stderr.take().ok_or("no stderr")?;
    let t_out = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = so.read_to_string(&mut s);
        s
    });
    let t_err = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = se.read_to_string(&mut s);
        s
    });

    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) => {
                if start.elapsed() > Duration::from_secs(timeout_s) {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err("scan timed out".into());
                }
                std::thread::sleep(Duration::from_millis(300));
            }
            Err(e) => return Err(e.to_string()),
        }
    }
    let out = t_out.join().unwrap_or_default();
    let err = t_err.join().unwrap_or_default();
    if out.trim().is_empty() {
        return Err(if err.trim().is_empty() { "empty reply".into() } else { err.trim().chars().take(300).collect() });
    }
    Ok(out)
}
