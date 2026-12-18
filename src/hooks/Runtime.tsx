import { useEffect, useRef } from "react";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { register, unregisterAll } from "@tauri-apps/plugin-global-shortcut";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { inv, isTauri, on, win } from "../lib/tauri";
import { useApp } from "../state/app";
import { useLive } from "../state/live";
import { appendInbox } from "../lib/notes";
import { autoBackup } from "../lib/backup";
import { runScan } from "../lib/aiscan";
import { fetchWeather } from "../lib/weather";
import { fetchEvents } from "../lib/ics";
import { hm, minutesNow, parseQuick } from "../lib/util";
import type { MediaState, Telemetry } from "../lib/types";

/** Renders nothing. Owns all side effects: window, events, shortcuts, feeds, automation. */
export function Runtime() {
  const settings = useApp((s) => s.settings);
  const dimNow = useLive((s) => (s.manualDim !== null ? s.manualDim : (settings.auto.fullscreenDim && s.fsActive) || (settings.auto.nightDim && s.night)));
  const visible = useLive((s) => s.visible);
  const say = useLive((s) => s.say);

  /* ── window bring-up ── */
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    (async () => {
      const w = win();
      if (!w) return;
      const s = useApp.getState().settings.window;
      try {
        const ap = useApp.getState().settings.appearance;
        await inv("set_backdrop", { kind: ap.backdrop, tint: ap.backdropTint }).catch(() => {});
        if (s.snapOnStart) await inv("snap_to_monitor", { name: s.monitor || null });
        await w.setAlwaysOnTop(s.alwaysOnTop);
      } catch (e) {
        console.warn("snap failed", e);
      }
      await w.show();
    })();
  }, []);

  useEffect(() => {
    const w = win();
    if (w) void w.setAlwaysOnTop(settings.window.alwaysOnTop);
  }, [settings.window.alwaysOnTop]);

  const { backdrop, backdropTint } = settings.appearance;
  useEffect(() => {
    if (!booted.current) return;
    void inv("set_backdrop", { kind: backdrop, tint: backdropTint }).catch(() => {});
  }, [backdrop, backdropTint]);

  const lastMon = useRef(settings.window.monitor);
  useEffect(() => {
    if (lastMon.current === settings.window.monitor) return;
    lastMon.current = settings.window.monitor;
    void inv("snap_to_monitor", { name: settings.window.monitor || null });
  }, [settings.window.monitor]);

  useEffect(() => {
    if (!isTauri) return;
    (async () => {
      const cur = await isEnabled();
      if (settings.window.autostart && !cur) await enable();
      if (!settings.window.autostart && cur) await disable();
    })().catch(() => {});
  }, [settings.window.autostart]);

  /* ── events from Rust ── */
  useEffect(() => {
    const un: Array<() => void> = [];
    const L = useLive.getState;
    (async () => {
      un.push(await on<Telemetry>("telemetry", (t) => L().setTelemetry(t)));
      un.push(await on<MediaState>("media", (m) => L().setMedia(m)));
      un.push(await on<{ active: boolean }>("fullscreen", (f) => L().setFs(f.active)));
      un.push(await on<{ text: string }>("clipboard", (c) => L().pushClip(c.text)));
      un.push(await on<boolean>("main-visibility", (v) => L().setVisible(v)));
      un.push(await on("toggle-dim", () => L().toggleDim()));
      un.push(await on("open-settings", () => L().openSettings(true)));
      un.push(
        await on<{ kind: "school" | "work" | "note"; text: string }>("capture-submit", (p) => {
          if (p.kind === "note") {
            void appendInbox(p.text);
            L().say("NOTE → INBOX");
          } else {
            const q = parseQuick(p.text);
            if (q.title) useApp.getState().addTask(p.kind, q.title, q.pri, q.due);
            L().say(`TASK → ${p.kind.toUpperCase()}`);
          }
        }),
      );
    })();
    const vis = () => L().setVisible(!document.hidden);
    document.addEventListener("visibilitychange", vis);
    return () => {
      un.forEach((f) => f());
      document.removeEventListener("visibilitychange", vis);
    };
  }, []);

  /* ── global shortcuts ── */
  useEffect(() => {
    if (!isTauri) return;
    let dead = false;
    (async () => {
      await unregisterAll().catch(() => {});
      if (dead) return;
      const tryReg = async (acc: string, fn: () => void, name: string) => {
        if (!acc) return;
        try {
          await register(acc, (e) => {
            if (e.state === "Pressed") fn();
          });
        } catch {
          say(`HOTKEY ${name} UNAVAILABLE`);
        }
      };
      await tryReg(settings.hotkeys.dim, () => useLive.getState().toggleDim(), "DIM");
      await tryReg(settings.hotkeys.capture, () => void inv("open_capture"), "CAPTURE");
    })();
    return () => {
      dead = true;
    };
  }, [settings.hotkeys.dim, settings.hotkeys.capture, say]);

  /* ── tell Rust what to poll ── */
  useEffect(() => {
    void inv("set_runtime", {
      cfg: {
        mode: !visible ? "paused" : dimNow ? "dim" : "normal",
        lhm: settings.modules.telemetry ? settings.data.lhmUrl.trim() : "",
        fullscreen_watch: settings.auto.fullscreenDim,
        clipboard_watch: settings.data.clipboardHistory,
      },
    });
  }, [visible, dimNow, settings.modules.telemetry, settings.data.lhmUrl, settings.auto.fullscreenDim, settings.data.clipboardHistory]);

  /* ── weather ── */
  const wxKey = `${settings.data.city}|${settings.data.units}`;
  const wxLast = useRef({ key: "", at: 0 });
  useEffect(() => {
    if (!settings.modules.weather) return;
    const run = async () => {
      const st = useApp.getState();
      const stale = Date.now() - wxLast.current.at > 20 * 60e3;
      if (wxLast.current.key === wxKey && !stale) return;
      if (!useLive.getState().visible) return;
      wxLast.current = { key: wxKey, at: Date.now() };
      try {
        st.setWeather(await fetchWeather(settings.data.city, settings.data.units, st.weatherCache));
      } catch (e) {
        console.warn("weather", e);
        wxLast.current.at = Date.now() - 19 * 60e3; // retry in ~1 min
      }
    };
    void run();
    const id = window.setInterval(run, 60e3);
    return () => window.clearInterval(id);
  }, [wxKey, settings.modules.weather, settings.data.city, settings.data.units]);

  /* ── calendar (iCal) ── */
  const calKey = settings.data.icsUrl;
  const calLast = useRef({ key: "", at: 0 });
  useEffect(() => {
    if (!settings.modules.calendar || !calKey.trim()) return;
    const every = Math.max(5, settings.data.icsRefreshMin) * 60e3;
    const run = async () => {
      if (calLast.current.key === calKey && Date.now() - calLast.current.at < every) return;
      if (!useLive.getState().visible) return;
      calLast.current = { key: calKey, at: Date.now() };
      try {
        useApp.getState().setCal(await fetchEvents(calKey));
      } catch (e) {
        console.warn("ics", e);
        calLast.current.at = Date.now() - every + 60e3; // retry in ~1 min
      }
    };
    void run();
    const id = window.setInterval(run, 60e3);
    return () => window.clearInterval(id);
  }, [calKey, settings.modules.calendar, settings.data.icsRefreshMin]);

  /* ── night schedule ── */
  useEffect(() => {
    const check = () => {
      const a = useApp.getState().settings.auto;
      const m = minutesNow(Date.now());
      const f = hm(a.nightFrom);
      const t = hm(a.nightTo);
      const night = f === t ? false : f < t ? m >= f && m < t : m >= f || m < t;
      useLive.getState().setNight(a.nightDim && night);
    };
    check();
    const id = window.setInterval(check, 30e3);
    return () => window.clearInterval(id);
  }, [settings.auto.nightDim, settings.auto.nightFrom, settings.auto.nightTo]);

  /* ── deadline notifications (once per task per threshold) ── */
  useEffect(() => {
    if (!settings.auto.notify || !isTauri) return;
    const sent = new Set<string>(JSON.parse(localStorage.getItem("tb:notified") || "[]"));
    const ping = async (key: string, title: string, body: string) => {
      if (sent.has(key)) return;
      sent.add(key);
      localStorage.setItem("tb:notified", JSON.stringify([...sent].slice(-300)));
      try {
        let ok = await isPermissionGranted();
        if (!ok) ok = (await requestPermission()) === "granted";
        if (ok) sendNotification({ title, body });
      } catch {
        /* ignore */
      }
    };
    const check = () => {
      const now = Date.now();
      for (const t of useApp.getState().tasks) {
        if (t.done || !t.due) continue;
        const left = t.due - now;
        if (left > 0 && left <= 3600e3) void ping(`${t.id}:1h:${t.due}`, "Due within the hour", t.title);
        else if (left <= 0 && left > -3600e3) void ping(`${t.id}:over:${t.due}`, "Overdue", t.title);
      }
    };
    check();
    const id = window.setInterval(check, 60e3);
    return () => window.clearInterval(id);
  }, [settings.auto.notify]);

  /* ── pomodoro phase completion ── */
  const pomo = useApp((s) => s.pomo);
  useEffect(() => {
    if (pomo.phase === "idle" || !pomo.endsAt) return;
    const ms = Math.max(0, pomo.endsAt - Date.now());
    const id = window.setTimeout(() => {
      const st = useApp.getState();
      const f = st.settings.focus;
      const notify = (title: string, body: string) => {
        if (isTauri && st.settings.auto.notify) {
          try { sendNotification({ title, body }); } catch { /* ignore */ }
        }
      };
      if (pomo.phase === "work") {
        st.logFocus({ t: Date.now(), mins: f.work, taskId: pomo.taskId });
        st.setPomo({ phase: "break", endsAt: Date.now() + f.brk * 60e3, taskId: pomo.taskId, session: pomo.session + 1 });
        notify("Focus block complete", `Break for ${f.brk} min`);
      } else {
        st.setPomo({ phase: "idle", session: pomo.session });
        notify("Break over", "Ready for the next block");
      }
    }, ms);
    return () => window.clearTimeout(id);
  }, [pomo.phase, pomo.endsAt, pomo.session, pomo.taskId]);

  /* ── rolling daily backup ── */
  useEffect(() => {
    if (!settings.backup.auto) return;
    const run = () => void autoBackup(settings.backup.keep).catch((e) => console.warn("backup", e));
    const first = window.setTimeout(run, 8000);
    const id = window.setInterval(run, 3600e3);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [settings.backup.auto, settings.backup.keep]);

  /* ── scheduled AI task scan (read-only, off by default) ── */
  useEffect(() => {
    if (!settings.ai.enabled || !isTauri) return;
    const check = () => {
      const a = useApp.getState().settings.ai;
      if (Date.now() - a.lastScan >= a.everyHours * 3600e3) void runScan(false);
    };
    const first = window.setTimeout(check, 60e3);
    const id = window.setInterval(check, 10 * 60e3);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [settings.ai.enabled]);

  return null;
}
