import { create } from "zustand";
import { useSyncExternalStore } from "react";
import type { MediaState, Telemetry } from "../lib/types";
import { useApp } from "./app";

export interface ClipItem {
  id: string;
  text: string;
  at: number;
}

interface LiveState {
  telemetry: Telemetry | null;
  media: MediaState | null;
  visible: boolean;
  fsActive: boolean;
  manualDim: boolean | null; // null = automatic
  settingsOpen: boolean;
  night: boolean;
  clips: ClipItem[];
  toast: string;
  setTelemetry: (t: Telemetry) => void;
  setMedia: (m: MediaState) => void;
  setVisible: (v: boolean) => void;
  setFs: (v: boolean) => void;
  setNight: (v: boolean) => void;
  setManualDim: (v: boolean | null) => void;
  toggleDim: () => void;
  openSettings: (v: boolean) => void;
  pushClip: (text: string) => void;
  clearClips: () => void;
  say: (msg: string) => void;
}

let toastTimer: number | undefined;

export const useLive = create<LiveState>((set, get) => ({
  telemetry: null,
  media: null,
  visible: true,
  fsActive: false,
  manualDim: null,
  settingsOpen: false,
  night: false,
  clips: [],
  toast: "",
  setTelemetry: (telemetry) => set({ telemetry }),
  setMedia: (media) => set({ media }),
  setVisible: (visible) => set({ visible }),
  setFs: (fsActive) => set({ fsActive, manualDim: null }),
  setNight: (night) => set((s) => (s.night === night ? s : { night, manualDim: null })),
  setManualDim: (manualDim) => set({ manualDim }),
  toggleDim: () => set((s) => ({ manualDim: !effectiveDim(s) })),
  openSettings: (settingsOpen) => set({ settingsOpen }),
  pushClip: (text) =>
    set((s) => {
      if (s.clips[0]?.text === text) return s;
      const rest = s.clips.filter((c) => c.text !== text);
      return { clips: [{ id: crypto.randomUUID().slice(0, 8), text, at: Date.now() }, ...rest].slice(0, 20) };
    }),
  clearClips: () => set({ clips: [] }),
  say: (toast) => {
    set({ toast });
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => set({ toast: "" }), 1800);
    void get;
  },
}));

type DimInputs = Pick<LiveState, "manualDim" | "fsActive" | "night">;

export function effectiveDim(s: DimInputs): boolean {
  if (s.manualDim !== null) return s.manualDim;
  const a = useApp.getState().settings.auto;
  return (a.fullscreenDim && s.fsActive) || (a.nightDim && s.night);
}

export function useDim(): boolean {
  const manualDim = useLive((s) => s.manualDim);
  const fsActive = useLive((s) => s.fsActive);
  const night = useLive((s) => s.night);
  const auto = useApp((s) => s.settings.auto);
  if (manualDim !== null) return manualDim;
  return (auto.fullscreenDim && fsActive) || (auto.nightDim && night);
}

/** Shared tickers so N components share one timer. Returns Date.now() at each tick. */
const tickers = new Map<number, { listeners: Set<() => void>; value: number; id?: number }>();

function tickerFor(ms: number) {
  let t = tickers.get(ms);
  if (!t) {
    t = { listeners: new Set(), value: Date.now() };
    tickers.set(ms, t);
  }
  return t;
}

const subscribers = new Map<number, (cb: () => void) => () => void>();

function subscriberFor(ms: number) {
  let sub = subscribers.get(ms);
  if (!sub) {
    sub = (cb) => {
      const t = tickerFor(ms);
      t.listeners.add(cb);
      if (t.listeners.size === 1) {
        t.value = Date.now();
        t.id = window.setInterval(() => {
          t.value = Date.now();
          t.listeners.forEach((l) => l());
        }, ms);
      }
      return () => {
        t.listeners.delete(cb);
        if (t.listeners.size === 0) {
          window.clearInterval(t.id);
          t.id = undefined;
        }
      };
    };
    subscribers.set(ms, sub);
  }
  return sub;
}

export function useTick(ms: number): number {
  // subscribe must be referentially stable per interval, or React resubscribes every render
  return useSyncExternalStore(subscriberFor(ms), () => tickerFor(ms).value);
}
