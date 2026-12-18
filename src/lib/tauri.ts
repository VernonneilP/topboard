import { invoke } from "@tauri-apps/api/core";
import { listen as tListen, emit as tEmit, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** invoke a Rust command; resolves undefined in a plain browser (dev preview). */
export async function inv<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T | undefined> {
  if (!isTauri) return undefined;
  return invoke<T>(cmd, args);
}

export async function on<T>(event: string, cb: (payload: T) => void): Promise<UnlistenFn> {
  if (!isTauri) return () => {};
  return tListen<T>(event, (e) => cb(e.payload));
}

export async function emitEvent(event: string, payload?: unknown) {
  if (isTauri) await tEmit(event, payload);
}

export function win() {
  return isTauri ? getCurrentWindow() : null;
}

export async function httpGet(url: string): Promise<string> {
  if (isTauri) return (await invoke<string>("http_get", { url })) ?? "";
  const r = await fetch(url);
  return r.text();
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}
