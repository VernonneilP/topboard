// Pictures on the board. On the PC they are bundled into the exe; in the web app they come from the sync
// database once (then cached in IndexedDB). Photos added by double-clicking the cork are stored per device
// (a file on the PC, IndexedDB on the web) and synced as data URLs.
import { create } from "zustand";
import { BaseDirectory, exists, mkdir, readTextFile, remove, writeTextFile } from "@tauri-apps/plugin-fs";
import { BUNDLED_FILES, BUNDLED_ITEMS } from "./bundled";
import { idbDel, idbGet, idbSet } from "./idb";
import { isTauri } from "./tauri";
import type { CorkItem } from "./cork";

const bundled = new Map<string, string>();
for (const [path, url] of Object.entries(BUNDLED_FILES)) {
  bundled.set(path.split("/").pop()!.replace(/\.[^.]+$/, "").toLowerCase(), url);
}

interface AssetState {
  urls: Record<string, string>; // base name -> object URL (web)
  items: CorkItem[] | null; // real board items from the database (web)
  added: Record<string, string>; // photos added on the cork: id -> data URL
  v: number; // bumps whenever any of the above changes, so the board re-renders
}
export const useAssets = create<AssetState>(() => ({ urls: {}, items: null, added: {}, v: 0 }));
const bump = (p: Partial<AssetState>) => useAssets.setState((s) => ({ ...p, v: s.v + 1 }));

export const photo = (name: string): string | undefined => {
  const k = name.toLowerCase();
  return bundled.get(k) ?? useAssets.getState().urls[k];
};

export const boardItems = (): CorkItem[] => (BUNDLED_ITEMS.length ? BUNDLED_ITEMS : useAssets.getState().items ?? []);
export const hasBundledBoard = () => BUNDLED_ITEMS.length > 0;
export const bundledEntries = () => [...bundled.entries()];

function dataToBlobUrl(data: string): string {
  const [head, b64] = data.split(",");
  const mime = /data:([^;]+)/.exec(head)?.[1] ?? "image/webp";
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([buf], { type: mime }));
}

/** Web: show the board pictures from a {name: dataURL} map, and cache them under a signature. */
export async function setRemoteAssets(sig: string, items: CorkItem[], files: Record<string, string>) {
  for (const u of Object.values(useAssets.getState().urls)) URL.revokeObjectURL(u);
  const urls: Record<string, string> = {};
  for (const [k, d] of Object.entries(files)) urls[k.toLowerCase()] = dataToBlobUrl(d);
  bump({ urls, items });
  await idbSet("assets", { sig, items, files });
}

/** Web: load cached board pictures; returns the cached signature. */
export async function loadCachedAssets(): Promise<string | undefined> {
  const c = await idbGet<{ sig: string; items: CorkItem[]; files: Record<string, string> }>("assets");
  if (!c) return undefined;
  const urls: Record<string, string> = {};
  for (const [k, d] of Object.entries(c.files)) urls[k.toLowerCase()] = dataToBlobUrl(d);
  bump({ urls, items: c.items });
  return c.sig;
}

// ── photos added on the cork ──
const fsBase = { baseDir: BaseDirectory.AppData };

export async function readAdded(id: string): Promise<string | undefined> {
  const mem = useAssets.getState().added[id];
  if (mem) return mem;
  let d: string | undefined;
  if (isTauri) d = await readTextFile(`board/${id}.txt`, fsBase).catch(() => undefined);
  else d = await idbGet<string>(`photo:${id}`);
  if (d) bump({ added: { ...useAssets.getState().added, [id]: d } });
  return d;
}

export async function storeAdded(id: string, data: string) {
  bump({ added: { ...useAssets.getState().added, [id]: data } });
  if (isTauri) {
    if (!(await exists("board", fsBase))) await mkdir("board", { ...fsBase, recursive: true });
    await writeTextFile(`board/${id}.txt`, data, fsBase);
  } else await idbSet(`photo:${id}`, data);
}

export async function dropAdded(id: string) {
  const { [id]: _gone, ...rest } = useAssets.getState().added;
  bump({ added: rest });
  if (isTauri) await remove(`board/${id}.txt`, fsBase).catch(() => undefined);
  else await idbDel(`photo:${id}`);
}
