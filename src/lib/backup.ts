import { BaseDirectory, exists, mkdir, readDir, readTextFile, remove, writeTextFile } from "@tauri-apps/plugin-fs";
import { open, save } from "@tauri-apps/plugin-dialog";
import { dumpAll } from "./persist";
import { isTauri } from "./tauri";
import { readPad, writePad } from "./notes";
import { PERSIST_KEYS, useApp } from "../state/app";

const base = { baseDir: BaseDirectory.AppData };
const SKIP = new Set(["calCache", "weatherCache"]);

export async function buildBackup(): Promise<string> {
  const keys = PERSIST_KEYS.filter((k) => !SKIP.has(k));
  const data = await dumpAll(keys as unknown as string[]);
  const pads = { inbox: await readPad("inbox"), scratch: await readPad("scratch") };
  return JSON.stringify({ app: "topboard", version: 1, at: new Date().toISOString(), data, pads }, null, 2);
}

export async function exportBackup(): Promise<string | null> {
  const json = await buildBackup();
  if (!isTauri) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    a.download = "topboard-backup.json";
    a.click();
    return "download";
  }
  const path = await save({
    defaultPath: `topboard-backup-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (!path) return null;
  await writeTextFile(path, json);
  return path;
}

export async function importBackup(): Promise<boolean> {
  if (!isTauri) return false;
  const path = await open({ multiple: false, filters: [{ name: "JSON", extensions: ["json"] }] });
  if (!path || Array.isArray(path)) return false;
  const parsed = JSON.parse(await readTextFile(path));
  if (parsed?.app !== "topboard" || !parsed.data) throw new Error("Not a TopBoard backup");
  useApp.getState().replaceAll(parsed.data);
  if (parsed.pads) {
    await writePad("inbox", parsed.pads.inbox ?? "");
    await writePad("scratch", parsed.pads.scratch ?? "");
    window.dispatchEvent(new CustomEvent("pad-updated", { detail: "all" }));
  }
  return true;
}

/** Rolling daily backup into %APPDATA%\app.topboard.desktop\backups. */
export async function autoBackup(keep: number) {
  if (!isTauri) return;
  const day = new Date().toISOString().slice(0, 10);
  if (localStorage.getItem("tb:lastBackup") === day) return;
  if (!(await exists("backups", base))) await mkdir("backups", { ...base, recursive: true });
  await writeTextFile(`backups/topboard-${day}.json`, await buildBackup(), base);
  localStorage.setItem("tb:lastBackup", day);
  const files = (await readDir("backups", base)).map((f) => f.name).filter((n) => /^topboard-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - keep))) await remove(`backups/${f}`, base);
}
