/* eslint-disable @typescript-eslint/no-explicit-any */
import ICAL from "ical.js";
import { httpGet } from "./tauri";
import type { CalEvent } from "./types";

/** Fetch a (Google) iCal feed in Rust (no CORS), expand recurrences for the next `days` days. */
export async function fetchEvents(url: string, days = 14): Promise<CalEvent[]> {
  const u = url.trim().replace(/^webcal:/i, "https:");
  const text = await httpGet(u);
  return parseEvents(text, days);
}

export function parseEvents(text: string, days: number): CalEvent[] {
  const A: any = ICAL;
  const comp = new A.Component(A.parse(text));
  for (const tz of comp.getAllSubcomponents("vtimezone")) {
    try {
      A.TimezoneService.register(tz);
    } catch {
      /* already registered */
    }
  }
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  const lo = from.getTime();
  const hi = lo + days * 86400e3;

  const masters = new Map<string, any>();
  const exceptions: any[] = [];
  for (const v of comp.getAllSubcomponents("vevent")) {
    const e = new A.Event(v);
    if (e.isRecurrenceException()) exceptions.push(e);
    else masters.set(e.uid, e);
  }
  for (const x of exceptions) masters.get(x.uid)?.relateException(x);

  const out: CalEvent[] = [];
  const push = (e: any, s: any, en: any, item: any) => {
    const start = s.toJSDate().getTime();
    let end = en ? en.toJSDate().getTime() : start;
    const allDay = !!s.isDate;
    if (allDay) end -= 1; // DTEND is exclusive for all-day events
    if (end < lo || start > hi) return;
    out.push({
      id: `${e.uid}@${start}`,
      title: item?.summary || e.summary || "(no title)",
      start,
      end: Math.max(end, start),
      allDay,
      where: item?.location || e.location || undefined,
    });
  };

  for (const e of masters.values()) {
    try {
      if (e.isRecurring()) {
        const it = e.iterator();
        let next: any;
        let n = 0;
        while ((next = it.next()) && n++ < 1500) {
          const d = e.getOccurrenceDetails(next);
          if (d.startDate.toJSDate().getTime() > hi) break;
          push(e, d.startDate, d.endDate, d.item);
        }
      } else {
        push(e, e.startDate, e.endDate, e);
      }
    } catch {
      /* skip malformed event */
    }
  }
  return out.sort((a, b) => a.start - b.start).slice(0, 400);
}
