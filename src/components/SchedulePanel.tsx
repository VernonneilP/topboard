import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useApp } from "../state/app";
import { useTick } from "../state/live";
import { Empty, Panel } from "./Panel";
import { agenda } from "../lib/agenda";
import { countdown, DAYS, fmtTime, fromLocalInput, startOfDay } from "../lib/util";

type Tab = "today" | "week" | "count";
const ORDER = [1, 2, 3, 4, 5, 6, 0];

function Today() {
  const cal = useApp((s) => s.calCache);
  const blocks = useApp((s) => s.blocks);
  const h24 = useApp((s) => s.settings.data.clock24);
  const hasIcs = useApp((s) => !!s.settings.data.icsUrl);
  const now = useTick(30000);
  const list = useMemo(() => agenda(cal, blocks, now, 2), [cal, blocks, now]);
  const d1 = startOfDay(now) + 86400e3;
  const today = list.filter((e) => e.start < d1);
  const tomorrow = list.filter((e) => e.start >= d1);

  const Item = ({ e }: { e: (typeof list)[number] }) => {
    const live = e.start <= now && e.end > now;
    return (
      <div className="row" style={{ position: "relative", opacity: e.end < now ? 0.45 : 1 }}>
        {live && <i style={{ position: "absolute", left: 0, top: 6, bottom: 6, width: 3, background: "var(--accent)" }} />}
        <span className="mono" style={{ width: "6.2rem", fontSize: "0.82rem", color: live ? "var(--accent-hi)" : "var(--ink2)", flex: "none" }}>
          {e.allDay ? "ALL DAY" : `${fmtTime(e.start, h24)}–${fmtTime(e.end, h24)}`}
        </span>
        <span style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {e.title}{e.where ? <span className="faint"> · {e.where}</span> : null}
        </span>
      </div>
    );
  };

  if (list.length === 0) {
    return <Empty>NOTHING SCHEDULED<br />{hasIcs ? "Clear until tomorrow." : "Add an iCal link in Settings, or build a weekly timetable."}</Empty>;
  }
  return (
    <>
      {today.length > 0 && <div className="label" style={{ padding: "0.5rem 0.75rem 0.2rem" }}>TODAY</div>}
      {today.map((e) => <Item key={e.id} e={e} />)}
      {tomorrow.length > 0 && <div className="label" style={{ padding: "0.6rem 0.75rem 0.2rem" }}>TOMORROW</div>}
      {tomorrow.map((e) => <Item key={e.id} e={e} />)}
    </>
  );
}

function Week() {
  const blocks = useApp((s) => s.blocks);
  const { addBlock, removeBlock } = useApp.getState();
  const [f, setF] = useState({ title: "", place: "", start: "09:00", end: "10:30", days: [] as number[] });
  const add = () => {
    if (!f.title.trim() || f.days.length === 0 || f.start >= f.end) return;
    addBlock({ title: f.title.trim(), place: f.place.trim() || undefined, start: f.start, end: f.end, days: f.days });
    setF({ ...f, title: "", place: "" });
  };
  return (
    <>
      {blocks.length === 0 && <Empty>NO WEEKLY BLOCKS<br />Recurring classes or shifts work offline and feed the header.</Empty>}
      {[...blocks].sort((a, b) => a.start.localeCompare(b.start)).map((b) => (
        <div key={b.id} className="row">
          <span className="mono" style={{ width: "6.6rem", fontSize: "0.78rem", flex: "none", color: "var(--ink2)" }}>{b.start}–{b.end}</span>
          <span style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{b.title}</span>
          <span className="mono faint" style={{ fontSize: "0.68rem" }}>{ORDER.filter((d) => b.days.includes(d)).map((d) => DAYS[d][0] + DAYS[d][1]).join(" ")}</span>
          <button className="iconbtn rowact" onClick={() => removeBlock(b.id)}><Trash2 size={13} /></button>
        </div>
      ))}
      <div style={{ padding: "0.7rem 0.75rem", display: "grid", gap: "0.45rem" }}>
        <input className="input" placeholder="Block title (class, shift…)" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} onKeyDown={(e) => e.key === "Enter" && add()} />
        <div style={{ display: "flex", gap: "0.3rem" }}>
          {ORDER.map((d) => (
            <button key={d} className={`tab ${f.days.includes(d) ? "on" : ""}`} style={{ flex: 1, border: "1px solid var(--hair-soft)" }}
              onClick={() => setF({ ...f, days: f.days.includes(d) ? f.days.filter((x) => x !== d) : [...f.days, d] })}>{DAYS[d].slice(0, 2)}</button>
          ))}
        </div>
        <div style={{ display: "flex", gap: "0.4rem" }}>
          <input className="input mono" type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} style={{ colorScheme: "dark" }} />
          <input className="input mono" type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} style={{ colorScheme: "dark" }} />
          <input className="input" placeholder="Room (optional)" value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} />
          <button className="btn btn-accent" onClick={add}><Plus size={14} /></button>
        </div>
      </div>
    </>
  );
}

function Countdowns() {
  const ms = useApp((s) => s.milestones);
  const { addMilestone, removeMilestone } = useApp.getState();
  const now = useTick(30000);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const add = () => {
    const t = fromLocalInput(date);
    if (!title.trim() || !t) return;
    addMilestone(title.trim(), t);
    setTitle("");
    setDate("");
  };
  return (
    <>
      {ms.length === 0 && <Empty>NO COUNTDOWNS<br />Exams, submissions, payout dates.</Empty>}
      {[...ms].sort((a, b) => a.date - b.date).map((m) => {
        const c = countdown(m.date - now);
        return (
          <div key={m.id} className="row">
            <span style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.title}</span>
            <span className="mono faint" style={{ fontSize: "0.72rem" }}>{new Date(m.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short" }).toUpperCase()}</span>
            <span className={`mono t-${c.level}`} style={{ fontWeight: 600, minWidth: "5.6ch", textAlign: "right" }}>{c.text}</span>
            <button className="iconbtn rowact" onClick={() => removeMilestone(m.id)}><Trash2 size={13} /></button>
          </div>
        );
      })}
      <div style={{ padding: "0.7rem 0.75rem", display: "flex", gap: "0.4rem" }}>
        <input className="input" placeholder="Exam, deadline…" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <input className="input mono" type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} style={{ colorScheme: "dark", width: "13rem" }} />
        <button className="btn btn-accent" onClick={add}><Plus size={14} /></button>
      </div>
    </>
  );
}

export function SchedulePanel() {
  const [tab, setTab] = useState<Tab>("today");
  return (
    <Panel
      code="05"
      title="SCHEDULE"
      right={
        <div style={{ display: "flex", gap: "0.15rem" }}>
          {([["today", "TODAY"], ["week", "WEEKLY"], ["count", "COUNTDOWNS"]] as const).map(([k, l]) => (
            <button key={k} className={`tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>
      }
    >
      {tab === "today" && <Today />}
      {tab === "week" && <Week />}
      {tab === "count" && <Countdowns />}
    </Panel>
  );
}
