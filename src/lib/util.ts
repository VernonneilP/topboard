import type { Pri } from "./types";

export const uid = () => crypto.randomUUID().slice(0, 8);
export const pad = (n: number) => String(Math.floor(n)).padStart(2, "0");
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export const DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export type Level = "over" | "hot" | "soon" | "ok";

/** Monospace countdown: "2D 04H", "05H 12M", "42M", "-03H 10M". */
export function countdown(ms: number): { text: string; level: Level } {
  const over = ms < 0;
  const a = Math.abs(ms);
  const m = Math.floor(a / 60000);
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  let t: string;
  if (d >= 1) t = `${d}D ${pad(h % 24)}H`;
  else if (h >= 1) t = `${pad(h)}H ${pad(m % 60)}M`;
  else t = `${pad(m)}M`;
  const level: Level = over ? "over" : ms < 24 * 3600e3 ? "hot" : ms < 72 * 3600e3 ? "soon" : "ok";
  return { text: over ? `-${t}` : t, level };
}

export function fmtTime(ts: number | Date, h24: boolean, tz?: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: h24 ? "2-digit" : "numeric",
    minute: "2-digit",
    hour12: !h24,
    timeZone: tz || undefined,
  })
    .format(ts)
    .replace(/\s/g, "")
    .toUpperCase();
}

export function isoWeek(d: Date): number {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - y0.getTime()) / 86400000 + 1) / 7);
}

export function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function startOfWeek(ts: number): number {
  const d = new Date(startOfDay(ts));
  const dow = (d.getDay() + 6) % 7; // Monday first
  d.setDate(d.getDate() - dow);
  return d.getTime();
}

export function hm(s: string): number {
  const [h, m] = s.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minutesNow(now: number): number {
  const d = new Date(now);
  return d.getHours() * 60 + d.getMinutes();
}

export function toLocalInput(ts?: number): string {
  if (!ts) return "";
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(s: string): number | undefined {
  if (!s) return undefined;
  const t = new Date(s).getTime();
  return Number.isNaN(t) ? undefined : t;
}

export function fmtBytes(n: number): string {
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n >= 100 || i === 0 ? n.toFixed(0) : n.toFixed(1)}${u[i]}`;
}

export function fmtDur(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

export interface Parsed {
  title: string;
  pri: Pri;
  due?: number;
}

/**
 * Quick-add grammar (tokens can appear anywhere):
 *   !1 !2 !3   priority          @today @tmr @fri @+3d @+2w @12/25 @2026-12-25   date
 *   @17:00 @5pm @+3h             time (alone = today, or tomorrow if already past)
 */
export function parseQuick(input: string, now = Date.now()): Parsed {
  let pri: Pri = 2;
  let day: Date | undefined;
  let hh: number | undefined;
  let mm = 0;
  let rel: number | undefined;
  const words: string[] = [];

  for (const w of input.trim().split(/\s+/)) {
    const lw = w.toLowerCase();
    let m: RegExpMatchArray | null;
    if ((m = lw.match(/^!([123])$/))) {
      pri = Number(m[1]) as Pri;
      continue;
    }
    if (lw.startsWith("@") && lw.length > 1) {
      const t = lw.slice(1);
      const base = new Date(now);
      base.setHours(0, 0, 0, 0);
      if (t === "today") { day = base; continue; }
      if (t === "tmr" || t === "tomorrow") { base.setDate(base.getDate() + 1); day = base; continue; }
      const di = DAY_KEYS.findIndex((k) => t.startsWith(k));
      if (di >= 0 && t.length <= 9 && /^[a-z]+$/.test(t)) {
        let add = (di - base.getDay() + 7) % 7;
        if (add === 0) add = 7;
        base.setDate(base.getDate() + add);
        day = base;
        continue;
      }
      if ((m = t.match(/^\+(\d+)([dwh])$/))) {
        const n = Number(m[1]);
        if (m[2] === "h") { rel = now + n * 3600e3; continue; }
        base.setDate(base.getDate() + n * (m[2] === "w" ? 7 : 1));
        day = base;
        continue;
      }
      if ((m = t.match(/^(\d{1,2})\/(\d{1,2})$/))) {
        base.setMonth(Number(m[1]) - 1, Number(m[2]));
        if (base.getTime() < now - 86400e3) base.setFullYear(base.getFullYear() + 1);
        day = base;
        continue;
      }
      if ((m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/))) {
        day = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        continue;
      }
      if ((m = t.match(/^(\d{1,2})(?::(\d{2}))?(am|pm)?$/)) && (m[2] || m[3])) {
        let h = Number(m[1]);
        if (m[3] === "pm" && h < 12) h += 12;
        if (m[3] === "am" && h === 12) h = 0;
        hh = h;
        mm = Number(m[2] ?? 0);
        continue;
      }
    }
    words.push(w);
  }

  let due: number | undefined;
  if (rel !== undefined) due = rel;
  else if (day || hh !== undefined) {
    const d = day ? new Date(day) : new Date(now);
    if (hh !== undefined) d.setHours(hh, mm, 0, 0);
    else d.setHours(23, 59, 0, 0);
    if (!day && d.getTime() < now) d.setDate(d.getDate() + 1);
    due = d.getTime();
  }
  return { title: words.join(" ").trim(), pri, due };
}
