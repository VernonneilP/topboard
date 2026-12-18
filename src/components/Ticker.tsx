import { useMemo } from "react";
import { useApp } from "../state/app";
import { useTick } from "../state/live";
import { countdown } from "../lib/util";

export function Ticker() {
  const tasks = useApp((s) => s.tasks);
  const milestones = useApp((s) => s.milestones);
  const now = useTick(30000);

  const { items, over } = useMemo(() => {
    const hi = now + 7 * 86400e3;
    const list: { id: string; tag: string; title: string; due: number; tone: string }[] = [];
    for (const t of tasks) if (!t.done && t.due && t.due <= hi) list.push({ id: t.id, tag: `P${t.pri}`, title: t.title, due: t.due, tone: t.list });
    for (const m of milestones) if (m.date <= hi && m.date > now - 86400e3) list.push({ id: m.id, tag: "MS", title: m.title, due: m.date, tone: "ms" });
    list.sort((a, b) => a.due - b.due);
    return { items: list, over: list.filter((i) => i.due < now).length };
  }, [tasks, milestones, now]);

  return (
    <div className="glass" style={{ display: "flex", alignItems: "center", height: "2.5rem", flex: "none", overflow: "hidden" }}>
      <div className="label" style={{ padding: "0 1rem", color: "var(--accent-hi)", borderRight: "1px solid var(--hair-soft)", height: "100%", display: "grid", placeItems: "center" }}>
        DUE ≤ 7D
      </div>
      <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", overflow: "hidden", whiteSpace: "nowrap" }}>
        {items.length === 0 && <span className="label" style={{ padding: "0 1rem" }}>NOTHING DUE IN THE NEXT 7 DAYS</span>}
        {items.map((it) => {
          const c = countdown(it.due - now);
          return (
            <span key={it.id} style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem", padding: "0 1rem", borderRight: "1px solid var(--hair-soft)", height: "100%", flex: "none" }}>
              <span className={`chip ${it.tag === "P1" ? "chip-p1" : it.tag === "P2" ? "chip-p2" : "chip-p3"}`}>{it.tag}</span>
              <span style={{ fontSize: "0.9rem", maxWidth: "22rem", overflow: "hidden", textOverflow: "ellipsis" }}>{it.title}</span>
              <span className={`mono t-${c.level}`} style={{ fontSize: "0.85rem", fontWeight: 600 }}>{c.text}</span>
            </span>
          );
        })}
      </div>
      {over > 0 && (
        <div className="label t-over" style={{ padding: "0 1rem", borderLeft: "1px solid var(--hair-soft)", height: "100%", display: "grid", placeItems: "center" }}>
          {over} OVERDUE
        </div>
      )}
    </div>
  );
}
