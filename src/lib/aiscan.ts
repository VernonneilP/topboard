import { create } from "zustand";
import { useApp, normTitle } from "../state/app";
import { useLive } from "../state/live";
import { inv, isTauri } from "./tauri";
import type { ListId, Pri, Suggestion } from "./types";

interface ScanState {
  busy: boolean;
  msg: string;
}
export const useScan = create<ScanState>(() => ({ busy: false, msg: "" }));

export interface AiAuth {
  cli: boolean;
  loggedIn: boolean;
}

export async function aiStatus(): Promise<AiAuth> {
  if (!isTauri) return { cli: false, loggedIn: false };
  try {
    const raw = await inv<string>("ai_status");
    const j = JSON.parse(raw ?? "{}") as { loggedIn?: boolean };
    return { cli: true, loggedIn: !!j.loggedIn };
  } catch {
    return { cli: false, loggedIn: false };
  }
}

function buildPrompt(): string {
  const { tasks, dismissed, suggestions } = useApp.getState();
  const open = tasks.filter((t) => !t.done).map((t) => `- id=${t.id} [${t.list}] ${t.title}`);
  const recent = tasks.filter((t) => t.done && Date.now() - (t.doneAt ?? 0) < 14 * 864e5).map((t) => `- ${t.title}`);
  const pending = suggestions.map((s) => `- ${s.title}`);
  const today = new Date();
  return `You are the task scout for TopBoard, a personal dashboard. Today is ${today.toDateString()} (${Intl.DateTimeFormat().resolvedOptions().timeZone}).
Find NEW to-do items the owner (a student who also does freelance data/annotation work) should track. You are strictly READ-ONLY: never send, reply, delete, move, create or change anything; only read.

Look at, in order:
1. Email via the Thunderbird Mail tools, all accounts, last 14 days. Include Google Classroom notifications (assignments, due dates), school/teacher emails, client or work requests, invoices, deadlines, bills, appointments. If the mail tools are unavailable, skip mail and say so in "notes".
2. Memory notes and any extra folders you were given: look at files changed in the last 14 days (assignments, briefs, requirements, to-do lists). Use Glob and Read, skip binaries and huge files.

Rules:
- Each task must be a concrete action with a clear source. Never invent anything. Skip newsletters, promos, and anything that needs no action.
- "list" is "school" for coursework/class matters, otherwise "work".
- "pri": 1 = due within 2 days or urgent, 2 = this week, 3 = later or no deadline.
- "due": local ISO like 2026-12-18T17:00 ONLY if the source gives a deadline, otherwise null.
- "source": short, e.g. "Gmail: Prof. Cruz, Lab 3 due" or "Classroom: Math HW" or "File: brief.docx".
- Also review the open tasks (listed with ids). Put an id in "done" ONLY if you saw clear evidence it is finished (e.g. a submission confirmation, "graded", a sent/paid receipt). Put an id in "remove" ONLY if it was cancelled, withdrawn or is clearly obsolete or a duplicate. Give a short "why". When unsure, leave it out.
- Do NOT repeat anything already listed below, and nothing resembling the dismissed items. At most 12 tasks.

Already on the board (open):
${open.join("\n") || "(none)"}
Recently completed:
${recent.join("\n") || "(none)"}
Already suggested and waiting:
${pending.join("\n") || "(none)"}
Dismissed by the owner (do not suggest again):
${dismissed.slice(-60).join("; ") || "(none)"}

Reply with ONLY one JSON object, no prose, no code fence:
{"tasks":[{"title":"","list":"school|work","pri":1,"due":null,"source":""}],"done":[{"id":"","why":""}],"remove":[{"id":"","why":""}],"notes":""}`;
}

function extractJson(text: string): { tasks?: unknown[]; done?: unknown[]; remove?: unknown[]; notes?: string } | null {
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(text.slice(a, b + 1));
  } catch {
    return null;
  }
}

/** Turn Claude's reply into cleaned, de-duplicated items. Exported for testing. */
export function parseScan(envelope: string): { items: Omit<Suggestion, "id">[]; notes: string; error?: string } {
  let env: { is_error?: boolean; result?: string; api_error?: string };
  try {
    env = JSON.parse(envelope);
  } catch {
    return { items: [], notes: "", error: "unreadable reply" };
  }
  if (env.is_error) {
    const r = String(env.result ?? env.api_error ?? "failed");
    return { items: [], notes: "", error: /not logged in/i.test(r) ? "Claude Code is not signed in" : r.slice(0, 120) };
  }
  const j = extractJson(String(env.result ?? ""));
  if (!j || !Array.isArray(j.tasks)) return { items: [], notes: "", error: "no task list in reply" };

  const st = useApp.getState();
  const seen = new Set<string>([
    ...st.tasks.map((t) => normTitle(t.title)),
    ...st.suggestions.map((t) => normTitle(t.title)),
    ...st.dismissed,
  ]);
  const items: Omit<Suggestion, "id">[] = [];
  for (const raw of j.tasks.slice(0, 12)) {
    const r = raw as Record<string, unknown>;
    const title = String(r.title ?? "").trim().slice(0, 140);
    const key = normTitle(title);
    if (!title || seen.has(key)) continue;
    seen.add(key);
    const list: ListId = r.list === "school" ? "school" : "work";
    const pri = ([1, 2, 3].includes(Number(r.pri)) ? Number(r.pri) : 3) as Pri;
    const d = typeof r.due === "string" ? new Date(r.due).getTime() : NaN;
    items.push({ list, title, pri, due: Number.isFinite(d) ? d : undefined, src: String(r.source ?? "AI scan").slice(0, 80) });
  }
  const open = new Map(st.tasks.filter((t) => !t.done).map((t) => [t.id, t]));
  const queued = new Set(st.suggestions.map((x) => `${x.kind}:${x.taskId}`));
  for (const [kind, arr] of [["done", j.done], ["remove", j.remove]] as const) {
    if (!Array.isArray(arr)) continue;
    for (const raw of arr.slice(0, 20)) {
      const r = raw as Record<string, unknown>;
      const t = open.get(String(r.id ?? ""));
      if (!t || queued.has(`${kind}:${t.id}`)) continue;
      items.push({ kind, taskId: t.id, list: t.list, title: t.title, pri: t.pri, src: String(r.why ?? "AI scan").slice(0, 80) });
    }
  }
  return { items, notes: String(j.notes ?? "") };
}

export async function runScan(manual: boolean): Promise<void> {
  const scan = useScan.getState();
  if (scan.busy) return;
  const say = useLive.getState().say;
  if (!isTauri) {
    useScan.setState({ msg: "Only works in the desktop app" });
    return;
  }
  useScan.setState({ busy: true, msg: "Scanning mail and files…" });
  try {
    const s = useApp.getState().settings.ai;
    const auth = await aiStatus();
    if (!auth.cli) throw new Error("Claude Code not found on this PC");
    if (!auth.loggedIn) throw new Error("Claude Code is not signed in. Run: claude auth login");
    const dirs = [...s.folders, ...(await memoryDirs())];
    const raw = (await inv<string>("ai_scan", { prompt: buildPrompt(), dirs })) ?? "";
    const { items, notes, error } = parseScan(raw);
    if (error) throw new Error(error);
    if (items.length) {
      const st = useApp.getState();
      if (st.settings.ai.review) st.addSuggestions(items);
      else st.applyAi(items);
    }
    useApp.getState().patchSettings("ai", { lastScan: Date.now() });
    const n = (k: string) => items.filter((i) => (i.kind ?? "add") === k).length;
    const msg = items.length ? [n("add") && `${n("add")} new`, n("done") && `${n("done")} to tick`, n("remove") && `${n("remove")} to remove`].filter(Boolean).join(", ") : "Nothing new";
    useScan.setState({ msg: notes ? `${msg}. ${notes}`.slice(0, 160) : msg });
    if (manual) say(msg.toUpperCase());
  } catch (e) {
    const m = String((e as Error).message ?? e).slice(0, 160);
    useScan.setState({ msg: m });
    if (manual) say("SCAN FAILED");
  } finally {
    useScan.setState({ busy: false });
  }
}

async function memoryDirs(): Promise<string[]> {
  try {
    return (await inv<string[]>("ai_memory_dirs")) ?? [];
  } catch {
    return [];
  }
}
