import { useMemo, useState } from "react";
import { Minus, Pencil, Plus, Trash2 } from "lucide-react";
import { useApp } from "../state/app";
import { useTick } from "../state/live";
import { Empty, Panel } from "./Panel";
import { clamp, pad, startOfDay, startOfWeek } from "../lib/util";
import type { Batch } from "../lib/types";

const SEGS = 50;

function money(cur: string, v: number) {
  return `${cur}${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function Stat({ k, v, tone }: { k: string; v: string; tone?: string }) {
  return (
    <div style={{ padding: "0.34rem 0.75rem", borderBottom: "1px solid var(--hair-soft)", borderRight: "1px solid var(--hair-soft)" }}>
      <div className="label">{k}</div>
      <div className="mono" style={{ fontSize: "1.08rem", fontWeight: 500, color: tone, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{v}</div>
    </div>
  );
}

function Editor({ b, onDone }: { b: Batch; onDone: () => void }) {
  const { updateBatch, removeBatch } = useApp.getState();
  const [f, setF] = useState({ client: b.client, label: b.label, total: String(b.total), rate: String(b.rate), currency: b.currency, done: String(b.done) });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const save = () => {
    updateBatch(b.id, {
      client: f.client, label: f.label, currency: f.currency || "$",
      total: Math.max(1, Math.round(Number(f.total) || 1)), rate: Math.max(0, Number(f.rate) || 0),
      done: Math.max(0, Math.round(Number(f.done) || 0)),
    });
    onDone();
  };
  const field = (k: keyof typeof f, label: string, mono?: boolean) => (
    <label key={k} style={{ display: "grid", gap: "0.2rem" }}>
      <span className="label">{label}</span>
      <input className={`input ${mono ? "mono" : ""}`} value={f[k]} onChange={set(k)} />
    </label>
  );
  return (
    <div style={{ padding: "0.75rem", display: "grid", gap: "0.6rem" }}>
      {field("client", "CLIENT")}
      {field("label", "BATCH LABEL")}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
        {field("total", "BATCH SIZE", true)}
        {field("done", "COMPLETED", true)}
        {field("rate", "RATE / ITEM", true)}
        {field("currency", "CURRENCY", true)}
      </div>
      <div style={{ display: "flex", gap: "0.5rem" }}>
        <button className="btn btn-accent" onClick={save}>SAVE</button>
        <button className="btn btn-ghost" onClick={onDone}>CANCEL</button>
        <span style={{ flex: 1 }} />
        <button className="btn btn-ghost t-over" onClick={() => { if (confirm("Delete this batch and its history?")) { removeBatch(b.id); onDone(); } }}><Trash2 size={13} /> DELETE</button>
      </div>
    </div>
  );
}

export function BatchPanel() {
  const batches = useApp((s) => s.batches);
  const activeId = useApp((s) => s.activeBatch);
  const goal = useApp((s) => s.settings.goals.dailyItems);
  const { addBatch, setActiveBatch, bump } = useApp.getState();
  const now = useTick(30000);
  const [custom, setCustom] = useState("");
  const [editing, setEditing] = useState(false);

  const b = batches.find((x) => x.id === activeId) ?? batches[0];

  const stats = useMemo(() => {
    if (!b) return null;
    const day0 = startOfDay(now);
    const week0 = startOfWeek(now);
    let today = 0, week = 0, hour = 0;
    const perDay = new Array(7).fill(0) as number[];
    for (const batch of batches) {
      for (const e of batch.log) {
        if (e.t >= week0) week += e.n * batch.rate;
        if (batch.id !== b.id) continue;
        if (e.t >= day0) today += e.n;
        if (e.t >= now - 3600e3) hour += e.n;
        const age = Math.floor((day0 - startOfDay(e.t)) / 86400e3);
        if (age >= 0 && age < 7) perDay[6 - age] += e.n;
      }
    }
    const rem = Math.max(0, b.total - b.done);
    const etaH = hour > 0 ? rem / hour : null;
    return { today, week, hour, perDay, rem, etaH };
  }, [b, batches, now]);

  if (!b || !stats) {
    return (
      <Panel code="03" title="BATCH / QUOTA" right={<button className="iconbtn" title="New batch" onClick={() => addBatch({})}><Plus size={15} /></button>}>
        <Empty>NO BATCH YET<br />Create one to track items against a quota.</Empty>
      </Panel>
    );
  }

  const pct = clamp(b.done / Math.max(1, b.total), 0, 1);
  const filled = Math.floor(pct * SEGS + 0.0001);
  const earned = b.done * b.rate;
  const maxDay = Math.max(1, ...stats.perDay);
  const eta = stats.etaH === null ? "—" : stats.etaH < 1 ? `${pad(stats.etaH * 60)}M` : `${Math.floor(stats.etaH)}H ${pad((stats.etaH % 1) * 60)}M`;
  const finishAt = stats.etaH === null ? "" : new Date(now + stats.etaH * 3600e3).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const add = (n: number) => bump(b.id, n);
  const submitCustom = () => {
    const n = Math.round(Number(custom));
    if (n) add(n);
    setCustom("");
  };

  return (
    <Panel
      code="03"
      title="BATCH / QUOTA"
      right={
        <>
          {batches.length > 1 && (
            <select className="input mono" value={b.id} onChange={(e) => setActiveBatch(e.target.value)} style={{ width: "9rem", minHeight: "1.5rem", fontSize: "0.72rem" }}>
              {batches.map((x) => <option key={x.id} value={x.id}>{x.client} · {x.label}</option>)}
            </select>
          )}
          <button className={`iconbtn ${editing ? "on" : ""}`} title="Edit batch" onClick={() => setEditing(!editing)}><Pencil size={14} /></button>
          <button className="iconbtn" title="New batch" onClick={() => { addBatch({}); setEditing(true); }}><Plus size={15} /></button>
        </>
      }
    >
      {editing ? (
        <Editor b={b} onDone={() => setEditing(false)} />
      ) : (
        <>
          <div style={{ padding: "0.5rem 0.75rem 0.1rem", display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <div>
              <div className="label">ACTIVE CLIENT</div>
              <div style={{ fontSize: "1.35rem", fontWeight: 600, lineHeight: 1.15 }}>{b.client}</div>
              <div className="dim-text" style={{ fontSize: "0.85rem" }}>{b.label}</div>
            </div>
            <div className="mono" style={{ fontSize: "1.6rem", color: "var(--accent-hi)", fontWeight: 600 }}>{Math.round(pct * 100)}%</div>
          </div>
          <div style={{ padding: "0.2rem 0.75rem", display: "flex", alignItems: "baseline", gap: "0.5rem" }}>
            <span className="mono" style={{ fontSize: "3.1rem", fontWeight: 500, letterSpacing: "-0.03em", lineHeight: 1.05 }}>{b.done}</span>
            <span className="mono dim-text" style={{ fontSize: "1.5rem" }}>/ {b.total}</span>
          </div>
          <div style={{ padding: "0.1rem 0.75rem 0.55rem" }}>
            <div className="seg" style={{ gridTemplateColumns: `repeat(${SEGS}, 1fr)` }}>
              {Array.from({ length: SEGS }, (_, i) => <i key={i} className={i < filled ? "f" : ""} />)}
            </div>
          </div>
          <div style={{ padding: "0 0.75rem 0.55rem", display: "flex", gap: "0.4rem" }}>
            <button className="btn" onClick={() => add(-1)} title="Undo one"><Minus size={13} /></button>
            <button className="btn btn-accent" style={{ flex: 1, fontSize: "0.95rem" }} onClick={() => add(1)}>+1</button>
            <button className="btn btn-accent" style={{ flex: 1, fontSize: "0.95rem" }} onClick={() => add(10)}>+10</button>
            <input className="input mono" value={custom} placeholder="±N" inputMode="numeric" onChange={(e) => setCustom(e.target.value.replace(/[^\d-]/g, ""))} onKeyDown={(e) => e.key === "Enter" && submitCustom()} style={{ width: "4.2rem", textAlign: "center" }} />
            <button className="btn" onClick={submitCustom}>ADD</button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", borderTop: "1px solid var(--hair-soft)" }}>
            <Stat k="REMAINING" v={String(stats.rem)} />
            <Stat k="RATE / ITEM" v={b.rate ? money(b.currency, b.rate) : "—"} />
            <Stat k="EARNED" v={b.rate ? money(b.currency, earned) : "—"} tone="var(--accent-hi)" />
            <Stat k="BATCH TOTAL" v={b.rate ? money(b.currency, b.total * b.rate) : "—"} />
            <Stat k="TODAY" v={`${stats.today}${b.rate ? ` · ${money(b.currency, stats.today * b.rate)}` : ""}`} />
            <Stat k="WEEK (ALL)" v={money(b.currency, stats.week)} />
            <Stat k="PACE / HR" v={stats.hour ? String(stats.hour) : "—"} />
            <Stat k="ETA" v={stats.etaH === null ? "—" : `${eta} · ${finishAt}`} />
          </div>
          {goal > 0 && (
            <div style={{ padding: "0.6rem 0.75rem 0" }}>
              <div className="label" style={{ display: "flex", justifyContent: "space-between" }}>
                <span>DAILY GOAL</span><span className="mono">{stats.today}/{goal}</span>
              </div>
              <div className={`bar ${stats.today >= goal ? "" : ""}`} style={{ marginTop: "0.3rem" }}><i style={{ width: `${clamp((stats.today / goal) * 100, 0, 100)}%` }} /></div>
            </div>
          )}
          <div style={{ padding: "0.5rem 0.75rem 0.6rem" }}>
            <div className="label" style={{ marginBottom: "0.3rem" }}>LAST 7 DAYS · ITEMS</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: "4px", alignItems: "end", height: "2rem" }}>
              {stats.perDay.map((n, i) => (
                <div key={i} title={`${n}`} style={{ height: `${Math.max(6, (n / maxDay) * 100)}%`, background: i === 6 ? "var(--accent)" : "rgb(255 255 255 / 0.2)", borderRadius: "1px" }} />
              ))}
            </div>
          </div>
        </>
      )}
    </Panel>
  );
}
