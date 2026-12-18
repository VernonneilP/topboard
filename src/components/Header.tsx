import { useMemo, useState } from "react";
import {
  Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun,
  BrushCleaning, Lock, Minus, Moon, SlidersHorizontal, Sun, Unlock, Droplets, Wind,
} from "lucide-react";
import { useApp } from "../state/app";
import { useLive, useTick } from "../state/live";
import { win } from "../lib/tauri";
import { WEB } from "../lib/env";
import { SyncDot, SyncPanel } from "./SyncPanel";
import { tidy } from "../lib/tidy";
import { agenda, nowNext } from "../lib/agenda";
import { countdown, DAYS, fmtTime, isoWeek, pad } from "../lib/util";
import { wmo, type WxIcon } from "../lib/weather";

const WX: Record<WxIcon, typeof Sun> = {
  sun: Sun, moon: Moon, "cloud-sun": CloudSun, "cloud-moon": CloudMoon, cloud: Cloud,
  fog: CloudFog, drizzle: CloudDrizzle, rain: CloudRain, snow: CloudSnow, storm: CloudLightning,
};

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

function Clock() {
  const now = useTick(1000);
  const h24 = useApp((s) => s.settings.data.clock24);
  const d = new Date(now);
  const h = h24 ? pad(d.getHours()) : String(d.getHours() % 12 || 12);
  return (
    <div className="drag" data-tauri-drag-region style={{ padding: "0 1.4rem", display: "flex", alignItems: "baseline", gap: "0.5rem" }}>
      <span className="mono" style={{ fontSize: "4rem", fontWeight: 500, letterSpacing: "-0.03em", lineHeight: 1 }}>
        {h}<span style={{ color: "var(--accent-hi)" }}>:</span>{pad(d.getMinutes())}
      </span>
      <span className="mono dim-text" style={{ fontSize: "1.5rem", minWidth: "2ch" }}>{pad(d.getSeconds())}</span>
      {!h24 && <span className="label">{d.getHours() >= 12 ? "PM" : "AM"}</span>}
    </div>
  );
}

function DateBlock() {
  const now = useTick(30000);
  const d = new Date(now);
  return (
    <div className="drag" data-tauri-drag-region style={{ padding: "0 1.2rem", borderLeft: "1px solid var(--hair-soft)", display: "grid", alignContent: "center", gap: "0.2rem" }}>
      <div className="mono" style={{ fontSize: "1.25rem", fontWeight: 500, letterSpacing: "0.02em" }}>
        {DAYS[d.getDay()]} {pad(d.getDate())} {MONTHS[d.getMonth()]}
      </div>
      <div className="label">{d.getFullYear()} · WEEK {pad(isoWeek(d))}</div>
    </div>
  );
}

function WorldClock() {
  const tz = useApp((s) => s.settings.data.secondTz);
  const h24 = useApp((s) => s.settings.data.clock24);
  const now = useTick(15000);
  if (!tz) return null;
  let t = "--:--";
  try { t = fmtTime(now, h24, tz); } catch { /* bad tz */ }
  return (
    <div className="drag" data-tauri-drag-region style={{ padding: "0 1.2rem", borderLeft: "1px solid var(--hair-soft)", display: "grid", alignContent: "center", gap: "0.15rem" }}>
      <div className="mono" style={{ fontSize: "1.5rem" }}>{t}</div>
      <div className="label">{tz.split("/").pop()?.replace(/_/g, " ")}</div>
    </div>
  );
}

function Agenda() {
  const cal = useApp((s) => s.calCache);
  const blocks = useApp((s) => s.blocks);
  const h24 = useApp((s) => s.settings.data.clock24);
  const now = useTick(30000);
  const { current, upcoming } = useMemo(() => nowNext(agenda(cal, blocks, now, 3), now), [cal, blocks, now]);
  const cells = [
    ...(current ? [{ tag: "NOW", e: current, active: true }] : []),
    ...upcoming.slice(0, current ? 2 : 3).map((e, i) => ({ tag: !current && i === 0 ? "NEXT" : "THEN", e, active: false })),
  ];
  return (
    <div className="drag" data-tauri-drag-region style={{ flex: 1, minWidth: 0, borderLeft: "1px solid var(--hair-soft)", display: "flex" }}>
      {cells.length === 0 ? (
        <div style={{ padding: "0 1.2rem", display: "grid", alignContent: "center" }}>
          <div className="label">SCHEDULE</div>
          <div className="dim-text" style={{ fontSize: "0.95rem" }}>Nothing scheduled in the next 3 days</div>
        </div>
      ) : (
        cells.map(({ tag, e, active }) => (
          <div key={e.id} style={{ flex: "1 1 0", minWidth: 0, padding: "0 1rem", borderRight: "1px solid var(--hair-soft)", display: "grid", alignContent: "center", gap: "0.15rem", position: "relative" }}>
            {active && <i style={{ position: "absolute", left: 0, top: "22%", bottom: "22%", width: "3px", background: "var(--accent)" }} />}
            <div className="label" style={{ color: active ? "var(--accent-hi)" : undefined }}>
              {tag} · {fmtTime(e.start, h24)}–{fmtTime(e.end, h24)}
            </div>
            <div style={{ fontSize: "1.05rem", fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{e.title}</div>
            <div className="mono dim-text" style={{ fontSize: "0.78rem" }}>
              {active ? `ENDS IN ${countdown(e.end - now).text}` : `IN ${countdown(e.start - now).text}`}
              {e.where ? ` · ${e.where}` : ""}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

function Weather() {
  const w = useApp((s) => s.weatherCache);
  const units = useApp((s) => s.settings.data.units);
  if (!w) {
    return (
      <div style={{ padding: "0 1.2rem", borderLeft: "1px solid var(--hair-soft)", display: "grid", alignContent: "center", minWidth: "10rem" }}>
        <div className="label">WEATHER</div>
        <div className="faint" style={{ fontSize: "0.85rem" }}>loading…</div>
      </div>
    );
  }
  const info = wmo(w.code, w.isDay);
  const Icon = WX[info.icon];
  const u = units === "c" ? "°" : "°F";
  return (
    <div className="drag" data-tauri-drag-region style={{ padding: "0 1.2rem", borderLeft: "1px solid var(--hair-soft)", display: "flex", alignItems: "center", gap: "0.8rem" }}>
      <Icon size={34} strokeWidth={1.25} style={{ color: "var(--accent-hi)" }} />
      <div style={{ display: "grid", gap: "0.1rem" }}>
        <div className="mono" style={{ fontSize: "1.75rem", fontWeight: 500, lineHeight: 1 }}>{Math.round(w.temp)}{u}</div>
        <div className="label">{w.city} · {info.label}</div>
        <div className="mono faint" style={{ fontSize: "0.7rem", display: "flex", gap: "0.6rem" }}>
          <span>{Math.round(w.hi)}/{Math.round(w.lo)}</span>
          <span><Droplets size={10} style={{ display: "inline", verticalAlign: "-1px" }} /> {w.rain}%</span>
          <span><Wind size={10} style={{ display: "inline", verticalAlign: "-1px" }} /> {Math.round(w.wind)}</span>
        </div>
      </div>
    </div>
  );
}

function Controls() {
  const locked = useApp((s) => s.settings.window.locked);
  const patch = useApp((s) => s.patchSettings);
  const toggleDim = useLive((s) => s.toggleDim);
  const openSettings = useLive((s) => s.openSettings);
  const [syncOpen, setSyncOpen] = useState(false);
  if (WEB) {
    return (
      <div style={{ padding: "0 0.9rem", borderLeft: "1px solid var(--hair-soft)", display: "flex", alignItems: "center", gap: "0.2rem", position: "relative" }}>
        <button className="iconbtn" title="Tidy the board" onClick={tidy}><BrushCleaning size={16} /></button>
        <SyncDot onClick={() => setSyncOpen((o) => !o)} />
        {syncOpen && <div className="sync-pop nodrag"><SyncPanel /></div>}
      </div>
    );
  }
  return (
    <div style={{ padding: "0 0.9rem", borderLeft: "1px solid var(--hair-soft)", display: "flex", alignItems: "center", gap: "0.2rem" }}>
      <button className="iconbtn" title="Tidy the board" onClick={tidy}><BrushCleaning size={16} /></button>
      <SyncDot onClick={() => openSettings(true)} />
      <button className="iconbtn" title="Cinema mode" onClick={toggleDim}><Moon size={16} /></button>
      <button className="iconbtn" title="Settings" onClick={() => openSettings(true)}><SlidersHorizontal size={16} /></button>
      <button className={`iconbtn ${locked ? "on" : ""}`} title={locked ? "Unlock window drag" : "Lock window in place"} onClick={() => patch("window", { locked: !locked })}>
        {locked ? <Lock size={16} /> : <Unlock size={16} />}
      </button>
      <button className="iconbtn" title="Hide to tray" onClick={() => void win()?.hide().then(() => useLive.getState().setVisible(false))}><Minus size={16} /></button>
    </div>
  );
}

export function Header() {
  const locked = useApp((s) => s.settings.window.locked);
  const m = useApp((s) => s.settings.modules);
  return (
    <header className="glass" data-tauri-drag-region={locked ? undefined : true} style={{ display: "flex", alignItems: "stretch", overflow: "hidden", flex: "none", height: "6rem" }}>
      <Clock />
      <DateBlock />
      {m.worldclock && <WorldClock />}
      {m.calendar ? <Agenda /> : <div style={{ flex: 1 }} data-tauri-drag-region />}
      {m.weather && <Weather />}
      <Controls />
    </header>
  );
}
