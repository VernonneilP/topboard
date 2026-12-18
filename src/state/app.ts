import { create } from "zustand";
import { arrayMove } from "@dnd-kit/sortable";
import { PRESETS, defaultSettings, mergeSettings } from "../lib/defaults";
import { DEMO, WEB } from "../lib/env";
import { openStore, readKey, writeKey } from "../lib/persist";
import { uid } from "../lib/util";
import type {
  Batch, Block, BoardHome, BoardNote, BoardPhoto, BoardPos, BoardState, CalEvent, FocusLog, Launch, ListId, Milestone, Pomo, Pri, Settings, Snippet, Suggestion, Task, WeatherData,
} from "../lib/types";

export const normTitle = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export const PERSIST_KEYS = [
  "settings", "tasks", "batches", "activeBatch", "snippets", "launch", "blocks",
  "milestones", "focusLog", "pomo", "pinnedTask", "calCache", "weatherCache", "seeded",
  "suggestions", "dismissed", "board", "boardHome",
] as const;
type PKey = (typeof PERSIST_KEYS)[number];

interface AppState {
  ready: boolean;
  settings: Settings;
  tasks: Task[];
  batches: Batch[];
  activeBatch: string;
  snippets: Snippet[];
  launch: Launch[];
  blocks: Block[];
  milestones: Milestone[];
  focusLog: FocusLog[];
  pomo: Pomo;
  pinnedTask: string;
  calCache: CalEvent[];
  weatherCache: WeatherData | null;
  seeded: boolean;
  suggestions: Suggestion[];
  dismissed: string[]; // normalised titles the user rejected
  board: BoardState;
  boardHome: BoardHome | null;
  /** Put every object back on its home spot; returns the board as it was (for Undo). */
  tidyBoard: () => BoardState;
  /** Make the current arrangement the home that Tidy returns to. */
  saveHome: () => void;
  setBoard: (b: BoardState) => void;

  moveObj: (id: string, x: number, y: number, r?: number, s?: number) => void;
  raiseObj: (id: string) => void;
  addNote: (n: Omit<BoardNote, "id" | "z">) => string;
  updateNote: (id: string, p: Partial<BoardNote>) => void;
  removeNote: (id: string) => void;
  addPhoto: (p: Omit<BoardPhoto, "z">) => void;
  removePhoto: (id: string) => void;

  addSuggestions: (s: Omit<Suggestion, "id">[]) => void;
  acceptSuggestion: (id: string) => void;
  dismissSuggestion: (id: string) => void;
  applyAi: (s: Omit<Suggestion, "id">[]) => void;

  hydrate: () => Promise<void>;
  patchSettings: <K extends keyof Settings>(k: K, v: Partial<Settings[K]>) => void;
  replaceAll: (data: Record<string, unknown>) => void;

  addTask: (list: ListId, title: string, pri: Pri, due?: number) => void;
  updateTask: (id: string, p: Partial<Task>) => void;
  toggleTask: (id: string) => void;
  removeTask: (id: string) => void;
  moveTask: (activeId: string, overId: string) => void;
  clearDone: (list: ListId) => void;
  pinTask: (id: string) => void;

  addBatch: (b: Partial<Batch>) => void;
  updateBatch: (id: string, p: Partial<Batch>) => void;
  removeBatch: (id: string) => void;
  setActiveBatch: (id: string) => void;
  bump: (id: string, n: number) => void;

  addSnippet: (label: string, text: string) => void;
  updateSnippet: (id: string, p: Partial<Snippet>) => void;
  removeSnippet: (id: string) => void;
  addLaunch: (label: string, target: string) => void;
  updateLaunch: (id: string, p: Partial<Launch>) => void;
  removeLaunch: (id: string) => void;
  addBlock: (b: Omit<Block, "id">) => void;
  removeBlock: (id: string) => void;
  addMilestone: (title: string, date: number) => void;
  removeMilestone: (id: string) => void;

  setPomo: (p: Pomo) => void;
  logFocus: (f: FocusLog) => void;
  setCal: (c: CalEvent[]) => void;
  setWeather: (w: WeatherData) => void;
}

const DAY = 86400e3;

function seed(): Partial<AppState> {
  const now = Date.now();
  const at = (days: number, h: number) => {
    const d = new Date(now + days * DAY);
    d.setHours(h, 0, 0, 0);
    return d.getTime();
  };
  const tasks: Task[] = [
    { id: uid(), list: "school", title: "Problem set 2 (sample task)", pri: 1, due: at(2, 17), done: false, created: now },
    { id: uid(), list: "school", title: "Read chapter 4", pri: 2, due: at(4, 9), done: false, created: now },
    { id: uid(), list: "school", title: "Lab prep", pri: 3, due: at(6, 12), done: false, created: now },
    { id: uid(), list: "work", title: "Deliver batch export (sample task)", pri: 1, due: at(1, 18), done: false, created: now },
    { id: uid(), list: "work", title: "Send invoice", pri: 2, due: at(3, 15), done: false, created: now },
    { id: uid(), list: "work", title: "Inbox zero", pri: 3, done: false, created: now },
  ];
  const b: Batch = {
    id: uid(), client: "Sample client", label: "Batch 01", done: 320, total: 500, rate: 0.4, currency: "$",
    log: [{ t: now - 3 * 3600e3, n: 120 }, { t: now - 2 * 3600e3, n: 90 }, { t: now - 3600e3, n: 110 }],
    created: now,
  };
  return {
    tasks,
    batches: [b],
    activeBatch: b.id,
    snippets: [
      { id: uid(), label: "Greeting", text: "Hi, thanks for reaching out. I will get back to you shortly." },
      { id: uid(), label: "Delivery note", text: "Batch delivered. Please confirm receipt." },
    ],
    blocks: [],
    seeded: true,
  };
}

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  settings: defaultSettings,
  tasks: [],
  batches: [],
  activeBatch: "",
  snippets: [],
  launch: [],
  blocks: [],
  milestones: [],
  focusLog: [],
  pomo: { phase: "idle", session: 0 },
  pinnedTask: "",
  calCache: [],
  weatherCache: null,
  seeded: false,
  suggestions: [],
  dismissed: [],
  board: { pos: {}, notes: [], photos: [], z: 300 },
  boardHome: null,

  tidyBoard: () => {
    const prev = get().board;
    const home = get().boardHome ?? { pos: {}, spots: {} };
    const pos: BoardState["pos"] = {};
    for (const [id, p] of Object.entries(home.pos)) pos[id] = { ...p, z: prev.pos[id]?.z ?? p.z };
    const back = <T extends { id: string; x: number; y: number; rot: number; s?: number }>(o: T, k: string): T => {
      const h = home.spots[k];
      if (!h) return o;
      const { s: _s, ...rest } = o;
      return (h.s ? { ...rest, x: h.x, y: h.y, rot: h.rot, s: h.s } : { ...rest, x: h.x, y: h.y, rot: h.rot }) as T;
    };
    set({ board: { ...prev, pos, notes: prev.notes.map((n) => back(n, `n:${n.id}`)), photos: prev.photos.map((p) => back(p, `u:${p.id}`)) } });
    return prev;
  },
  saveHome: () => {
    const b = get().board;
    const spots: BoardHome["spots"] = {};
    for (const n of b.notes) spots[`n:${n.id}`] = { x: n.x, y: n.y, rot: n.rot, s: n.s };
    for (const p of b.photos) spots[`u:${p.id}`] = { x: p.x, y: p.y, rot: p.rot, s: p.s };
    set({ boardHome: { pos: structuredClone(b.pos), spots } });
  },
  setBoard: (board) => set({ board }),

  // ids: "n:<id>" an added note, "u:<id>" an added photo, anything else a fixed object (widget or real item)
  moveObj: (id, x, y, r, sz) =>
    set((s) => {
      const b = s.board;
      const z = b.z + 1;
      const size = <T extends { s?: number }>(o: T): T => (sz === undefined || sz === 1 ? (({ s: _s, ...rest }) => rest as T)(o) : { ...o, s: sz });
      if (id.startsWith("n:")) return { board: { ...b, z, notes: b.notes.map((n) => (n.id === id.slice(2) ? size({ ...n, x, y, z, rot: r ?? n.rot }) : n)) } };
      if (id.startsWith("u:")) return { board: { ...b, z, photos: b.photos.map((p) => (p.id === id.slice(2) ? size({ ...p, x, y, z, rot: r ?? p.rot }) : p)) } };
      const cur = b.pos[id];
      const keep = sz === undefined ? cur?.s : sz; // widgets don't resize: keep what they had
      const next: BoardPos = { x, y, z };
      if (r !== undefined) next.r = r;
      if (keep !== undefined && keep !== 1) next.s = keep;
      return { board: { ...b, z, pos: { ...b.pos, [id]: next } } };
    }),
  raiseObj: (id) =>
    set((s) => {
      const b = s.board;
      const z = b.z + 1;
      if (id.startsWith("n:")) return { board: { ...b, z, notes: b.notes.map((n) => (n.id === id.slice(2) ? { ...n, z } : n)) } };
      if (id.startsWith("u:")) return { board: { ...b, z, photos: b.photos.map((p) => (p.id === id.slice(2) ? { ...p, z } : p)) } };
      const cur = b.pos[id];
      return cur ? { board: { ...b, z, pos: { ...b.pos, [id]: { ...cur, z } } } } : s;
    }),
  addNote: (n) => {
    const id = uid();
    set((s) => ({ board: { ...s.board, z: s.board.z + 1, notes: [...s.board.notes, { ...n, id, z: s.board.z + 1 }] } }));
    return id;
  },
  updateNote: (id, p) => set((s) => ({ board: { ...s.board, notes: s.board.notes.map((n) => (n.id === id ? { ...n, ...p } : n)) } })),
  removeNote: (id) => set((s) => ({ board: { ...s.board, notes: s.board.notes.filter((n) => n.id !== id) } })),
  addPhoto: (p) => set((s) => ({ board: { ...s.board, z: s.board.z + 1, photos: [...s.board.photos, { ...p, z: s.board.z + 1 }] } })),
  removePhoto: (id) => set((s) => ({ board: { ...s.board, photos: s.board.photos.filter((p) => p.id !== id) } })),

  addSuggestions: (items) => set((s) => ({ suggestions: [...s.suggestions, ...items.map((i) => ({ ...i, id: uid() }))] })),
  acceptSuggestion: (id) =>
    set((s) => {
      const x = s.suggestions.find((q) => q.id === id);
      if (!x) return s;
      if (x.kind === "done")
        return { suggestions: s.suggestions.filter((q) => q.id !== id), tasks: s.tasks.map((t) => (t.id === x.taskId ? { ...t, done: true, doneAt: Date.now() } : t)) };
      if (x.kind === "remove")
        return { suggestions: s.suggestions.filter((q) => q.id !== id), tasks: s.tasks.filter((t) => t.id !== x.taskId) };
      const t: Task = { id: uid(), list: x.list, title: x.title, pri: x.pri, due: x.due, done: false, created: Date.now(), ai: x.src };
      return { tasks: [...s.tasks, t], suggestions: s.suggestions.filter((q) => q.id !== id) };
    }),
  dismissSuggestion: (id) =>
    set((s) => {
      const x = s.suggestions.find((q) => q.id === id);
      return { suggestions: s.suggestions.filter((q) => q.id !== id), dismissed: x && (x.kind ?? "add") === "add" ? [...s.dismissed.slice(-300), normTitle(x.title)] : s.dismissed };
    }),
  applyAi: (items) =>
    set((s) => {
      let tasks = s.tasks;
      for (const x of items) {
        if (x.kind === "done") tasks = tasks.map((t) => (t.id === x.taskId ? { ...t, done: true, doneAt: Date.now() } : t));
        else if (x.kind === "remove") tasks = tasks.filter((t) => t.id !== x.taskId);
        else tasks = [...tasks, { id: uid(), list: x.list, title: x.title, pri: x.pri, due: x.due, done: false, created: Date.now(), ai: x.src }];
      }
      return { tasks };
    }),

  hydrate: async () => {
    await openStore();
    const patch: Record<string, unknown> = {};
    for (const k of PERSIST_KEYS) {
      const v = await readKey<unknown>(k);
      if (v !== undefined) patch[k] = v;
    }
    patch.settings = mergeSettings(patch.settings);
    if (WEB) { // the web app is always the cork board, and starts empty until your board syncs in
      const st = patch.settings as Settings;
      st.appearance = { ...st.appearance, ...PRESETS.cork.values, preset: "cork" };
    }
    set(patch as Partial<AppState>);
    if (!get().seeded) set(WEB && !DEMO ? { seeded: true } : seed());
    // the layout you have when this first runs is home (the web app gets home from sync)
    if (!get().boardHome && (!WEB || DEMO)) get().saveHome();
    set({ ready: true });
    // persist on change
    useApp.subscribe((s, prev) => {
      for (const k of PERSIST_KEYS) if (s[k as PKey] !== prev[k as PKey]) writeKey(k, s[k as PKey]);
    });
    for (const k of ["tasks", "batches", "snippets", "seeded", "boardHome"] as const) writeKey(k, get()[k]);
  },

  patchSettings: (k, v) => set((s) => ({ settings: { ...s.settings, [k]: { ...(s.settings[k] as object), ...(v as object) } } })),

  replaceAll: (data) => {
    const patch: Record<string, unknown> = {};
    for (const k of PERSIST_KEYS) if (data[k] !== undefined) patch[k] = data[k];
    if (patch.settings) patch.settings = mergeSettings(patch.settings);
    set({ ...(patch as Partial<AppState>), seeded: true });
  },

  addTask: (list, title, pri, due) =>
    set((s) => ({ tasks: [...s.tasks, { id: uid(), list, title, pri, due, done: false, created: Date.now() }] })),
  updateTask: (id, p) => set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...p } : t)) })),
  toggleTask: (id) =>
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === id ? { ...t, done: !t.done, doneAt: !t.done ? Date.now() : undefined } : t)),
    })),
  removeTask: (id) => set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id) })),
  moveTask: (a, o) =>
    set((s) => {
      const from = s.tasks.findIndex((t) => t.id === a);
      const to = s.tasks.findIndex((t) => t.id === o);
      return from < 0 || to < 0 ? s : { tasks: arrayMove(s.tasks, from, to) };
    }),
  clearDone: (list) => set((s) => ({ tasks: s.tasks.filter((t) => !(t.list === list && t.done)) })),
  pinTask: (id) => set((s) => ({ pinnedTask: s.pinnedTask === id ? "" : id })),

  addBatch: (b) => {
    const nb: Batch = {
      id: uid(), client: "Client", label: "New batch", done: 0, total: 100, rate: 0, currency: "$",
      log: [], created: Date.now(), ...b,
    };
    set((s) => ({ batches: [...s.batches, nb], activeBatch: nb.id }));
  },
  updateBatch: (id, p) => set((s) => ({ batches: s.batches.map((b) => (b.id === id ? { ...b, ...p } : b)) })),
  removeBatch: (id) =>
    set((s) => {
      const batches = s.batches.filter((b) => b.id !== id);
      return { batches, activeBatch: s.activeBatch === id ? batches[0]?.id ?? "" : s.activeBatch };
    }),
  setActiveBatch: (id) => set({ activeBatch: id }),
  bump: (id, n) =>
    set((s) => ({
      batches: s.batches.map((b) => {
        if (b.id !== id) return b;
        const next = Math.max(0, b.done + n);
        const applied = next - b.done;
        if (applied === 0) return b;
        return { ...b, done: next, log: [...b.log.slice(-1999), { t: Date.now(), n: applied }] };
      }),
    })),

  addSnippet: (label, text) => set((s) => ({ snippets: [...s.snippets, { id: uid(), label, text }] })),
  updateSnippet: (id, p) => set((s) => ({ snippets: s.snippets.map((x) => (x.id === id ? { ...x, ...p } : x)) })),
  removeSnippet: (id) => set((s) => ({ snippets: s.snippets.filter((x) => x.id !== id) })),
  addLaunch: (label, target) => set((s) => ({ launch: [...s.launch, { id: uid(), label, target }] })),
  updateLaunch: (id, p) => set((s) => ({ launch: s.launch.map((x) => (x.id === id ? { ...x, ...p } : x)) })),
  removeLaunch: (id) => set((s) => ({ launch: s.launch.filter((x) => x.id !== id) })),
  addBlock: (b) => set((s) => ({ blocks: [...s.blocks, { id: uid(), ...b }] })),
  removeBlock: (id) => set((s) => ({ blocks: s.blocks.filter((b) => b.id !== id) })),
  addMilestone: (title, date) => set((s) => ({ milestones: [...s.milestones, { id: uid(), title, date }] })),
  removeMilestone: (id) => set((s) => ({ milestones: s.milestones.filter((m) => m.id !== id) })),

  setPomo: (p) => set({ pomo: p }),
  logFocus: (f) => set((s) => ({ focusLog: [...s.focusLog.slice(-999), f] })),
  setCal: (c) => set({ calCache: c }),
  setWeather: (w) => set({ weatherCache: w }),
}));
