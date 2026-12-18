import { useState, type FormEvent } from "react";
import { Cloud, CloudOff, LogOut } from "lucide-react";
import { signIn, signOutSync, syncConfigured, useSync, type SyncState } from "../lib/sync";
import { DEMO, WEB } from "../lib/env";

const WORDS: Record<SyncState, string> = {
  off: DEMO ? "Sample board: changes stay on this device" : "Sync is off in this build",
  "signed-out": "Not signed in",
  connecting: "Connecting…",
  live: "Live: changes reach your other screens instantly",
  offline: "Offline: changes wait here and sync when you're back",
  error: "Sync stopped",
};

function SignInForm({ big }: { big?: boolean }) {
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr((await signIn(email, pw)) ?? "");
    setBusy(false);
  };
  return (
    <form className="signin-form nodrag" onSubmit={(e) => void submit(e)}>
      <input className="input" type="email" autoComplete="username" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <input className="input" type="password" autoComplete="current-password" placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} required />
      <button className={`btn btn-accent ${big ? "big" : ""}`} disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      {err && <div className="signin-err">{err}</div>}
    </form>
  );
}

/** Sync status, sign-in and sign-out; used in Settings on the PC and in the web app's header popover. */
export function SyncPanel() {
  const { state, email, error } = useSync();
  if (!syncConfigured()) {
    return <p className="faint" style={{ fontSize: "0.8rem", lineHeight: 1.5 }}>Paste your Firebase web config into <code>src/lib/firebase-config.ts</code> and rebuild to turn on live sync (see WEB-APP.md).</p>;
  }
  return (
    <div style={{ display: "grid", gap: "0.6rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.85rem" }}>
        <i className={`sync-dot s-${state}`} />
        <span>{WORDS[state]}</span>
      </div>
      {error && <div className="signin-err">{error}</div>}
      {email ? (
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", fontSize: "0.8rem" }}>
          <span className="faint">Signed in as {email}</span>
          <button className="btn" onClick={() => void signOutSync()} style={{ display: "inline-flex", gap: "0.35rem", alignItems: "center" }}>
            <LogOut size={13} />Sign out{WEB ? " and clear this browser" : ""}
          </button>
        </div>
      ) : state !== "off" && <SignInForm />}
    </div>
  );
}

/** Header button: a cloud that shows whether the board is live. */
export function SyncDot({ onClick }: { onClick: () => void }) {
  const state = useSync((s) => s.state);
  const Icon = state === "live" || state === "connecting" ? Cloud : CloudOff;
  return (
    <button className={`iconbtn sync-btn s-${state}`} title={WORDS[state]} onClick={onClick}>
      <Icon size={16} />
    </button>
  );
}

/** Web app before sign-in: a card pinned to bare cork. */
export function SignInScreen() {
  const state = useSync((s) => s.state);
  return (
    <div className="signin-screen">
      <div className="signin-card">
        <svg className="signin-pin" width="30" height="34" viewBox="0 0 30 34" aria-hidden>
          <ellipse cx="18.5" cy="20.5" rx="9" ry="6.5" fill="#000" opacity="0.3" style={{ filter: "blur(2px)" }} />
          <circle cx="15" cy="12.5" r="8.4" fill="#d6302a" />
          <ellipse cx="12.2" cy="9.4" rx="2.6" ry="1.6" fill="#fff" opacity="0.75" />
        </svg>
        <h1>TopBoard</h1>
        <p>Your cork board, live on every screen.</p>
        {state === "off" ? (
          <p className="signin-err">This copy has no sync settings yet (src/lib/firebase-config.ts).</p>
        ) : state === "connecting" ? (
          <p>Opening your board…</p>
        ) : (
          <SignInForm big />
        )}
      </div>
    </div>
  );
}
