import { BaseDirectory, exists, mkdir, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { isTauri } from "./tauri";

export type PadId = "inbox" | "scratch";
const base = { baseDir: BaseDirectory.AppData };

async function ensureDir(dir: string) {
  if (!(await exists(dir, base))) await mkdir(dir, { ...base, recursive: true });
}

export async function readPad(id: PadId): Promise<string> {
  if (!isTauri) return localStorage.getItem("tb:pad:" + id) ?? "";
  try {
    await ensureDir("notes");
    if (!(await exists(`notes/${id}.md`, base))) return "";
    return await readTextFile(`notes/${id}.md`, base);
  } catch {
    return "";
  }
}

/** Set by the sync engine: hears every local scratchpad save so it can send it to your other devices. */
export const padSync: { push?: (id: PadId, text: string) => void } = {};

export async function writePad(id: PadId, text: string) {
  await writePadRaw(id, text);
  padSync.push?.(id, text);
}

/** Save without telling the sync engine (used when the text came from another device). */
export async function writePadRaw(id: PadId, text: string) {
  if (!isTauri) {
    localStorage.setItem("tb:pad:" + id, text);
    return;
  }
  await ensureDir("notes");
  await writeTextFile(`notes/${id}.md`, text, base);
}

export async function appendInbox(line: string) {
  const cur = await readPad("inbox");
  const next = `${cur}${cur && !cur.endsWith("\n") ? "\n" : ""}- [ ] ${line}\n`;
  await writePad("inbox", next);
  window.dispatchEvent(new CustomEvent("pad-updated", { detail: "inbox" }));
}
