// Claude inbox: a small, one-way mailbox at claude_inbox/<id> in the same Firebase database. Claude (or any
// script) adds an entry over the REST API; every signed-in TopBoard (PC app, web app, phone) listens, checks the
// entry's shape, and the first one to claim it applies it. Nothing else can be done through it.
// Format and examples: CLAUDE_INBOX.md.
//
//   task_add   { type, list: "school"|"work", title, pri?: 1|2|3, due?: "YYYY-MM-DD" | "YYYY-MM-DDTHH:MM" }
//   task_done  { type, list: "school"|"work", title }   ticks the one open task whose title matches
//   batch      { type, done, total? }                    sets the Komune batch count
//   note       { type, text }                            pins a sticky note on the cork board
//   every type may also carry  from?: string, t?: number
//
// Applying is marked at claude_inbox/<id>/applied = { at, by, ok, result } inside a transaction, so an entry is
// applied once even when several screens are open.
import { onChildAdded, ref, runTransaction, update, type Database, type Unsubscribe } from "firebase/database";
import { useApp } from "../state/app";
import { NOTE_COLORS } from "./cork";
import type { ListId, Pri } from "./types";

const INBOX = "claude_inbox";

type Entry =
  | { type: "task_add"; list: ListId; title: string; pri: Pri; due?: number }
  | { type: "task_done"; list: ListId; title: string }
  | { type: "batch"; done: number; total?: number }
  | { type: "note"; text: string };

const COMMON = ["type", "from", "t"];
const FIELDS: Record<Entry["type"], string[]> = {
  task_add: ["list", "title", "pri", "due"],
  task_done: ["list", "title"],
  batch: ["done", "total"],
  note: ["text"],
};

const str = (v: unknown, max: number) => typeof v === "string" && v.trim().length > 0 && v.length <= max;
const int = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

/** "2026-12-21" (end of that day, local time) or "2026-12-21T17:00" → ms; anything else → NaN. */
function parseDue(s: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(s);
  if (!m) return NaN;
  const [y, mo, d] = [+m[1], +m[2] - 1, +m[3]];
  const dt = m[4] ? new Date(y, mo, d, +m[4], +m[5]) : new Date(y, mo, d, 23, 59);
  return dt.getFullYear() === y && dt.getMonth() === mo && dt.getDate() === d ? dt.getTime() : NaN;
}

/** The whole shape check. Returns the entry to apply, or why it was refused. */
function check(v: unknown): { e: Entry } | { why: string } {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { why: "not an object" };
  const o = v as Record<string, unknown>;
  const type = o.type as Entry["type"];
  if (!(type in FIELDS)) return { why: "unknown type" };
  const extra = Object.keys(o).filter((k) => k !== "applied" && !COMMON.includes(k) && !FIELDS[type].includes(k));
  if (extra.length) return { why: `unexpected field ${extra[0]}` };
  if (o.from !== undefined && !str(o.from, 40)) return { why: "bad from" };
  if (o.t !== undefined && typeof o.t !== "number") return { why: "bad t" };
  const list = o.list === "school" || o.list === "work" ? (o.list as ListId) : null;
  const title = typeof o.title === "string" ? o.title.trim() : "";
  if (type === "task_add" || type === "task_done") {
    if (!list) return { why: "list must be school or work" };
    if (!str(o.title, 140)) return { why: "title must be 1-140 characters" };
  }
  switch (type) {
    case "task_add": {
      if (o.pri !== undefined && !int(o.pri, 1, 3)) return { why: "pri must be 1, 2 or 3" };
      let due: number | undefined;
      if (o.due !== undefined) {
        due = typeof o.due === "string" ? parseDue(o.due) : NaN;
        if (Number.isNaN(due)) return { why: "due must be YYYY-MM-DD or YYYY-MM-DDTHH:MM" };
      }
      return { e: { type, list: list!, title, pri: (o.pri as Pri | undefined) ?? 2, due } };
    }
    case "task_done":
      return { e: { type, list: list!, title } };
    case "batch":
      if (!int(o.done, 0, 100000)) return { why: "done must be a whole number 0-100000" };
      if (o.total !== undefined && !int(o.total, 1, 100000)) return { why: "total must be a whole number 1-100000" };
      if (o.total !== undefined && (o.done as number) > (o.total as number)) return { why: "done is more than total" };
      return { e: { type, done: o.done as number, total: o.total as number | undefined } };
    case "note":
      if (!str(o.text, 280)) return { why: "text must be 1-280 characters" };
      return { e: { type, text: (o.text as string).trim() } };
  }
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Apply a checked entry to the board. Returns [applied?, short result]. */
function applyEntry(e: Entry): [boolean, string] {
  const s = useApp.getState();
  switch (e.type) {
    case "task_add": {
      if (s.tasks.some((t) => t.list === e.list && !t.done && norm(t.title) === norm(e.title))) return [false, "already on the list"];
      s.addTask(e.list, e.title, e.pri, e.due);
      return [true, `added to ${e.list}`];
    }
    case "task_done": {
      const open = s.tasks.filter((t) => t.list === e.list && !t.done);
      const q = norm(e.title);
      let hit = open.filter((t) => norm(t.title) === q);
      if (!hit.length) hit = open.filter((t) => norm(t.title).includes(q));
      if (hit.length !== 1) return [false, hit.length ? `${hit.length} open tasks match, be more specific` : "no open task matches"];
      s.toggleTask(hit[0].id);
      return [true, `ticked in ${e.list}`];
    }
    case "batch": {
      const komune = s.batches.filter((b) => /komune/i.test(b.client));
      const b = komune.find((x) => x.id === s.activeBatch) ?? komune[komune.length - 1];
      if (!b) return [false, "no Komune batch on the board"];
      const total = e.total ?? b.total;
      if (e.done > total) return [false, `done is more than the batch total ${total}`];
      if (e.total !== undefined && e.total !== b.total) s.updateBatch(b.id, { total: e.total });
      if (e.done !== b.done) s.bump(b.id, e.done - b.done); // logged like a click, so pace stays right
      return [true, `Komune ${e.done}/${total}`];
    }
    case "note": {
      const k = s.board.notes.length;
      s.addNote({ x: 41 + (k % 5) * 2.5, y: 75 + (k % 4) * 2, rot: ((k * 37) % 9) - 4, color: NOTE_COLORS[k % NOTE_COLORS.length], text: e.text });
      return [true, "note pinned"];
    }
  }
}

/** Listen for inbox entries. Call once the board has merged with the database, so matches see the real lists. */
export function listenInbox(db: Database, device: string): Unsubscribe {
  const busy = new Set<string>();
  return onChildAdded(ref(db, INBOX), (snap) => {
    const id = snap.key;
    const v = snap.val() as Record<string, unknown> | null;
    if (!id || !v || v.applied || busy.has(id)) return;
    busy.add(id);
    const at = Date.now();
    // claim it: only the first screen to write `applied` goes on to apply it
    void runTransaction(ref(db, `${INBOX}/${id}/applied`), (cur) => (cur ? undefined : { at, by: device, ok: false, result: "applying" }), { applyLocally: false })
      .then(async (tx) => {
        if (!tx.committed) return;
        const c = check(v);
        let ok = false, result: string;
        if ("why" in c) result = `ignored: ${c.why}`;
        else {
          try { [ok, result] = applyEntry(c.e); } catch (err) { result = `failed: ${(err as Error)?.message ?? err}`; }
        }
        await update(ref(db, `${INBOX}/${id}/applied`), { ok, result });
      })
      .catch(() => {})
      .finally(() => busy.delete(id));
  });
}
