import { Music2, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { useApp } from "../state/app";
import { useLive, useTick } from "../state/live";
import { inv } from "../lib/tauri";
import { clamp, fmtBytes, fmtDur } from "../lib/util";

function Cell({ k, v, sub, pct, tone, w }: { k: string; v: string; sub?: string; pct?: number; tone?: "warn" | "bad"; w?: string }) {
  return (
    <div style={{ width: w, flex: w ? "none" : "1 1 0", minWidth: 0, padding: "0.55rem 1rem", borderRight: "1px solid var(--hair-soft)", display: "grid", alignContent: "center", gap: "0.18rem" }}>
      <div className="label">{k}</div>
      <div className="mono" style={{ fontSize: "1.45rem", fontWeight: 500, lineHeight: 1.05, whiteSpace: "nowrap" }}>{v}</div>
      {pct !== undefined ? <div className={`bar ${tone ?? ""}`}><i style={{ width: `${clamp(pct, 0, 100)}%` }} /></div> : <div style={{ height: "0.32rem" }} />}
      <div className="mono faint" style={{ fontSize: "0.68rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{sub ?? " "}</div>
    </div>
  );
}

const tone = (p: number) => (p >= 90 ? "bad" : p >= 75 ? "warn" : undefined);
const pct0 = (n: number) => `${Math.round(n)}%`;

function Telemetry() {
  const t = useLive((s) => s.telemetry);
  if (!t) {
    return <div className="label" style={{ flex: 1, display: "grid", placeItems: "center" }}>WAITING FOR TELEMETRY…</div>;
  }
  const ramPct = (t.ram_used / Math.max(1, t.ram_total)) * 100;
  const sys = t.disks.find((d) => /^C:/i.test(d.mount)) ?? t.disks[0];
  const diskUsed = sys ? ((sys.total - sys.free) / sys.total) * 100 : 0;
  return (
    <div style={{ display: "flex", flex: "1 1 0", minWidth: 0 }}>
      <Cell k="CPU" v={pct0(t.cpu)} pct={t.cpu} tone={tone(t.cpu)} sub={t.cpu_temp !== null ? `${Math.round(t.cpu_temp)}°C` : t.cpu_name.replace(/\s+\d+-Core.*$/, "").replace(/^AMD /, "")} />
      <Cell k="RAM" v={`${(t.ram_used / 2 ** 30).toFixed(1)}G`} pct={ramPct} tone={tone(ramPct)} sub={`${pct0(ramPct)} OF ${(t.ram_total / 2 ** 30).toFixed(0)}G`} />
      {t.gpu ? (
        <Cell k="GPU" v={pct0(t.gpu.util)} pct={t.gpu.util} tone={tone(t.gpu.util)}
          sub={`${t.gpu.temp}°C · ${(t.gpu.mem_used / 2 ** 30).toFixed(1)}/${(t.gpu.mem_total / 2 ** 30).toFixed(0)}G${t.gpu.power_w ? ` · ${Math.round(t.gpu.power_w)}W` : ""}`} />
      ) : (
        <Cell k="GPU" v="—" sub="NO NVML" />
      )}
      <Cell k="NET ↓ / ↑" v={`${fmtBytes(t.net_down)}`} sub={`↑ ${fmtBytes(t.net_up)}/s · ${t.ping !== null ? `${t.ping} ms` : "OFFLINE"}`} />
      {sys && <Cell k={`DISK ${sys.mount.replace(/[\\/]$/, "")}`} v={`${fmtBytes(sys.free)}`} pct={diskUsed} tone={tone(diskUsed)} sub={`FREE OF ${fmtBytes(sys.total)}`} />}
    </div>
  );
}

function appName(id: string) {
  const n = id.split(/[!_.]/)[0] || id;
  return n.toUpperCase().slice(0, 14);
}

function NowPlaying() {
  const m = useLive((s) => s.media);
  const playing = m?.status === "playing";
  const now = useTick(playing ? 1000 : 60000);
  const call = (a: string) => void inv("media_cmd", { action: a });

  if (!m || !m.has) {
    return (
      <div style={{ width: "40%", flex: "none", borderLeft: "1px solid var(--hair)", display: "flex", alignItems: "center", gap: "0.9rem", padding: "0 1.2rem" }}>
        <Music2 size={24} strokeWidth={1.2} className="faint" />
        <div><div className="label">NOW PLAYING</div><div className="faint" style={{ fontSize: "0.95rem" }}>Nothing playing</div></div>
      </div>
    );
  }
  const pos = clamp(m.pos + (playing ? (now - m.ts) / 1000 : 0), 0, m.dur || Infinity);
  const frac = m.dur > 0 ? pos / m.dur : 0;
  return (
    <div style={{ width: "40%", flex: "none", borderLeft: "1px solid var(--hair)", display: "flex", alignItems: "center", gap: "0.9rem", padding: "0 1.1rem 0 0.9rem", minWidth: 0 }}>
      <div style={{ width: "3.7rem", height: "3.7rem", flex: "none", borderRadius: "calc(var(--radius) * 0.5)", overflow: "hidden", background: "rgb(0 0 0 / 0.35)", border: "1px solid var(--hair)", display: "grid", placeItems: "center" }}>
        {m.thumb ? <img src={m.thumb} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <Music2 size={22} strokeWidth={1.2} className="faint" />}
      </div>
      <div style={{ flex: 1, minWidth: 0, display: "grid", gap: "0.15rem" }}>
        <div className="label">{playing ? "NOW PLAYING" : "PAUSED"} · {appName(m.app)}</div>
        <div style={{ fontSize: "1.1rem", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.title}</div>
        <div className="dim-text" style={{ fontSize: "0.88rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.artist || m.album || " "}</div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <span className="mono faint" style={{ fontSize: "0.68rem", width: "3.4ch" }}>{fmtDur(pos)}</span>
          <div className="bar" style={{ flex: 1 }}><i style={{ width: `${frac * 100}%` }} /></div>
          <span className="mono faint" style={{ fontSize: "0.68rem", width: "3.4ch", textAlign: "right" }}>{m.dur ? fmtDur(m.dur) : "--:--"}</span>
        </div>
      </div>
      <div style={{ display: "flex", gap: "0.15rem", flex: "none" }}>
        <button className="iconbtn" onClick={() => call("prev")} title="Previous"><SkipBack size={17} /></button>
        <button className="iconbtn on" onClick={() => call("toggle")} title="Play / pause" style={{ width: "2.2rem", height: "2.2rem" }}>{playing ? <Pause size={18} /> : <Play size={18} />}</button>
        <button className="iconbtn" onClick={() => call("next")} title="Next"><SkipForward size={17} /></button>
      </div>
    </div>
  );
}

export function Footer() {
  const m = useApp((s) => s.settings.modules);
  if (!m.telemetry && !m.media) return null;
  return (
    <footer className="glass" style={{ display: "flex", height: "5.5rem", flex: "none", overflow: "hidden" }}>
      {m.telemetry ? <Telemetry /> : <div style={{ flex: 1 }} />}
      {m.media && <NowPlaying />}
    </footer>
  );
}
