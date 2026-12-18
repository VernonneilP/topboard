import { useMemo } from "react";
import { Moon } from "lucide-react";
import { useApp } from "../state/app";
import { useLive, useTick } from "../state/live";
import { agenda, nowNext } from "../lib/agenda";
import { countdown, fmtDur, fmtTime, pad } from "../lib/util";

/** Cinema / Dim Mode: near-black canvas, one low-glare ambient strip. No blur, minimal repaint. */
export function DimStrip({ shift }: { shift: { x: number; y: number } }) {
  const level = useApp((s) => s.settings.auto.dimLevel);
  const h24 = useApp((s) => s.settings.data.clock24);
  const cal = useApp((s) => s.calCache);
  const blocks = useApp((s) => s.blocks);
  const pomo = useApp((s) => s.pomo);
  const tasks = useApp((s) => s.tasks);
  const batch = useApp((s) => s.batches.find((b) => b.id === s.activeBatch) ?? s.batches[0]);
  const media = useLive((s) => s.media);
  const fs = useLive((s) => s.fsActive);
  const toggleDim = useLive((s) => s.toggleDim);
  const now = useTick(10000);
  const running = pomo.phase !== "idle" && pomo.endsAt;
  const sec = useTick(running ? 1000 : 60000);
  const d = new Date(now);

  const { current, upcoming } = useMemo(() => nowNext(agenda(cal, blocks, now, 2), now), [cal, blocks, now]);
  const next = current ?? upcoming[0];
  const due = useMemo(
    () => tasks.filter((t) => !t.done && t.due).sort((a, b) => a.due! - b.due!)[0],
    [tasks],
  );

  let status = "";
  if (running && pomo.endsAt) status = `${pomo.phase === "work" ? "FOCUS" : "BREAK"} ${fmtDur(Math.max(0, (pomo.endsAt - sec) / 1000))}`;
  else if (next) status = `${current ? "NOW" : "NEXT"} ${fmtTime(next.start, h24)} ${next.title}`;
  else if (due) status = `DUE ${countdown(due.due! - now).text} ${due.title}`;

  const playing = media?.has && media.status === "playing";
  const dotColor = running ? "var(--accent)" : fs ? "var(--ok)" : "var(--ink3)";

  return (
    <div onDoubleClick={toggleDim} title="Double-click to leave Cinema Mode" style={{ position: "absolute", inset: 0, background: "#000", display: "grid", alignContent: "center" }}>
      <div style={{ opacity: level, transform: `translate(${shift.x}px, ${shift.y}px)`, borderTop: "1px solid var(--hair-soft)", borderBottom: "1px solid var(--hair-soft)", display: "flex", alignItems: "center", gap: "2.4rem", padding: "1.6rem 3rem" }}>
        <div className="mono" style={{ fontSize: "6rem", fontWeight: 400, letterSpacing: "-0.04em", lineHeight: 1 }}>
          {h24 ? pad(d.getHours()) : d.getHours() % 12 || 12}<span style={{ color: "var(--accent)" }}>:</span>{pad(d.getMinutes())}
        </div>
        <div style={{ flex: 1, minWidth: 0, display: "grid", gap: "0.5rem", borderLeft: "1px solid var(--hair-soft)", paddingLeft: "2rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.7rem" }}>
            <i className="dot" style={{ background: dotColor }} />
            <span className="mono" style={{ fontSize: "1.3rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{status || "ALL CLEAR"}</span>
          </div>
          {batch && (
            <div className="mono dim-text" style={{ fontSize: "1rem" }}>
              {batch.client.toUpperCase()} · {batch.done} / {batch.total}
              <span style={{ marginLeft: "0.8rem" }}>{Math.round((batch.done / Math.max(1, batch.total)) * 100)}%</span>
            </div>
          )}
        </div>
        <div style={{ width: "28rem", flex: "none", minWidth: 0, borderLeft: "1px solid var(--hair-soft)", paddingLeft: "2rem" }}>
          <div className="label" style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            {playing ? "NOW PLAYING" : <><Moon size={11} /> CINEMA MODE</>}
          </div>
          {media?.has ? (
            <>
              <div style={{ fontSize: "1.25rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{media.title}</div>
              <div className="dim-text" style={{ fontSize: "0.95rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{media.artist}</div>
            </>
          ) : (
            <div className="faint" style={{ fontSize: "1rem" }}>Nothing playing</div>
          )}
        </div>
      </div>
    </div>
  );
}
