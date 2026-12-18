import { SyncPanel } from "./SyncPanel";
import { useEffect, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { useApp } from "../state/app";
import { useLive } from "../state/live";
import { Toggle } from "./Panel";
import { ACCENTS, PRESETS } from "../lib/defaults";
import { inv, isTauri } from "../lib/tauri";
import { exportBackup, importBackup } from "../lib/backup";
import { tidy } from "../lib/tidy";
import { runScan, useScan } from "../lib/aiscan";
import { open as openDialog } from "@tauri-apps/plugin-dialog";

async function pickFolder(): Promise<string | null> {
  if (!isTauri) return null;
  const r = await openDialog({ directory: true, multiple: false });
  return typeof r === "string" ? r : null;
}
import type { Appearance, Modules, MonitorInfo, PresetId } from "../lib/types";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ borderTop: "1px solid var(--hair)", padding: "0.9rem 1.2rem 1.1rem" }}>
      <div className="label" style={{ color: "var(--accent-hi)", marginBottom: "0.8rem" }}>{title}</div>
      <div style={{ display: "grid", gap: "0.75rem" }}>{children}</div>
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div style={{ display: "grid", gap: "0.3rem" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem" }}>
        <span style={{ fontSize: "0.95rem" }}>{label}</span>
        {children}
      </div>
      {hint && <div className="faint" style={{ fontSize: "0.78rem", lineHeight: 1.4 }}>{hint}</div>}
    </div>
  );
}

function Block({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div style={{ display: "grid", gap: "0.35rem" }}>
      <span style={{ fontSize: "0.95rem" }}>{label}</span>
      {children}
      {hint && <div className="faint" style={{ fontSize: "0.78rem", lineHeight: 1.4 }}>{hint}</div>}
    </div>
  );
}

function Slider({ label, v, min, max, step, onChange, fmt }: { label: string; v: number; min: number; max: number; step: number; onChange: (n: number) => void; fmt?: (n: number) => string }) {
  return (
    <Field label={label}>
      <span style={{ display: "flex", alignItems: "center", gap: "0.7rem" }}>
        <input type="range" min={min} max={max} step={step} value={v} onChange={(e) => onChange(Number(e.target.value))} style={{ width: "12rem", accentColor: "var(--accent)" }} />
        <span className="mono dim-text" style={{ width: "4.2ch", textAlign: "right", fontSize: "0.82rem" }}>{fmt ? fmt(v) : v}</span>
      </span>
    </Field>
  );
}

function accel(e: React.KeyboardEvent): string | null {
  const k = e.code;
  if (/^(Control|Shift|Alt|Meta)/.test(k)) return null;
  let key = "";
  if (/^Key[A-Z]$/.test(k)) key = k.slice(3);
  else if (/^Digit\d$/.test(k)) key = k.slice(5);
  else if (/^F\d{1,2}$/.test(k)) key = k;
  else if (k === "Space") key = "Space";
  else if (k.startsWith("Arrow")) key = k.slice(5);
  else if (["Enter", "Tab", "Backspace", "Delete", "Home", "End", "PageUp", "PageDown", "Insert"].includes(k)) key = k;
  else return null;
  const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean);
  if (mods.length === 0) return null;
  return [...mods, key].join("+");
}

function Hotkey({ v, onChange }: { v: string; onChange: (s: string) => void }) {
  return (
    <input
      className="input mono"
      readOnly
      value={v}
      placeholder="press a combination"
      onKeyDown={(e) => {
        e.preventDefault();
        const a = accel(e);
        if (a) onChange(a);
      }}
      style={{ width: "13rem", textAlign: "center", cursor: "text" }}
    />
  );
}

const MODULE_LABELS: Record<keyof Modules, string> = {
  ticker: "Due-in-7-days ticker", school: "School tasks", work: "Work tasks", batch: "Batch / quota tracker",
  focus: "Next Up + focus timer", schedule: "Schedule, timetable, countdowns", notes: "Scratchpad",
  snippets: "Quick-copy snippets", launcher: "Quick launcher", telemetry: "PC telemetry",
  media: "Now playing", weather: "Weather", calendar: "iCal events in header", worldclock: "Second time zone",
};

export function Settings() {
  const s = useApp((st) => st.settings);
  const patch = useApp((st) => st.patchSettings);
  const close = () => useLive.getState().openSettings(false);
  const say = useLive((st) => st.say);
  const scan = useScan();
  const [mons, setMons] = useState<MonitorInfo[]>([]);
  const [dir, setDir] = useState("");
  const [dropDef, setDropDef] = useState("");
  const ap = (v: Partial<Appearance>) => patch("appearance", v);

  useEffect(() => {
    void inv<MonitorInfo[]>("list_monitors").then((m) => m && setMons(m));
    void inv<string>("data_dir").then((d) => d && setDir(d));
    void inv<string>("drop_default").then((d) => d && setDropDef(d));
    const k = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  const tzList: string[] = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];

  return (
    <div style={{ position: "absolute", inset: 0, zIndex: 80, display: "flex", justifyContent: "flex-end" }}>
      <div onClick={close} style={{ position: "absolute", inset: 0, background: "rgb(0 0 0 / 0.45)" }} />
      <aside className="glass scroll" style={{ position: "relative", flex: "none", width: "37rem", maxWidth: "100%", height: "100%", overflowY: "auto", background: "rgb(var(--tint-rgb) / 0.94)", borderRadius: 0, borderRight: 0, borderTop: 0, borderBottom: 0 }}>
        <header style={{ display: "flex", alignItems: "center", gap: "0.8rem", padding: "0.9rem 1.2rem", position: "sticky", top: 0, zIndex: 3, background: "rgb(var(--tint-rgb) / 0.97)", borderBottom: "1px solid var(--hair)" }}>
          <span className="label panel-code">SET</span>
          <span style={{ fontSize: "1.15rem", fontWeight: 600, flex: 1 }}>Settings</span>
          <span className="label">changes apply live</span>
          <button className="iconbtn" onClick={close} title="Close (Esc)"><X size={17} /></button>
        </header>

        <Section title="01 · LOOK">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "0.5rem" }}>
            {(Object.keys(PRESETS) as PresetId[]).map((id) => (
              <button key={id} className={`btn ${s.appearance.preset === id ? "btn-accent" : ""}`} onClick={() => ap({ preset: id, ...PRESETS[id].values })} style={{ height: "auto", padding: "0.6rem 0.5rem", flexDirection: "column", gap: "0.2rem", whiteSpace: "normal", textAlign: "center" }}>
                <span style={{ fontFamily: "var(--sans)", fontSize: "0.9rem", fontWeight: 600 }}>{PRESETS[id].label}</span>
                <span style={{ fontSize: "0.66rem", opacity: 0.8, fontFamily: "var(--sans)", letterSpacing: 0 }}>{PRESETS[id].note}</span>
              </button>
            ))}
          </div>
          <Block label="Accent colour" hint="Used for active states, progress and the clock colon. Overdue stays red, due-soon stays amber.">
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
              {ACCENTS.map((a) => (
                <button key={a.hex} title={a.name} onClick={() => ap({ accent: a.hex })} style={{ width: "1.9rem", height: "1.9rem", borderRadius: "calc(var(--radius) * 0.5)", background: a.hex, cursor: "pointer", border: s.appearance.accent.toLowerCase() === a.hex ? "2px solid var(--ink)" : "1px solid var(--hair)" }} />
              ))}
              <input type="color" value={s.appearance.accent} onChange={(e) => ap({ accent: e.target.value })} style={{ width: "2.2rem", height: "1.9rem", padding: 0, border: "1px solid var(--hair)", background: "none", cursor: "pointer" }} title="Custom colour" />
              <input className="input mono" value={s.appearance.accent} onChange={(e) => /^#[0-9a-fA-F]{6}$/.test(e.target.value) && ap({ accent: e.target.value })} style={{ width: "7rem" }} />
            </div>
          </Block>
          <Field label="Window backdrop" hint="Acrylic blurs your wallpaper and the windows behind the board (Windows 11). Mica only tints with the wallpaper. None gives an opaque fallback.">
            <select className="input mono" value={s.appearance.backdrop} onChange={(e) => ap({ backdrop: e.target.value as Appearance["backdrop"] })} style={{ width: "12rem" }}>
              <option value="acrylic">Acrylic</option><option value="blur">Blur behind</option><option value="mica">Mica</option><option value="none">None (opaque)</option>
            </select>
          </Field>
          {s.appearance.backdrop !== "none" && s.appearance.backdrop !== "mica" && (
            <Slider label="Backdrop darkness" v={s.appearance.backdropTint} min={0} max={1} step={0.02} onChange={(backdropTint) => ap({ backdropTint })} fmt={(n) => n.toFixed(2)} />
          )}
          <Slider label="Panel blur (opaque fallback only)" v={s.appearance.blur} min={0} max={40} step={1} onChange={(blur) => ap({ blur })} fmt={(n) => `${n}px`} />
          <Slider label="Glass sheen" v={s.appearance.glass} min={0} max={0.3} step={0.01} onChange={(glass) => ap({ glass })} fmt={(n) => n.toFixed(2)} />
          <Slider label="Panel darkness" v={s.appearance.tint} min={0} max={0.95} step={0.01} onChange={(tint) => ap({ tint })} fmt={(n) => n.toFixed(2)} />
          <Slider label="Corner radius" v={s.appearance.radius} min={0} max={24} step={1} onChange={(radius) => ap({ radius })} fmt={(n) => `${n}px`} />
          <Slider label="Panel gap" v={s.appearance.gap} min={0} max={20} step={1} onChange={(gap) => ap({ gap })} fmt={(n) => `${n}px`} />
          <Slider label="UI scale" v={s.appearance.scale} min={0.8} max={1.3} step={0.02} onChange={(scale) => ap({ scale })} fmt={(n) => `${Math.round(n * 100)}%`} />
          <Field label="Fallback background">
            <select className="input mono" value={s.appearance.wallpaper} onChange={(e) => ap({ wallpaper: e.target.value as Appearance["wallpaper"] })} style={{ width: "12rem" }}>
              <option value="aero">Soft blue glow</option><option value="graphite">Graphite</option><option value="obsidian">Obsidian (flat)</option><option value="cork">Cork board</option>
            </select>
          </Field>
          <Field label="Label font">
            <select className="input mono" value={s.appearance.fontSans} onChange={(e) => ap({ fontSans: e.target.value as Appearance["fontSans"] })} style={{ width: "12rem" }}>
              <option value="geist">Geist</option><option value="space">Space Grotesk</option>
            </select>
          </Field>
          <Field label="Number font">
            <select className="input mono" value={s.appearance.fontMono} onChange={(e) => ap({ fontMono: e.target.value as Appearance["fontMono"] })} style={{ width: "12rem" }}>
              <option value="jetbrains">JetBrains Mono</option><option value="plex">IBM Plex Mono</option>
            </select>
          </Field>
        </Section>

        <Section title="02 · MODULES">
          {(Object.keys(MODULE_LABELS) as (keyof Modules)[]).map((k) => (
            <Field key={k} label={MODULE_LABELS[k]}>
              <Toggle on={s.modules[k]} onChange={(v) => patch("modules", { [k]: v })} label={MODULE_LABELS[k]} />
            </Field>
          ))}
        </Section>

        <Section title="03 · WINDOW & MONITOR">
          <Field label="Lock to display" hint={isTauri ? "The board snaps to this display's work area." : "Available in the desktop app."}>
            <select className="input mono" value={s.window.monitor} onChange={(e) => patch("window", { monitor: e.target.value })} style={{ width: "19rem" }}>
              <option value="">Auto: top non-primary display</option>
              {mons.map((m) => (
                <option key={m.name} value={m.name}>{m.name.replace("\\\\.\\", "")} · {m.w}×{m.h} @ {m.x},{m.y}{m.primary ? " (primary)" : ""}</option>
              ))}
            </select>
          </Field>
          <Field label="Snap to display now"><button className="btn" onClick={() => void inv("snap_to_monitor", { name: s.window.monitor || null }).then(() => say("SNAPPED"))}>SNAP</button></Field>
          <Field label="Snap on every start"><Toggle on={s.window.snapOnStart} onChange={(v) => patch("window", { snapOnStart: v })} /></Field>
          <Field label="Always on top" hint="Off by default so games and video on the other screen are never covered."><Toggle on={s.window.alwaysOnTop} onChange={(v) => patch("window", { alwaysOnTop: v })} /></Field>
          <Field label="Lock window position" hint="Disables dragging the header."><Toggle on={s.window.locked} onChange={(v) => patch("window", { locked: v })} /></Field>
          <Field label="Start with Windows"><Toggle on={s.window.autostart} onChange={(v) => patch("window", { autostart: v })} /></Field>
        </Section>

        <Section title="04 · HOTKEYS">
          <Field label="Toggle Cinema mode"><Hotkey v={s.hotkeys.dim} onChange={(dim) => patch("hotkeys", { dim })} /></Field>
          <Field label="Quick capture (task or note)" hint="Opens a small input over whatever you are doing. Tab switches School / Work / Note.">
            <Hotkey v={s.hotkeys.capture} onChange={(capture) => patch("hotkeys", { capture })} />
          </Field>
          <Field label="Restore defaults"><button className="btn" onClick={() => patch("hotkeys", { dim: "Ctrl+Alt+D", capture: "Ctrl+Alt+Space" })}>RESET</button></Field>
        </Section>

        <Section title="05 · DATA SOURCES">
          <Block label="Google Calendar iCal link" hint="Calendar settings → Integrate calendar → Secret address in iCal format. Read-only; the link is stored only on this PC. Google can lag a few hours behind edits.">
            <input className="input mono" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" value={s.data.icsUrl} onChange={(e) => patch("data", { icsUrl: e.target.value })} style={{ userSelect: "text" }} />
          </Block>
          <Slider label="Calendar refresh" v={s.data.icsRefreshMin} min={5} max={120} step={5} onChange={(icsRefreshMin) => patch("data", { icsRefreshMin })} fmt={(n) => `${n}m`} />
          <Field label="Weather city" hint="Open-Meteo, no API key.">
            <input className="input" value={s.data.city} onChange={(e) => patch("data", { city: e.target.value })} style={{ width: "12rem" }} />
          </Field>
          <Field label="Temperature unit">
            <select className="input mono" value={s.data.units} onChange={(e) => patch("data", { units: e.target.value as "c" | "f" })} style={{ width: "8rem" }}>
              <option value="c">Celsius</option><option value="f">Fahrenheit</option>
            </select>
          </Field>
          <Field label="24-hour clock"><Toggle on={s.data.clock24} onChange={(v) => patch("data", { clock24: v })} /></Field>
          <Field label="Second time zone" hint="Shows in the header when the module is on.">
            <>
              <input className="input mono" list="tzlist" placeholder="Europe/London" value={s.data.secondTz} onChange={(e) => patch("data", { secondTz: e.target.value })} style={{ width: "13rem" }} />
              <datalist id="tzlist">{tzList.map((z) => <option key={z} value={z} />)}</datalist>
            </>
          </Field>
          <Block label="CPU temperature source (optional)" hint="Windows exposes no safe CPU temperature API. Install LibreHardwareMonitor, enable Options → Remote Web Server, then paste http://localhost:8085/data.json. GPU data comes from the NVIDIA driver and needs nothing.">
            <input className="input mono" placeholder="http://localhost:8085/data.json" value={s.data.lhmUrl} onChange={(e) => patch("data", { lhmUrl: e.target.value })} style={{ userSelect: "text" }} />
          </Block>
          <Field label="Clipboard history" hint="Off by default. Keeps the last 20 copied text items in memory only (never saved to disk) and shows them under Quick-Copy → Recent.">
            <Toggle on={s.data.clipboardHistory} onChange={(v) => patch("data", { clipboardHistory: v })} />
          </Field>
        </Section>

        <Section title="06 · FOCUS & GOALS">
          <Slider label="Focus block" v={s.focus.work} min={5} max={90} step={5} onChange={(work) => patch("focus", { work })} fmt={(n) => `${n}m`} />
          <Slider label="Break" v={s.focus.brk} min={1} max={30} step={1} onChange={(brk) => patch("focus", { brk })} fmt={(n) => `${n}m`} />
          <Field label="Daily item goal" hint="0 hides the goal bar in the batch tracker.">
            <input className="input mono" type="number" min={0} value={s.goals.dailyItems} onChange={(e) => patch("goals", { dailyItems: Math.max(0, Number(e.target.value) || 0) })} style={{ width: "6rem" }} />
          </Field>
        </Section>

        <Section title="07 · AUTOMATION">
          <Field label="Auto Cinema mode on fullscreen" hint="Dims when a game or video goes fullscreen on another display, wakes when it ends. A maximized window does not count.">
            <Toggle on={s.auto.fullscreenDim} onChange={(v) => patch("auto", { fullscreenDim: v })} />
          </Field>
          <Field label="Night schedule"><Toggle on={s.auto.nightDim} onChange={(v) => patch("auto", { nightDim: v })} /></Field>
          {s.auto.nightDim && (
            <Field label="Dim between">
              <span style={{ display: "flex", gap: "0.4rem" }}>
                <input className="input mono" type="time" value={s.auto.nightFrom} onChange={(e) => patch("auto", { nightFrom: e.target.value })} style={{ colorScheme: "dark", width: "7rem" }} />
                <input className="input mono" type="time" value={s.auto.nightTo} onChange={(e) => patch("auto", { nightTo: e.target.value })} style={{ colorScheme: "dark", width: "7rem" }} />
              </span>
            </Field>
          )}
          <Slider label="Cinema brightness" v={s.auto.dimLevel} min={0.15} max={1} step={0.05} onChange={(dimLevel) => patch("auto", { dimLevel })} fmt={(n) => `${Math.round(n * 100)}%`} />
          <Field label="Deadline notifications" hint="Windows toast one hour before a task is due, and when it goes overdue."><Toggle on={s.auto.notify} onChange={(v) => patch("auto", { notify: v })} /></Field>
          <Field label="Pixel shift (burn-in guard)" hint="Moves the image 1–2 px every few minutes."><Toggle on={s.auto.pixelShift} onChange={(v) => patch("auto", { pixelShift: v })} /></Field>
        </Section>

        <Section title="08 · AI TASKS">
          <Field label="Scan on a schedule" hint="Runs Claude Code in the background, read-only: it reads your Thunderbird mail (including Google Classroom), Claude's notes about you and the folders below, then proposes tasks. It never sends, changes or deletes anything. Uses your Claude plan.">
            <Toggle on={s.ai.enabled} onChange={(v) => patch("ai", { enabled: v })} />
          </Field>
          <Slider label="Every" v={s.ai.everyHours} min={1} max={24} step={1} onChange={(everyHours) => patch("ai", { everyHours })} fmt={(n) => `${n}h`} />
          <Field label="Review before adding" hint="On: new tasks, ticks and removals wait in an AI SUGGESTS list for a click. Off: they are applied straight away (new tasks are tagged AI). Removals cannot be undone, so keep this on if unsure.">
            <Toggle on={s.ai.review} onChange={(v) => patch("ai", { review: v })} />
          </Field>
          <Block label="Extra folders to read" hint="Files changed in the last 14 days are checked. Subfolders included.">
            {s.ai.folders.map((f) => (
              <div key={f} style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
                <span className="mono dim-text" style={{ flex: 1, fontSize: "0.78rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f}</span>
                <button className="iconbtn" onClick={() => patch("ai", { folders: s.ai.folders.filter((x) => x !== f) })}><X size={14} /></button>
              </div>
            ))}
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
              <button className="btn" onClick={() => void pickFolder().then((p) => p && !s.ai.folders.includes(p) && patch("ai", { folders: [...s.ai.folders, p] }))}>ADD FOLDER</button>
              <button className="btn btn-accent" disabled={scan.busy} onClick={() => void runScan(true)}>{scan.busy ? "SCANNING…" : "SCAN NOW"}</button>
            </div>
          </Block>
          <div className="faint" style={{ fontSize: "0.78rem", lineHeight: 1.4 }}>
            {scan.msg || "No scan yet."}{s.ai.lastScan ? ` · last ${new Date(s.ai.lastScan).toLocaleString()}` : ""}
          </div>
        </Section>

        <Section title="09 · SCREEN PROTECTION">
          <div className="faint" style={{ fontSize: "0.78rem", lineHeight: 1.4 }}>
            Your top monitor (Samsung LS24D300G) is an LCD, so permanent burn-in is unlikely, but a board that never changes can leave faint image retention. These keep every pixel moving or resting.
          </div>
          <Field label="Layout drift" hint="Nudges the whole board by a few pixels, so borders, labels and the clock never sit on the same pixels. Needs Pixel shift on (Automation).">
            <Toggle on={s.auto.pixelShift} onChange={(v) => patch("auto", { pixelShift: v })} />
          </Field>
          <Slider label="Drift every" v={s.burnin.shiftMin} min={1} max={30} step={1} onChange={(shiftMin) => patch("burnin", { shiftMin })} fmt={(n) => `${n}m`} />
          <Slider label="Drift distance" v={s.burnin.shiftPx} min={1} max={16} step={1} onChange={(shiftPx) => patch("burnin", { shiftPx })} fmt={(n) => `${n}px`} />
          <Field label="Fade static chrome" hint="Borders and labels slowly breathe between full and 56% strength over two hours.">
            <Toggle on={s.burnin.dimChrome} onChange={(v) => patch("burnin", { dimChrome: v })} />
          </Field>
          <Slider label="Dim after idle" v={s.burnin.idleDimMin} min={0} max={120} step={5} onChange={(idleDimMin) => patch("burnin", { idleDimMin })} fmt={(n) => (n ? `${n}m` : "off")} />
          <Slider label="Idle brightness" v={s.burnin.idleDimLevel} min={0.1} max={1} step={0.05} onChange={(idleDimLevel) => patch("burnin", { idleDimLevel })} fmt={(n) => `${Math.round(n * 100)}%`} />
          <Slider label="Blank out after idle" v={s.burnin.saverMin} min={0} max={480} step={15} onChange={(saverMin) => patch("burnin", { saverMin })} fmt={(n) => (n ? `${n}m` : "off")} />
          <Field label="Blank-out screen" hint="Idle means no mouse or key input on the board. Move the mouse over it to wake.">
            <select className="input mono" value={s.burnin.saver} onChange={(e) => patch("burnin", { saver: e.target.value as "black" | "clock" })} style={{ width: "9rem" }}>
              <option value="clock">Moving clock</option>
              <option value="black">Pure black</option>
            </select>
          </Field>
        </Section>

        <Section title="12 · BOARD">
          <Field label="Tidy" hint="Puts every photo, tag and widget back on its home spot. Undo stays on screen for a few seconds.">
            <button className="btn" onClick={() => { tidy(); close(); }}>TIDY NOW</button>
          </Field>
          <Field label="Home layout" hint="Tidy returns things here. It starts as the layout you had when this feature arrived.">
            <button className="btn" onClick={() => { useApp.getState().saveHome(); say("HOME SAVED"); }}>USE CURRENT LAYOUT</button>
          </Field>
          {isTauri && (
            <>
              <Field label="Drop folder" hint="Save or copy any picture into this folder and it is pinned to the board within a few seconds. The file stays in the folder.">
                <Toggle on={s.board.dropFolder} onChange={(v) => patch("board", { dropFolder: v })} />
              </Field>
              {s.board.dropFolder && (
                <Field label="Folder">
                  <span style={{ display: "flex", gap: "0.4rem", minWidth: 0 }}>
                    <input className="input mono" value={s.board.dropDir} placeholder={dropDef} onChange={(e) => patch("board", { dropDir: e.target.value.trim() })} style={{ width: "15rem", minWidth: 0 }} />
                    <button className="btn btn-ghost" onClick={() => void inv("open_target", { target: s.board.dropDir || dropDef })}>OPEN</button>
                  </span>
                </Field>
              )}
            </>
          )}
        </Section>

        <Section title="11 · LIVE SYNC">
          <SyncPanel />
        </Section>

        <Section title="10 · BACKUP">
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button className="btn" onClick={() => void exportBackup().then((p) => p && say("EXPORTED"))}>EXPORT JSON</button>
            <button className="btn" onClick={() => void importBackup().then((ok) => ok && say("IMPORTED")).catch((e) => say(String(e.message ?? e).slice(0, 30).toUpperCase()))}>IMPORT JSON</button>
            {dir && <button className="btn btn-ghost" onClick={() => void inv("open_target", { target: dir })}>OPEN DATA FOLDER</button>}
          </div>
          <Field label="Daily rolling backup" hint="Written to the data folder, backups/. Everything is stored locally as JSON and Markdown.">
            <Toggle on={s.backup.auto} onChange={(v) => patch("backup", { auto: v })} />
          </Field>
          <Slider label="Keep last" v={s.backup.keep} min={1} max={30} step={1} onChange={(keep) => patch("backup", { keep })} fmt={(n) => `${n}`} />
        </Section>

        <div className="label" style={{ padding: "1rem 1.2rem 1.6rem", lineHeight: 1.8 }}>
          TOPBOARD 0.1.0 · TAURI 2<br />{dir || "browser preview"}
        </div>
      </aside>
    </div>
  );
}
