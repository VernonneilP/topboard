import type { Appearance, PresetId, Settings } from "./types";

export const LOOK_VERSION = 4;

export const PRESETS: Record<PresetId, { label: string; note: string; values: Partial<Appearance> }> = {
  aero: {
    label: "Liquid Glass",
    note: "See-through acrylic. Wallpaper and windows blur behind it.",
    values: { backdrop: "acrylic", backdropTint: 0.14, blur: 0, glass: 0.1, tint: 0.14, radius: 20, gap: 12, wallpaper: "aero" },
  },
  graphite: {
    label: "Smoked Glass",
    note: "Darker, calmer glass for a dim room.",
    values: { backdrop: "acrylic", backdropTint: 0.62, blur: 0, glass: 0.07, tint: 0.34, radius: 16, gap: 10, wallpaper: "graphite" },
  },
  sheet: {
    label: "Instrument Sheet",
    note: "Opaque matte, hairline grid. Lowest GPU cost.",
    values: { backdrop: "none", backdropTint: 0.5, blur: 0, glass: 0, tint: 0.92, radius: 1, gap: 0, wallpaper: "obsidian" },
  },
  cork: {
    label: "Cork Board",
    note: "Your real pinboard. Every widget is paper you can drag.",
    values: { backdrop: "none", backdropTint: 0.5, blur: 0, glass: 0, tint: 0.74, radius: 10, gap: 18, wallpaper: "cork" },
  },
};

export const ACCENTS = [
  { name: "Signal blue", hex: "#3d8bff" },
  { name: "Cyan", hex: "#22c7e6" },
  { name: "Amber", hex: "#f59e0b" },
  { name: "Orange", hex: "#ea580c" },
  { name: "Green", hex: "#34c98a" },
  { name: "Off white", hex: "#e8eef5" },
];

export const defaultSettings: Settings = {
  appearance: {
    v: LOOK_VERSION,
    preset: "aero",
    accent: "#3d8bff",
    backdrop: "acrylic",
    backdropTint: 0.14,
    blur: 0,
    glass: 0.1,
    tint: 0.14,
    radius: 20,
    gap: 12,
    wallpaper: "aero",
    fontSans: "geist",
    fontMono: "jetbrains",
    scale: 1,
  },
  modules: {
    ticker: true,
    school: true,
    work: true,
    batch: true,
    focus: true,
    schedule: true,
    notes: true,
    snippets: true,
    launcher: true,
    telemetry: true,
    media: true,
    weather: true,
    calendar: true,
    worldclock: false,
  },
  window: { monitor: "", alwaysOnTop: false, locked: false, autostart: false, snapOnStart: true },
  hotkeys: { dim: "Ctrl+Alt+D", capture: "Ctrl+Alt+Space" },
  data: {
    icsUrl: "",
    icsRefreshMin: 30,
    city: "Manila",
    units: "c",
    lhmUrl: "",
    secondTz: "",
    clipboardHistory: false,
    clock24: true,
  },
  focus: { work: 25, brk: 5 },
  auto: {
    fullscreenDim: true,
    nightDim: false,
    nightFrom: "23:00",
    nightTo: "07:00",
    dimLevel: 0.6,
    notify: true,
    pixelShift: true,
  },
  goals: { dailyItems: 0 },
  board: { dropFolder: true, dropDir: "" },
  backup: { auto: true, keep: 7 },
  ai: { enabled: false, everyHours: 6, review: true, folders: [], lastScan: 0 },
  burnin: { shiftMin: 3, shiftPx: 6, dimChrome: true, idleDimMin: 20, idleDimLevel: 0.45, saverMin: 90, saver: "clock" },
};

export function mergeSettings(saved: unknown): Settings {
  // look schema changed (transparent window + liquid glass): drop old look numbers, keep the accent
  if (saved && typeof saved === "object") {
    const ap = (saved as { appearance?: Partial<Appearance> }).appearance;
    if (!ap || (ap.v ?? 0) < LOOK_VERSION) {
      (saved as { appearance?: Partial<Appearance> }).appearance = ap?.accent ? { accent: ap.accent } : {};
    }
  }
  const base = structuredClone(defaultSettings) as unknown as Record<string, unknown>;
  if (saved && typeof saved === "object") {
    for (const [k, v] of Object.entries(saved as Record<string, unknown>)) {
      const cur = base[k];
      if (cur && typeof cur === "object" && v && typeof v === "object") {
        base[k] = { ...(cur as object), ...(v as object) };
      }
    }
  }
  return base as unknown as Settings;
}
