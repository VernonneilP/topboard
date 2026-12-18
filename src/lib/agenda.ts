import type { Block, CalEvent } from "./types";
import { hm, startOfDay } from "./util";

/** Expand weekly timetable blocks into concrete events for [from, from + days). */
export function blockEvents(blocks: Block[], from: number, days: number): CalEvent[] {
  const out: CalEvent[] = [];
  const base = startOfDay(from);
  for (let i = 0; i < days; i++) {
    const day = new Date(base);
    day.setDate(day.getDate() + i);
    const dow = day.getDay();
    for (const b of blocks) {
      if (!b.days.includes(dow)) continue;
      const s = new Date(day);
      s.setHours(0, hm(b.start), 0, 0);
      const e = new Date(day);
      e.setHours(0, hm(b.end), 0, 0);
      out.push({ id: `${b.id}@${s.getTime()}`, title: b.title, start: s.getTime(), end: e.getTime(), allDay: false, where: b.place });
    }
  }
  return out;
}

export function agenda(cal: CalEvent[], blocks: Block[], now: number, days = 3): CalEvent[] {
  const all = [...cal, ...blockEvents(blocks, now, days)];
  const hi = startOfDay(now) + days * 86400e3;
  return all.filter((e) => e.end >= now && e.start < hi).sort((a, b) => a.start - b.start);
}

export function nowNext(list: CalEvent[], now: number) {
  const timed = list.filter((e) => !e.allDay);
  const current = timed.find((e) => e.start <= now && e.end > now);
  const upcoming = timed.filter((e) => e.start > now);
  return { current, upcoming };
}
