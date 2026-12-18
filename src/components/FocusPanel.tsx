import { useMemo } from "react";
import { Check, Pause, Play, SkipForward } from "lucide-react";
import { useApp } from "../state/app";
import { useTick } from "../state/live";
import { Empty, Panel } from "./Panel";
import { countdown, fmtDur, startOfDay } from "../lib/util";

export function FocusPanel() {
  const tasks = useApp((s) => s.tasks);
  const pinned = useApp((s) => s.pinnedTask);
  const pomo = useApp((s) => s.pomo);
  const log = useApp((s) => s.focusLog);
  const f = useApp((s) => s.settings.focus);
  const { setPomo, toggleTask, pinTask } = useApp.getState();
  const running = pomo.phase !== "idle";
  const now = useTick(running ? 1000 : 30000);

  // pinned task, else soonest P1, else soonest due, else first open
  const task = useMemo(() => {
    const open = tasks.filter((t) => !t.done);
    const p = open.find((t) => t.id === pinned);
    if (p) return p;
    const byDue = [...open].sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity));
    return byDue.find((t) => t.pri === 1) ?? byDue[0];
  }, [tasks, pinned]);

  const todayMins = useMemo(() => {
    const d0 = startOfDay(now);
    return log.filter((l) => l.t >= d0).reduce((a, l) => a + l.mins, 0);
  }, [log, now]);

  const total = (pomo.phase === "break" ? f.brk : f.work) * 60;
  const left = running && pomo.endsAt ? Math.max(0, Math.round((pomo.endsAt - now) / 1000)) : f.work * 60;
  const frac = running ? 1 - left / total : 0;
  const c = task?.due ? countdown(task.due - now) : null;
  const open = tasks.filter((t) => !t.done);

  const start = () => setPomo({ phase: "work", endsAt: Date.now() + f.work * 60e3, taskId: task?.id, session: pomo.session, startedAt: Date.now() });
  const stop = () => setPomo({ phase: "idle", session: pomo.session });
  const skip = () => {
    if (pomo.phase === "work") {
      const mins = Math.max(0, Math.floor((Date.now() - (pomo.startedAt ?? Date.now())) / 60e3));
      if (mins >= 1) useApp.getState().logFocus({ t: Date.now(), mins, taskId: pomo.taskId });
      setPomo({ phase: "break", endsAt: Date.now() + f.brk * 60e3, session: pomo.session + 1, taskId: pomo.taskId });
    } else stop();
  };

  return (
    <Panel
      code="04"
      title="NEXT UP / FOCUS"
      right={
        open.length > 1 ? (
          <select className="input mono" value={task?.id ?? ""} onChange={(e) => pinTask(e.target.value)} style={{ width: "9rem", minHeight: "1.5rem", fontSize: "0.72rem" }} title="Choose the task to focus on">
            {open.map((t) => <option key={t.id} value={t.id}>{t.title.slice(0, 28)}</option>)}
          </select>
        ) : undefined
      }
    >
      {!task ? (
        <Empty>NOTHING OPEN<br />Add a task and it will surface here.</Empty>
      ) : (
        <div style={{ padding: "0.7rem 0.75rem", display: "grid", gap: "0.7rem" }}>
          <div style={{ display: "flex", gap: "0.7rem", alignItems: "flex-start" }}>
            <span className={`check ${task.done ? "on" : ""}`} onClick={() => toggleTask(task.id)} style={{ marginTop: "0.3rem" }} title="Mark done">
              {task.done && <Check size={12} strokeWidth={3} />}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="label">{task.list.toUpperCase()} · P{task.pri}{pinned === task.id ? " · PINNED" : ""}</div>
              <div style={{ fontSize: "1.3rem", fontWeight: 600, lineHeight: 1.2, wordBreak: "break-word" }}>{task.title}</div>
            </div>
            {c && <div className={`mono t-${c.level}`} style={{ fontSize: "1.25rem", fontWeight: 600 }}>{c.text}</div>}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.8rem" }}>
            <span className="mono" style={{ fontSize: "3rem", fontWeight: 500, letterSpacing: "-0.02em", lineHeight: 1, color: pomo.phase === "break" ? "var(--ok)" : "var(--ink)" }}>
              {fmtDur(left)}
            </span>
            <div style={{ flex: 1, display: "grid", gap: "0.3rem" }}>
              <div className="label">{pomo.phase === "idle" ? `READY · ${f.work} MIN BLOCK` : pomo.phase === "work" ? "FOCUS BLOCK" : "BREAK"}</div>
              <div className="bar"><i style={{ width: `${Math.round(frac * 100)}%`, background: pomo.phase === "break" ? "var(--ok)" : undefined }} /></div>
            </div>
          </div>

          <div style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
            {!running ? (
              <button className="btn btn-accent" onClick={start}><Play size={13} /> START</button>
            ) : (
              <>
                <button className="btn" onClick={stop}><Pause size={13} /> STOP</button>
                <button className="btn btn-ghost" onClick={skip}><SkipForward size={13} /> {pomo.phase === "work" ? "TAKE BREAK" : "SKIP"}</button>
              </>
            )}
            <span style={{ flex: 1 }} />
            <span className="label">SESSIONS {pomo.session} · TODAY <span className="mono" style={{ color: "var(--ink)" }}>{Math.floor(todayMins / 60)}H {String(todayMins % 60).padStart(2, "0")}M</span></span>
          </div>
        </div>
      )}
    </Panel>
  );
}
