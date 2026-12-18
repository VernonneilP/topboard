export type Pri = 1 | 2 | 3;
export type ListId = "school" | "work";

export interface Task {
  id: string;
  list: ListId;
  title: string;
  pri: Pri;
  due?: number;
  done: boolean;
  created: number;
  doneAt?: number;
  ai?: string; // set when the AI scan added it: where it came from
}

export interface Suggestion {
  id: string;
  list: ListId;
  title: string;
  pri: Pri;
  due?: number;
  src: string;
  kind?: "add" | "done" | "remove"; // default add
  taskId?: string; // for done/remove: the board task it refers to
}

export interface BatchEvent {
  t: number;
  n: number;
}

export interface Batch {
  id: string;
  client: string;
  label: string;
  done: number;
  total: number;
  rate: number;
  currency: string;
  log: BatchEvent[];
  created: number;
}

export interface Snippet {
  id: string;
  label: string;
  text: string;
}

export interface Launch {
  id: string;
  label: string;
  target: string;
}

export interface Block {
  id: string;
  title: string;
  place?: string;
  days: number[]; // 0 = Sunday
  start: string; // HH:MM
  end: string;
}

export interface Milestone {
  id: string;
  title: string;
  date: number;
}

export interface FocusLog {
  t: number;
  mins: number;
  taskId?: string;
}

export interface Pomo {
  phase: "idle" | "work" | "break";
  endsAt?: number;
  taskId?: string;
  startedAt?: number;
  session: number;
}

export type PresetId = "aero" | "graphite" | "sheet" | "cork";

export type Backdrop = "acrylic" | "blur" | "mica" | "none";

export interface Appearance {
  v: number; // settings schema, bump to reset look defaults
  preset: PresetId;
  backdrop: Backdrop; // real OS backdrop behind the transparent window
  backdropTint: number; // 0..1 darkness of the OS layer
  accent: string;
  blur: number; // px
  glass: number; // 0..0.3 white sheen strength
  tint: number; // 0..0.9 panel darkness
  radius: number; // px
  gap: number; // px
  wallpaper: "aero" | "graphite" | "obsidian" | "cork";
  fontSans: "geist" | "space";
  fontMono: "jetbrains" | "plex";
  scale: number; // 0.8..1.3
}

export interface Modules {
  ticker: boolean;
  school: boolean;
  work: boolean;
  batch: boolean;
  focus: boolean;
  schedule: boolean;
  notes: boolean;
  snippets: boolean;
  launcher: boolean;
  telemetry: boolean;
  media: boolean;
  weather: boolean;
  calendar: boolean;
  worldclock: boolean;
}

export interface Settings {
  appearance: Appearance;
  modules: Modules;
  window: {
    monitor: string;
    alwaysOnTop: boolean;
    locked: boolean;
    autostart: boolean;
    snapOnStart: boolean;
  };
  hotkeys: { dim: string; capture: string };
  data: {
    icsUrl: string;
    icsRefreshMin: number;
    city: string;
    units: "c" | "f";
    lhmUrl: string;
    secondTz: string;
    clipboardHistory: boolean;
    clock24: boolean;
  };
  focus: { work: number; brk: number };
  auto: {
    fullscreenDim: boolean;
    nightDim: boolean;
    nightFrom: string;
    nightTo: string;
    dimLevel: number; // 0.2..1
    notify: boolean;
    pixelShift: boolean;
  };
  goals: { dailyItems: number };
  board: { dropFolder: boolean; dropDir: string }; // dropDir "" = Pictures\\TopBoard drop
  backup: { auto: boolean; keep: number };
  ai: {
    enabled: boolean; // scheduled scans
    everyHours: number;
    review: boolean; // true = suggestions wait for a click, false = added straight away
    folders: string[];
    lastScan: number;
  };
  burnin: {
    shiftMin: number; // minutes between layout nudges (0 = off)
    shiftPx: number; // max px of drift
    dimChrome: boolean; // slowly fade static borders and labels
    idleDimMin: number; // minutes with no input before dimming (0 = off)
    idleDimLevel: number; // 0.1..1
    saverMin: number; // minutes with no input before the blank-out saver (0 = off)
    saver: "black" | "clock";
  };
}

export interface CalEvent {
  id: string;
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  where?: string;
}

export interface WeatherData {
  at: number;
  city: string;
  temp: number;
  feels: number;
  code: number;
  isDay: boolean;
  wind: number;
  hi: number;
  lo: number;
  rain: number;
  lat: number;
  lon: number;
}

export interface Telemetry {
  cpu: number;
  cpu_name: string;
  ram_used: number;
  ram_total: number;
  gpu: null | {
    name: string;
    util: number;
    temp: number;
    mem_used: number;
    mem_total: number;
    power_w: number | null;
  };
  cpu_temp: number | null;
  net_down: number;
  net_up: number;
  ping: number | null;
  disks: { mount: string; total: number; free: number }[];
}

export interface MediaState {
  has: boolean;
  key: string;
  app: string;
  title: string;
  artist: string;
  album: string;
  status: string;
  pos: number;
  dur: number;
  ts: number;
  thumb: string | null;
}

export interface MonitorInfo {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  wx: number;
  wy: number;
  ww: number;
  wh: number;
  scale: number;
  primary: boolean;
}

// ───────── cork board (paper look): where every object sits, plus notes and photos added on the board
export interface BoardPos { x: number; y: number; z: number; r?: number; s?: number } // x/y in % of the cork area, r = tilt after re-pinning, s = size (1 = real size)
export interface BoardNote { id: string; x: number; y: number; z: number; rot: number; s?: number; color: string; text: string }
export interface BoardPhoto { id: string; x: number; y: number; z: number; rot: number; s?: number; w: number; pin: string } // image in $APPDATA/board/<id>.txt
export interface BoardState { pos: Record<string, BoardPos>; notes: BoardNote[]; photos: BoardPhoto[]; z: number }
/** "Home" spots that Tidy puts everything back to: fixed objects by id, plus added notes and photos. */
export interface BoardHome { pos: Record<string, BoardPos>; spots: Record<string, { x: number; y: number; rot: number; s?: number }> }
