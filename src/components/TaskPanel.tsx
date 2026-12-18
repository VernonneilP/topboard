import { useMemo, useState } from "react";
import {
  DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Check, Crosshair, GripVertical, Sparkles, Trash2, X } from "lucide-react";
import { runScan, useScan } from "../lib/aiscan";
import { WEB } from "../lib/env";
import { useApp } from "../state/app";
import { useTick } from "../state/live";
import { Empty, Panel } from "./Panel";
import { countdown, fmtTime, fromLocalInput, parseQuick, toLocalInput } from "../lib/util";
import type { ListId, Pri, Task } from "../lib/types";

function Row({ t, now }: { t: Task; now: number }) {
  const { toggleTask, removeTask, updateTask, pinTask } = useApp.getState();
  const pinned = useApp((s) => s.pinnedTask === t.id);
  const h24 = useApp((s) => s.settings.data.clock24);
  const [edit, setEdit] = useState(false);
  const [title, setTitle] = useState(t.title);
  const [due, setDue] = useState(toLocalInput(t.due));
  const [pri, setPri] = useState<Pri>(t.pri);
  const sortable = useSortable({ id: t.id, disabled: t.done || edit });
  const style = { transform: CSS.Transform.toString(sortable.transform), transition: sortable.transition, opacity: sortable.isDragging ? 0.6 : 1 };
  const c = t.due && !t.done ? countdown(t.due - now) : null;

  if (edit) {
    const save = () => {
      if (title.trim()) updateTask(t.id, { title: title.trim(), pri, due: fromLocalInput(due) });
      setEdit(false);
    };
    return (
      <div ref={sortable.setNodeRef} style={{ ...style, padding: "0.5rem 0.75rem", borderBottom: "1px solid var(--hair-soft)", display: "grid", gap: "0.4rem" }}>
        <input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setEdit(false); }} />
        <div style={{ display: "flex", gap: "0.4rem" }}>
          <input className="input mono" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} style={{ colorScheme: "dark" }} />
          <select className="input mono" value={pri} onChange={(e) => setPri(Number(e.target.value) as Pri)} style={{ width: "5rem" }}>
            <option value={1}>P1</option><option value={2}>P2</option><option value={3}>P3</option>
          </select>
          <button className="btn btn-accent" onClick={save}>SAVE</button>
        </div>
      </div>
    );
  }

  return (
    <div ref={sortable.setNodeRef} style={style} className="row">
      <span className="rowact" {...sortable.attributes} {...sortable.listeners} style={{ cursor: t.done ? "default" : "grab", color: "var(--ink3)", marginLeft: "-0.4rem", display: "grid" }}>
        <GripVertical size={14} />
      </span>
      <span className={`check ${t.done ? "on" : ""}`} onClick={() => toggleTask(t.id)} role="checkbox" aria-checked={t.done}>
        {t.done && <Check size={12} strokeWidth={3} />}
      </span>
      <span className={`chip chip-p${t.pri}`} style={{ opacity: t.done ? 0.4 : 1 }}>P{t.pri}</span>
      {t.ai && <span className="chip" title={`Added by AI scan: ${t.ai}`} style={{ opacity: t.done ? 0.4 : 0.9 }}>AI</span>}
      <span
        onDoubleClick={() => setEdit(true)}
        title="Double-click to edit"
        style={{ flex: 1, minWidth: 0, fontSize: "1.02rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", textDecoration: t.done ? "line-through" : "none", color: t.done ? "var(--ink3)" : "var(--ink)", fontWeight: pinned ? 600 : 400 }}
      >
        {t.title}
      </span>
      <span className="rowact" style={{ display: "flex", gap: "0.1rem" }}>
        <button className={`iconbtn ${pinned ? "on" : ""}`} title="Make this the Next Up task" onClick={() => pinTask(t.id)} style={{ opacity: 1 }}><Crosshair size={13} /></button>
        <button className="iconbtn" title="Delete" onClick={() => removeTask(t.id)}><Trash2 size={13} /></button>
      </span>
      {c ? (
        <span className={`mono t-${c.level}`} title={t.due ? new Date(t.due).toLocaleString() : ""} style={{ fontSize: "0.92rem", fontWeight: 600, minWidth: "5.6ch", textAlign: "right" }}>
          {c.text}
        </span>
      ) : (
        <span className="mono faint" style={{ fontSize: "0.8rem", minWidth: "5.6ch", textAlign: "right" }}>
          {t.done && t.doneAt ? fmtTime(t.doneAt, h24) : "—"}
        </span>
      )}
    </div>
  );
}

export function TaskPanel({ list, code }: { list: ListId; code: string }) {
  const all = useApp((s) => s.tasks);
  const addTask = useApp((s) => s.addTask);
  const moveTask = useApp((s) => s.moveTask);
  const clearDone = useApp((s) => s.clearDone);
  const now = useTick(30000);
  const [text, setText] = useState("");
  const sugg = useApp((s) => s.suggestions);
  const mine = useMemo(() => sugg.filter((x) => x.list === list), [sugg, list]);
  const scan = useScan();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const tasks = useMemo(() => all.filter((t) => t.list === list), [all, list]);
  const open = useMemo(() => tasks.filter((t) => !t.done), [tasks]);
  const done = useMemo(() => tasks.filter((t) => t.done), [tasks]);
  const preview = useMemo(() => (text.trim() ? parseQuick(text, now) : null), [text, now]);

  const submit = () => {
    const q = parseQuick(text);
    if (!q.title) return;
    addTask(list, q.title, q.pri, q.due);
    setText("");
  };
  const onEnd = (e: DragEndEvent) => {
    if (e.over && e.active.id !== e.over.id) moveTask(String(e.active.id), String(e.over.id));
  };

  return (
    <Panel
      code={code}
      title={list === "school" ? "SCHOOL" : "WORK"}
      right={
        <>
          {!WEB && <button className="btn btn-accent" title={scan.busy ? scan.msg : `AI: scan mail and files, add new tasks, tick finished ones, flag obsolete ones${scan.msg ? ` · last: ${scan.msg}` : ""}`} disabled={scan.busy} onClick={() => void runScan(true)} style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", padding: "0.2rem 0.6rem", minHeight: 0 }}>
            <Sparkles size={13} className={scan.busy ? "spin" : ""} />{scan.busy ? "SCANNING" : "AI SCAN"}
          </button>}
          <span className="label">{open.length} OPEN</span>
          {done.length > 0 && (
            <button className="iconbtn" title="Clear completed" onClick={() => clearDone(list)}><X size={14} /></button>
          )}
        </>
      }
    >
      <div style={{ padding: "0.6rem 0.75rem 0.45rem", position: "sticky", top: 0, zIndex: 2, background: "rgb(var(--tint-rgb) / 0.55)", backdropFilter: "blur(8px)" }}>
        <input
          className="input"
          value={text}
          placeholder="Add task…   !1  @fri  @5pm  @+3d"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          style={{ minHeight: "2.1rem", fontSize: "1rem" }}
        />
        {preview && preview.title && (
          <div className="mono faint" style={{ fontSize: "0.7rem", marginTop: "0.3rem", letterSpacing: "0.05em" }}>
            P{preview.pri} · {preview.due ? `DUE ${new Date(preview.due).toLocaleString("en-GB", { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).toUpperCase()}` : "NO DEADLINE"} · ENTER TO ADD
          </div>
        )}
      </div>
      {mine.length > 0 && (
        <div style={{ borderBottom: "1px solid var(--hair-soft)" }}>
          <div className="label" style={{ padding: "0.5rem 0.75rem 0.2rem", color: "var(--accent-hi)" }}>AI SUGGESTS · {mine.length}</div>
          {mine.map((x) => (
            <div key={x.id} className="row" title={x.src}>
              <span className={`chip ${x.kind === "remove" ? "chip-p1" : `chip-p${x.pri}`}`}>{x.kind === "done" ? "TICK" : x.kind === "remove" ? "REMOVE" : `P${x.pri}`}</span>
              <span style={{ flex: 1, minWidth: 0, display: "grid" }}>
                <span style={{ fontSize: "1rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{x.title}</span>
                <span className="faint" style={{ fontSize: "0.72rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {x.src}{x.due ? ` · due ${new Date(x.due).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}` : ""}
                </span>
              </span>
              <button className="iconbtn" title={x.kind === "done" ? "Mark done" : x.kind === "remove" ? "Remove task" : "Add to board"} onClick={() => useApp.getState().acceptSuggestion(x.id)} style={{ opacity: 1 }}><Check size={14} /></button>
              <button className="iconbtn" title="Dismiss" onClick={() => useApp.getState().dismissSuggestion(x.id)} style={{ opacity: 1 }}><X size={14} /></button>
            </div>
          ))}
        </div>
      )}
      {tasks.length === 0 && mine.length === 0 && <Empty>NO TASKS<br />Type above and press Enter. Double-click a row to edit, drag the grip to reorder.</Empty>}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onEnd}>
        <SortableContext items={open.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          {open.map((t) => <Row key={t.id} t={t} now={now} />)}
        </SortableContext>
      </DndContext>
      {done.length > 0 && <div className="label" style={{ padding: "0.7rem 0.75rem 0.3rem" }}>COMPLETED · {done.length}</div>}
      {done.map((t) => <Row key={t.id} t={t} now={now} />)}
    </Panel>
  );
}
