import { useEffect, useMemo, useRef, useState } from "react";
import { openStore, readKey } from "../lib/persist";
import { mergeSettings } from "../lib/defaults";
import { emitEvent, on, win } from "../lib/tauri";
import { parseQuick } from "../lib/util";
import { themeVars } from "../lib/theme";
import type { Settings } from "../lib/types";

type Kind = "school" | "work" | "note";
const KINDS: Kind[] = ["school", "work", "note"];

/** Separate small always-on-top window opened by the global hotkey. */
export function Capture() {
  const [settings, setSettings] = useState<Settings>(mergeSettings(undefined));
  const [kind, setKind] = useState<Kind>(() => (localStorage.getItem("tb:capKind") as Kind) || "work");
  const [text, setText] = useState("");
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void openStore().then(async () => setSettings(mergeSettings(await readKey("settings"))));
    const focus = () => { setText(""); setTimeout(() => ref.current?.focus(), 30); };
    focus();
    let un: Array<() => void> = [];
    void (async () => {
      un.push(await on("capture-reset", focus));
      const w = win();
      if (w) un.push(await w.onFocusChanged(({ payload }) => {
        if (payload) { void openStore().then(async () => setSettings(mergeSettings(await readKey("settings")))); focus(); }
        else setTimeout(() => void w.hide(), 120);
      }));
    })();
    return () => un.forEach((f) => f());
  }, []);

  const hide = () => void win()?.hide();
  const preview = useMemo(() => (kind !== "note" && text.trim() ? parseQuick(text) : null), [kind, text]);

  const submit = async () => {
    if (!text.trim()) return hide();
    await emitEvent("capture-submit", { kind, text: text.trim() });
    setText("");
    hide();
  };
  const cycle = (dir: number) => {
    const next = KINDS[(KINDS.indexOf(kind) + dir + KINDS.length) % KINDS.length];
    setKind(next);
    localStorage.setItem("tb:capKind", next);
  };

  return (
    <div className={`${settings.appearance.wallpaper === "obsidian" ? "sheet" : ""}`} style={{ ...themeVars(settings.appearance), position: "fixed", inset: 0, fontSize: "calc(16px * var(--ui))", padding: "6px", background: "#071425" }}>
      <div className={`glass wall-${settings.appearance.wallpaper}`} style={{ height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", gap: "0.35rem", padding: "0 0.8rem", background: "rgb(var(--tint-rgb) / 0.96)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          {KINDS.map((k) => (
            <button key={k} className={`tab ${kind === k ? "on" : ""}`} onClick={() => { setKind(k); ref.current?.focus(); }} style={kind === k ? { background: "var(--accent)", color: "#04101f" } : undefined}>{k}</button>
          ))}
          <span className="label" style={{ marginLeft: "auto" }}>TAB SWITCH · ENTER ADD · ESC CLOSE</span>
        </div>
        <input
          ref={ref}
          className="input"
          value={text}
          autoFocus
          placeholder={kind === "note" ? "Quick note → Inbox" : `New ${kind} task…  !1  @fri  @5pm`}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void submit();
            else if (e.key === "Escape") hide();
            else if (e.key === "Tab") { e.preventDefault(); cycle(e.shiftKey ? -1 : 1); }
          }}
          style={{ minHeight: "2.3rem", fontSize: "1.1rem" }}
        />
        <div className="mono faint" style={{ fontSize: "0.68rem", height: "0.9rem" }}>
          {preview?.title ? `P${preview.pri} · ${preview.due ? new Date(preview.due).toLocaleString("en-GB", { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).toUpperCase() : "NO DEADLINE"}` : ""}
        </div>
      </div>
    </div>
  );
}
