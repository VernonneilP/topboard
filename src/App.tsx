import { useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { useApp } from "./state/app";
import { useDim, useLive } from "./state/live";
import { themeVars } from "./lib/theme";
import { Runtime } from "./hooks/Runtime";
import { Header } from "./components/Header";
import { Ticker } from "./components/Ticker";
import { TaskPanel } from "./components/TaskPanel";
import { BatchPanel } from "./components/BatchPanel";
import { FocusPanel } from "./components/FocusPanel";
import { SchedulePanel } from "./components/SchedulePanel";
import { NotesPanel } from "./components/NotesPanel";
import { SnippetsPanel } from "./components/SnippetsPanel";
import { LauncherPanel } from "./components/LauncherPanel";
import { Footer } from "./components/Footer";
import { DimStrip } from "./components/DimStrip";
import { Settings } from "./components/Settings";
import { Saver, useChromeFade, useIdleMin } from "./components/Saver";
import { PaperBoard } from "./components/PaperBoard";
import { SignInScreen } from "./components/SyncPanel";
import { initSync, useSync } from "./lib/sync";
import { DEMO, WEB } from "./lib/env";

// The web app draws the board at the top monitor's size and scales it to the screen, so the layout is the
// same everywhere (pinch to zoom in on a phone). It is landscape only: a phone held upright gets the board
// turned a quarter, which also works with iPhone's rotation lock on.
const DW = 1920, DH = 1080;
function useStage() {
  const [k, setK] = useState(1);
  useLayoutEffect(() => {
    if (!WEB) return;
    const fit = () => {
      const turned = window.innerHeight > window.innerWidth;
      document.documentElement.classList.toggle("turned", turned);
      const W = turned ? window.innerHeight : window.innerWidth, H = turned ? window.innerWidth : window.innerHeight;
      setK(Math.min(W / DW, H / DH));
    };
    fit();
    window.addEventListener("resize", fit);
    window.addEventListener("orientationchange", fit);
    return () => { window.removeEventListener("resize", fit); window.removeEventListener("orientationchange", fit); };
  }, []);
  return k;
}

function Col({ w, children }: { w: number; children: ReactNode[] }) {
  const kids = children.filter(Boolean);
  if (kids.length === 0) return null;
  return (
    <div style={{ flex: `${w} 1 0`, minWidth: 0, display: "flex", flexDirection: "column", gap: "var(--gap)" }}>
      {kids}
    </div>
  );
}

const flex = (n: number) => ({ flex: `${n} 1 0`, minHeight: 0 });
const WALK = [[0, 0], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

function Board() {
  const s = useApp((st) => st.settings);
  const dim = useDim();
  const settingsOpen = useLive((st) => st.settingsOpen);
  const toast = useLive((st) => st.toast);
  const m = s.modules;
  const [step, setStep] = useState(0);

  const b = s.burnin;
  const on = s.auto.pixelShift && b.shiftMin > 0;
  useEffect(() => {
    if (!on) { setStep(0); return; }
    const id = window.setInterval(() => setStep((n) => (n + 1) % WALK.length), b.shiftMin * 60e3);
    return () => window.clearInterval(id);
  }, [on, b.shiftMin]);

  const shift = useMemo(() => {
    const k = dim ? Math.max(6, b.shiftPx) : b.shiftPx;
    return { x: WALK[step][0] * k, y: WALK[step][1] * k };
  }, [step, dim, b.shiftPx]);

  const idle = useIdleMin();
  const saverOn = b.saverMin > 0 && idle >= b.saverMin;
  const idleDim = b.idleDimMin > 0 && idle >= b.idleDimMin;
  const fade = useChromeFade(b.dimChrome);

  const sheet = s.appearance.wallpaper === "obsidian";
  const cork = WEB || s.appearance.wallpaper === "cork";
  const k = useStage();
  return (
    <div
      className={`${s.appearance.backdrop === "none" ? `wall-${s.appearance.wallpaper}` : ""} ${sheet ? "sheet" : ""} ${cork ? "cork-look" : ""} ${dim ? "dim-on" : ""}`}
      style={{
        ...themeVars(s.appearance), position: "fixed", inset: 0, overflow: "hidden", fontSize: "calc(16px * var(--ui))",
        ["--chrome" as string]: fade,
        filter: idleDim ? `brightness(${b.idleDimLevel})` : undefined,
        transition: "filter 20s",
      }}
    >
      <Runtime />
      {saverOn && <Saver />}
      {dim ? (
        <DimStrip shift={shift} />
      ) : WEB ? (
        <div className="web-stage">
          <div className="web-board" style={{ width: DW, height: DH, transform: `translate(-50%, -50%) scale(${k})` }}>
            <div style={{ position: "absolute", inset: -16 }}><PaperBoard /></div>
          </div>
        </div>
      ) : cork ? (
        // the board reaches past the screen edge so pixel shift never uncovers it
        <div style={{ position: "absolute", inset: -16, transform: `translate(${shift.x}px, ${shift.y}px)`, transition: "transform 2s" }}>
          <PaperBoard />
        </div>
      ) : (
        <div style={{ position: "absolute", inset: 0, padding: "var(--gap)", display: "flex", flexDirection: "column", gap: "var(--gap)", transform: `translate(${shift.x}px, ${shift.y}px)` }}>
          <Header />
          {m.ticker && <Ticker />}
          <main style={{ flex: 1, minHeight: 0, display: "flex", gap: "var(--gap)" }}>
            <Col w={1}>{[m.school && <TaskPanel key="s" list="school" code="01" />]}</Col>
            <Col w={1}>{[m.work && <TaskPanel key="w" list="work" code="02" />]}</Col>
            <Col w={0.95}>
              {[
                m.batch && <div key="b" style={{ ...flex(7), display: "flex" }}><BatchPanel /></div>,
                m.focus && <div key="f" style={{ ...flex(3.6), display: "flex" }}><FocusPanel /></div>,
              ].filter(Boolean)}
            </Col>
            <Col w={1.15}>
              {[
                m.schedule && <div key="c" style={{ ...flex(3.2), display: "flex" }}><SchedulePanel /></div>,
                m.notes && <div key="n" style={{ ...flex(4.6), display: "flex" }}><NotesPanel /></div>,
                m.snippets && <div key="p" style={{ ...flex(2.6), display: "flex" }}><SnippetsPanel /></div>,
                m.launcher && <div key="l" style={{ ...flex(2.6), display: "flex" }}><LauncherPanel /></div>,
              ].filter(Boolean)}
            </Col>
          </main>
          <Footer />
        </div>
      )}
      {settingsOpen && <Settings />}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

export default function App() {
  const ready = useApp((s) => s.ready);
  const sync = useSync((s) => s.state);
  const email = useSync((s) => s.email);
  useEffect(() => {
    void useApp.getState().hydrate().then(initSync);
  }, []);
  if (!ready) return null;
  // the web app shows nothing private until you sign in
  if (WEB && !DEMO && !email && sync !== "connecting" && !(import.meta.env.DEV && sync === "off")) return <SignInScreen />; // dev without sync config: show the board
  return <Board />;
}
