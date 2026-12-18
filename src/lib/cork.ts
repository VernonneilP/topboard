// Cork Board look: the real pinboard behind the top monitor, rebuilt item by item.
// Pictures live in board-photos/ (see its README) and are bundled at build time,
// so replace one and rebuild.

export type PinColor = "red" | "green" | "yellow" | "blue" | "white";
/** print: photo paper, pinned at the top. note: sticky note. card: laminated tag hanging from its clip or ring.
 *  hang: a keychain cut-out hanging from its ring. */
export type ItemKind = "print" | "note" | "card" | "hang";

export interface CorkItem {
  id: string;
  file: string; // base name in board-photos
  back?: string; // the other side, shown by flipping it in the enlarged view
  backTurn?: number; // degrees the back is printed turned against the front (e.g. a portrait tag with a landscape back)
  label: string;
  kind: ItemKind;
  cm: number; // real width in centimetres; everything shares one scale, so sizes match the real things
  aspect: number; // height / width of the picture (sizes the item before the image loads)
  x: number; // left, % of cork width
  y: number; // top, % of cork height
  rot: number; // degrees
  pins: PinColor[]; // print/note: one pin top centre, or two at the top corners
  pin?: [number, number]; // card/hang: where the pin goes through, as a fraction of the picture
}

/** % of the cork width per real centimetre: about 14 px/cm on the 1920 px top monitor. */
export const CM = 0.77;

// The real items (labels, sizes, spots, pins) are private, so they live next to the photos in
// board-photos/items.json, which never goes to GitHub. The PC uploads both to your sync database and
// the web app reads them from there after you sign in (see assets.ts).


// ───────── widgets as paper objects ─────────
export type Skin = "receipt" | "index" | "sticky" | "graph" | "kraft" | "calendar" | "notepad" | "tags" | "tickets";
export type WidgetId = "header" | "stats" | "ticker" | "school" | "work" | "batch" | "focus" | "schedule" | "notes" | "snippets" | "launcher";

export interface WidgetObj {
  id: WidgetId;
  skin: Skin;
  x: number; y: number; w: number; h: number; // % of the cork area
  rot: number;
  pins: PinColor[] | "tape";
}

export const WIDGETS: WidgetObj[] = [
  { id: "header", skin: "receipt", x: 1, y: 1.3, w: 98, h: 9.8, rot: -0.3, pins: "tape" },
  { id: "stats", skin: "receipt", x: 1.6, y: 12.2, w: 68, h: 8.8, rot: 0.4, pins: "tape" },
  { id: "ticker", skin: "receipt", x: 70.8, y: 13, w: 27.4, h: 4.6, rot: -0.8, pins: "tape" },
  { id: "school", skin: "index", x: 1, y: 22.5, w: 18.8, h: 43.5, rot: -1.2, pins: ["red"] },
  { id: "work", skin: "sticky", x: 20.4, y: 23.5, w: 18.8, h: 42, rot: 1, pins: ["blue"] },
  { id: "batch", skin: "graph", x: 39.9, y: 22.5, w: 13.8, h: 25.5, rot: -0.7, pins: ["green", "yellow"] },
  { id: "focus", skin: "kraft", x: 40.2, y: 49.2, w: 13.4, h: 24.5, rot: 1.4, pins: ["white"] },
  { id: "schedule", skin: "calendar", x: 54.6, y: 23, w: 14.8, h: 43, rot: 1.1, pins: ["red"] },
  { id: "notes", skin: "notepad", x: 70.2, y: 22, w: 13.4, h: 44, rot: -1.3, pins: ["yellow"] },
  { id: "snippets", skin: "tags", x: 84.4, y: 21.5, w: 14.6, h: 23, rot: 1.6, pins: ["green"] },
  { id: "launcher", skin: "tickets", x: 84.6, y: 46.2, w: 14.4, h: 21, rot: -1.5, pins: ["blue"] },
];

export const NOTE_COLORS = ["#f7e07a", "#f6c6d0", "#bfe3f2", "#c9eac0", "#f8cf9e"];

export const PIN_HEX: Record<PinColor, string> = {
  red: "#d6302a",
  green: "#2f9a4c",
  yellow: "#f0c12e",
  blue: "#2c6cd4",
  white: "#f3f1ec",
};

export { photo, boardItems, useAssets } from "./assets";
