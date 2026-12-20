import { load, type Store } from "@tauri-apps/plugin-store";
import { isTauri } from "./tauri";

let store: Store | null = null;

export async function openStore(): Promise<void> {
  if (!isTauri || store) return;
  store = await load("topboard.json", { autoSave: false, defaults: {} });
}

export async function readKey<T>(key: string): Promise<T | undefined> {
  if (store) return (await store.get<T>(key)) ?? undefined;
  try {
    const raw = localStorage.getItem("tb:" + key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

const pending = new Map<string, unknown>();
let timer: number | undefined;

export function writeKey(key: string, value: unknown) {
  pending.set(key, value);
  window.clearTimeout(timer);
  timer = window.setTimeout(flush, 500);
}

export async function flush() {
  window.clearTimeout(timer);
  const entries = [...pending.entries()];
  pending.clear();
  if (!entries.length) return;
  if (store) {
    try {
      for (const [k, v] of entries) await store.set(k, v);
      await store.save();
    } catch (e) {
      // a failed save used to vanish, leaving an old topboard.json on disk while the app ran on: keep the
      // values (newer ones win) and try again
      console.error("store: save failed, retrying", e);
      for (const [k, v] of entries) if (!pending.has(k)) pending.set(k, v);
      try { localStorage.setItem("tb:storeSaveError", JSON.stringify({ at: Date.now(), error: String(e) })); } catch { /* diagnostics only */ }
      timer = window.setTimeout(flush, 2000);
    }
  } else {
    for (const [k, v] of entries) {
      try {
        localStorage.setItem("tb:" + k, JSON.stringify(v));
      } catch {
        /* quota */
      }
    }
  }
}

export async function dumpAll(keys: string[]): Promise<Record<string, unknown>> {
  await flush();
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = await readKey(k);
  return out;
}

window.addEventListener("beforeunload", () => void flush());
