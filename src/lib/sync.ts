// Live sync: one board shared by the TopBoard app, the web app and your phone, through your own Firebase
// Realtime Database (free tier). Only signed-in you can read or write it (database.rules.json).
//
// Data lives at users/<uid>/data as JSON strings, one per "path": whole lists (tasks, snippets, ...), each
// board item's spot (board_pos/<id>), the scratchpads (pad/<id>). Strings keep Firebase from mangling arrays
// and undefined values. Each device remembers the last state it agreed on with the database (the "base"),
// so on reconnect a three-way merge keeps edits made offline on either side instead of overwriting them.
// While you drag, the item's spot streams to users/<uid>/live so the other screens show it moving.
import { initializeApp } from "firebase/app";
import {
  browserLocalPersistence, indexedDBLocalPersistence, initializeAuth, onAuthStateChanged, signInWithEmailAndPassword,
  signOut as fbSignOut, type Auth,
} from "firebase/auth";
import { get, getDatabase, onDisconnect, onValue, ref, remove, set, update, type Database, type Unsubscribe } from "firebase/database";
import { create } from "zustand";
import { firebaseConfig } from "./firebase-config";
import { useApp } from "../state/app";
import { padSync, readPad, writePadRaw, type PadId } from "./notes";
import { boardItems, bundledEntries, dropAdded, hasBundledBoard, loadCachedAssets, readAdded, setRemoteAssets, storeAdded } from "./assets";
import { idbDel } from "./idb";
import { WEB } from "./env";
import { listenInbox } from "./inbox";
import { mergePath } from "./merge";
import type { BoardState } from "./types";
import type { CorkItem } from "./cork";

export type SyncState = "off" | "signed-out" | "connecting" | "live" | "offline" | "error";
export interface Drag { x: number; y: number; r?: number | null; s?: number | null; by: string; t: number }

export const useSync = create<{ state: SyncState; email: string; error: string; drags: Record<string, Drag> }>(() => ({
  state: "off", email: "", error: "", drags: {},
}));

export const DEVICE = (() => {
  let d = localStorage.getItem("tb:device");
  if (!d) { d = Math.random().toString(36).slice(2, 10); localStorage.setItem("tb:device", d); }
  return d;
})();

// what syncs: everything personal. Settings (look, monitor, hotkeys), the launcher, calendar and weather
// caches stay per device.
const WHOLE = ["tasks", "batches", "activeBatch", "snippets", "blocks", "milestones", "focusLog", "pomo", "pinnedTask", "suggestions", "dismissed", "boardHome"] as const;
const LISTS = new Set<string>(["tasks", "batches", "snippets", "blocks", "milestones", "focusLog", "suggestions", "dismissed", "board_notes", "board_photos"]);
const PADS: PadId[] = ["scratch", "inbox"];

type Paths = Record<string, string>;
const enc = (id: string) => encodeURIComponent(id).replace(/\./g, "%2E");
const dec = (k: string) => decodeURIComponent(k);

let auth: Auth | null = null;
let db: Database | null = null;
let root = "";
let uidNow = "";
let unsubs: Unsubscribe[] = [];
let base: Paths = {}; // last state agreed with the database
// Everything this device last held, kept in localStorage beside `base` so the two always agree. The board's own
// store (topboard.json on the PC) can come back older than this: on 2026-12-20 it reloaded a two-day-old copy and
// the merge read every difference as a delete made here, which emptied the task lists and the batch in the
// database. At launch, any path where the store disagrees with this record is taken from the record instead.
let seenJson = ""; // last record written, so unchanged states are not written again
let localChecked: Promise<void> = Promise.resolve();
let seenTimer: number | undefined;
let hadSeenAtLaunch = false;
const SEEN_KEY = "tb:syncSeen";
let pushed: Paths = {}; // last state this device sent or received
let applying = false;
let timer: number | undefined;
const pads: Partial<Record<PadId, string>> = {};
const knownBlobs = new Set<string>();

export const syncConfigured = () => !!firebaseConfig.apiKey && !!firebaseConfig.databaseURL;

function snapshot(): Paths {
  const s = useApp.getState() as unknown as Record<string, unknown> & { board: BoardState };
  const out: Paths = {};
  for (const k of WHOLE) out[k] = JSON.stringify(s[k] ?? null);
  out.board_notes = JSON.stringify(s.board.notes);
  out.board_photos = JSON.stringify(s.board.photos);
  out.board_z = JSON.stringify(s.board.z);
  for (const [id, p] of Object.entries(s.board.pos)) out[`board_pos/${enc(id)}`] = JSON.stringify(p);
  for (const id of PADS) if (pads[id] !== undefined) out[`pad/${id}`] = JSON.stringify(pads[id]);
  return out;
}

function flatten(d: unknown): Paths {
  const out: Paths = {};
  for (const [k, v] of Object.entries((d ?? {}) as Record<string, unknown>)) {
    if (typeof v === "string") out[k] = v;
    else if (v && typeof v === "object") for (const [k2, v2] of Object.entries(v)) if (typeof v2 === "string") out[`${k}/${k2}`] = v2;
  }
  return out;
}

function apply(patch: Record<string, string | null>) {
  const s = useApp.getState();
  const next: Record<string, unknown> = {};
  let board = s.board;
  let touched = false;
  const before = new Set(s.board.photos.map((p) => p.id));
  for (const [path, v] of Object.entries(patch)) {
    if (path.startsWith("pad/")) {
      const id = path.slice(4) as PadId;
      const t = v == null ? "" : (JSON.parse(v) as string);
      pads[id] = t;
      void writePadRaw(id, t).then(() => window.dispatchEvent(new CustomEvent("pad-updated", { detail: id })));
      continue;
    }
    if (path.startsWith("board_pos/")) {
      const id = dec(path.slice(10));
      const pos = { ...board.pos };
      if (v == null) delete pos[id];
      else pos[id] = JSON.parse(v);
      board = { ...board, pos };
      touched = true;
      continue;
    }
    if (v == null) continue;
    const val = JSON.parse(v);
    if (path === "board_notes") { board = { ...board, notes: val ?? [] }; touched = true; }
    else if (path === "board_photos") { board = { ...board, photos: val ?? [] }; touched = true; }
    else if (path === "board_z") { board = { ...board, z: Math.max(board.z, Number(val) || 0) }; touched = true; }
    else if ((WHOLE as readonly string[]).includes(path)) next[path] = val;
  }
  if (touched) next.board = board;
  if (!Object.keys(next).length) return;
  applying = true;
  try { useApp.setState(next); } finally { applying = false; }
  // photos taken off the board on another device
  const after = new Set((next.board as BoardState | undefined)?.photos.map((p) => p.id) ?? before);
  for (const id of before) if (!after.has(id)) { knownBlobs.delete(id); void dropAdded(id); }
  void syncAddedPhotos();
}

function markSeen() {
  window.clearTimeout(seenTimer);
  const json = JSON.stringify(snapshot());
  if (json === seenJson) return;
  try { localStorage.setItem(SEEN_KEY, json); seenJson = json; } catch (e) { console.error("sync: could not record local state", e); }
}
const markSeenSoon = () => { window.clearTimeout(seenTimer); seenTimer = window.setTimeout(markSeen, 300); };

/** Before anything else runs: if the board's store came back older than what this device last held, put the newer
 *  copy back (that also rewrites the store), and from then on record every change. */
const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])])) : v;
const sameJson = (a: string | undefined, b: string | undefined) =>
  a === b || (a !== undefined && b !== undefined && JSON.stringify(sorted(JSON.parse(a))) === JSON.stringify(sorted(JSON.parse(b))));

async function checkLocalCopy() {
  let rec: Paths | null = null;
  try { rec = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "null") as Paths | null; } catch { rec = null; }
  hadSeenAtLaunch = !!rec;
  if (rec) {
    const now = snapshot();
    const fix: Record<string, string | null> = {};
    // pads are their own files, written from more than one window, so only the store's paths are checked
    // compared by content: the store hands objects back with their keys sorted, so the text alone differs
    for (const p of new Set([...Object.keys(now), ...Object.keys(rec)])) if (!p.startsWith("pad/") && !sameJson(now[p], rec[p])) fix[p] = rec[p] ?? null;
    const paths = Object.keys(fix);
    if (paths.length) {
      console.warn(`sync: the local store was older than this device's last state; restored ${paths.length} path(s)`, paths);
      try { localStorage.setItem("tb:storeHealed", JSON.stringify({ at: Date.now(), paths })); } catch { /* diagnostics only */ }
      // whole lists and values are put back as they were; board spots missing from the record are removed
      apply(fix);
    }
  }
  markSeen();
  useApp.subscribe(markSeenSoon);
}

const saveBase = () => { if (uidNow) localStorage.setItem(`tb:syncBase:${uidNow}`, JSON.stringify(base)); };

function schedule() {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void flushPush(), 150);
}

async function flushPush() {
  if (!db || !root) return;
  const now = snapshot();
  const ups: Record<string, string | null> = {};
  for (const p of new Set([...Object.keys(now), ...Object.keys(pushed)])) {
    if (now[p] === pushed[p]) continue;
    ups[`${root}/data/${p}`] = now[p] ?? null;
    if (now[p] === undefined) { delete pushed[p]; delete base[p]; } else { pushed[p] = now[p]; base[p] = now[p]; }
  }
  if (!Object.keys(ups).length) return;
  // photos removed here: drop their picture from the database too
  if (ups[`${root}/data/board_photos`]) {
    const ids = new Set(useApp.getState().board.photos.map((p) => p.id));
    for (const id of [...knownBlobs]) if (!ids.has(id)) { knownBlobs.delete(id); ups[`${root}/blobs/${enc(id)}`] = null; }
  }
  saveBase();
  try { await update(ref(db), ups); } catch (e) { useSync.setState({ error: errText(e) }); }
  void syncAddedPhotos();
}

/** Photos added on the cork travel as data URLs under users/<uid>/blobs. */
async function syncAddedPhotos() {
  if (!db || !root) return;
  for (const p of useApp.getState().board.photos) {
    if (knownBlobs.has(p.id)) continue;
    const r = ref(db, `${root}/blobs/${enc(p.id)}`);
    const local = await readAdded(p.id);
    if (local) {
      if (!(await get(r)).exists()) await set(r, local);
      knownBlobs.add(p.id);
    } else {
      const v = (await get(r)).val();
      if (typeof v === "string") { await storeAdded(p.id, v); knownBlobs.add(p.id); }
    }
  }
}

function hash(s: string) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

const toDataUrl = (b: Blob) => new Promise<string>((res, rej) => {
  const f = new FileReader();
  f.onload = () => res(String(f.result));
  f.onerror = () => rej(f.error);
  f.readAsDataURL(b);
});

// Pictures for the web app are sent smaller than the PC's own copies: on a phone each one is shown only a few
// hundred pixels wide, and full-size pictures take the phone a long time to load and slow every drag.
const WEB_SIDE = 900;
async function webCopy(b: Blob): Promise<Blob> {
  const img = await createImageBitmap(b);
  const k = Math.min(1, WEB_SIDE / Math.max(img.width, img.height));
  if (k === 1) { img.close(); return b; }
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  return new Promise((res) => c.toBlob((out) => res(out ?? b), "image/webp", 0.85));
}

/** PC: upload the bundled board pictures and item list when they changed. Web: download them when the
 *  database has a newer set than the one cached on this device. */
async function syncBoardAssets() {
  if (!db || !root) return;
  if (hasBundledBoard()) {
    const items = boardItems();
    const files = bundledEntries();
    const sig = hash(JSON.stringify(items) + files.map(([k, u]) => k + u).join() + `web${WEB_SIDE}`);
    if ((await get(ref(db, `${root}/assets_meta/sig`))).val() === sig) return;
    for (const [name, url] of files) {
      const data = await toDataUrl(await webCopy(await (await fetch(url)).blob()));
      await set(ref(db, `${root}/assets/${enc(name)}`), data);
    }
    await set(ref(db, `${root}/assets_meta/items`), JSON.stringify(items));
    await set(ref(db, `${root}/assets_meta/sig`), sig);
    return;
  }
  const cached = await loadCachedAssets();
  unsubs.push(onValue(ref(db, `${root}/assets_meta/sig`), async (snap) => {
    const sig = snap.val();
    if (typeof sig !== "string" || sig === cached || !db) return;
    const [items, files] = await Promise.all([get(ref(db, `${root}/assets_meta/items`)), get(ref(db, `${root}/assets`))]);
    const decoded: Record<string, string> = {};
    for (const [k, v] of Object.entries((files.val() ?? {}) as Record<string, string>)) decoded[dec(k)] = v;
    await setRemoteAssets(sig, JSON.parse(items.val() ?? "[]") as CorkItem[], decoded);
  }));
}

async function start(uid: string) {
  await localChecked; // the store must be checked before it is merged
  if (!db) return;
  uidNow = uid;
  root = `users/${uid}`;
  useSync.setState({ state: "connecting", error: "" });
  base = JSON.parse(localStorage.getItem(`tb:syncBase:${uid}`) ?? "{}") as Paths;
  for (const id of PADS) pads[id] = await readPad(id);

  const remote = flatten((await get(ref(db, `${root}/data`))).val());
  const local = snapshot();
  const hadBase = Object.keys(base).length > 0;
  const take: Record<string, string | null> = {};
  const ups: Record<string, string | null> = {};
  const merged: Paths = {};
  for (const path of new Set([...Object.keys(local), ...Object.keys(remote), ...Object.keys(base)])) {
    const l = local[path], r = remote[path], b = hadBase ? base[path] : undefined;
    const m = mergePath(path, l, r, b, { list: LISTS.has(path), web: WEB, trustEmpty: hadSeenAtLaunch });
    if (m !== undefined) merged[path] = m;
    if (m !== r) ups[`${root}/data/${path}`] = m ?? null;
    if (m !== l) take[path] = m ?? null;
  }
  apply(take);
  if (Object.keys(ups).length) await update(ref(db), ups);
  base = merged;
  pushed = snapshot();
  saveBase();

  unsubs.push(onValue(ref(db, `${root}/data`), (snap) => {
    const now = flatten(snap.val());
    const patch: Record<string, string | null> = {};
    for (const p of new Set([...Object.keys(now), ...Object.keys(base)])) {
      if (now[p] === base[p]) continue;
      patch[p] = now[p] ?? null;
      if (now[p] === undefined) { delete base[p]; delete pushed[p]; } else { base[p] = now[p]; pushed[p] = now[p]; }
    }
    if (Object.keys(patch).length) { apply(patch); saveBase(); }
  }));
  unsubs.push(useApp.subscribe(() => { if (!applying) schedule(); }));
  padSync.push = (id, t) => { pads[id] = t; schedule(); };
  const padHeard = (e: Event) => {
    const id = (e as CustomEvent).detail as PadId;
    if (!PADS.includes(id)) return;
    void readPad(id).then((t) => { if (t !== pads[id]) { pads[id] = t; schedule(); } });
  };
  window.addEventListener("pad-updated", padHeard);
  unsubs.push(() => window.removeEventListener("pad-updated", padHeard));

  unsubs.push(onValue(ref(db, ".info/connected"), (s) => useSync.setState({ state: s.val() ? "live" : "offline" })));
  unsubs.push(onValue(ref(db, `${root}/live`), (snap) => {
    const drags: Record<string, Drag> = {};
    for (const [k, d] of Object.entries((snap.val() ?? {}) as Record<string, Drag>)) if (d && d.by !== DEVICE) drags[dec(k)] = d;
    useSync.setState({ drags });
  }));
  unsubs.push(listenInbox(db, DEVICE)); // Claude inbox (CLAUDE_INBOX.md)
  void syncAddedPhotos();
  void syncBoardAssets().catch((e) => useSync.setState({ error: errText(e) }));
}

function stop() {
  window.clearTimeout(timer);
  for (const u of unsubs) u();
  unsubs = [];
  padSync.push = undefined;
  root = "";
  knownBlobs.clear();
  useSync.setState({ drags: {} });
}

const errText = (e: unknown) => {
  const code = (e as { code?: string })?.code ?? "";
  if (code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found")) return "That email and password don't match.";
  if (code.includes("too-many-requests")) return "Too many tries. Wait a minute and try again.";
  if (code.includes("network")) return "No connection.";
  if (code.includes("PERMISSION_DENIED") || String(e).includes("permission_denied")) return "The database refused access. Check the rules in database.rules.json.";
  return (e as Error)?.message ?? String(e);
};

/** Call once after the local store has loaded. */
export function initSync() {
  if (!syncConfigured() || auth) { if (!syncConfigured()) useSync.setState({ state: "off" }); return; }
  const app = initializeApp(firebaseConfig);
  auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  db = getDatabase(app);
  localChecked = checkLocalCopy().catch((e) => console.error("sync: local check failed", e));
  onAuthStateChanged(auth, (u) => {
    stop();
    if (u) {
      useSync.setState({ email: u.email ?? "" });
      void start(u.uid).catch((e) => useSync.setState({ state: "error", error: errText(e) }));
    } else useSync.setState({ state: "signed-out", email: "" });
  });
}

export async function signIn(email: string, password: string): Promise<string | null> {
  if (!auth) return "Sync isn't set up in this build (firebase-config.ts is empty).";
  try { await signInWithEmailAndPassword(auth, email.trim(), password); return null; } catch (e) { return errText(e); }
}

/** Sign out. In the web app this also wipes the board from this browser, for laptops that aren't yours. */
export async function signOutSync() {
  stop();
  if (auth) await fbSignOut(auth);
  if (WEB) {
    for (const k of Object.keys(localStorage)) if (k.startsWith("tb:") && k !== "tb:device") localStorage.removeItem(k);
    await idbDel("assets");
    location.reload();
  }
}

// ── live dragging ──
const lastSent: Record<string, number> = {};
const armed = new Set<string>();

/** Stream an item's spot while it is being dragged, about 14 times a second. */
export function streamDrag(id: string, x: number, y: number, r?: number, s?: number) {
  if (!db || !root || useSync.getState().state !== "live") return;
  const t = performance.now();
  if (t - (lastSent[id] ?? 0) < 70) return;
  lastSent[id] = t;
  const node = ref(db, `${root}/live/${enc(id)}`);
  if (!armed.has(id)) { armed.add(id); void onDisconnect(node).remove(); }
  void set(node, { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, r: r ?? null, s: s ?? null, by: DEVICE, t: Date.now() });
}

/** Drop the live spot a little after the drop, once the saved spot has reached the other screens. */
export function endDrag(id: string) {
  if (!db || !root) return;
  delete lastSent[id];
  const node = ref(db, `${root}/live/${enc(id)}`);
  window.setTimeout(() => void remove(node), 700);
}
