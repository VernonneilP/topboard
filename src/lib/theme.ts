import type { CSSProperties } from "react";
import type { Appearance } from "./types";

const TINT: Record<Appearance["wallpaper"], string> = {
  aero: "17 20 27",
  graphite: "16 17 20",
  obsidian: "17 17 19",
  cork: "22 19 17", // warm smoked acrylic over cork
};

const SANS = { geist: '"Geist Variable", system-ui, sans-serif', space: '"Space Grotesk Variable", system-ui, sans-serif' };
const MONO = {
  jetbrains: '"JetBrains Mono Variable", ui-monospace, monospace',
  plex: '"IBM Plex Mono", ui-monospace, monospace',
};

export function themeVars(a: Appearance): CSSProperties {
  const sheet = a.wallpaper === "obsidian";
  // without a real OS backdrop there is nothing to see through: keep text readable
  const tint = a.backdrop === "none" && !sheet ? Math.max(a.tint, 0.74) : a.tint;
  const v: Record<string, string | number> = {
    "--accent": a.accent,
    "--blur": `${a.blur}px`,
    "--bf": a.blur > 0 ? `blur(${a.blur}px) saturate(150%)` : "none",
    "--glass": a.glass,
    "--tint": tint,
    "--tint-rgb": TINT[a.wallpaper],
    "--radius": `${a.radius}px`,
    "--gap": `${a.gap}px`,
    "--ui": a.scale,
    "--sans": SANS[a.fontSans],
    "--mono": MONO[a.fontMono],
    "--hair": sheet ? "#222226" : "rgb(255 255 255 / 0.16)",
    "--hair-soft": sheet ? "#1a1a1d" : "rgb(255 255 255 / 0.08)",
    "--ink": sheet ? "#ededea" : "#f6f8fb",
    "--ink2": sheet ? "rgb(161 161 170 / 0.95)" : "rgb(236 241 248 / 0.72)",
    "--ink3": sheet ? "#71717a" : "rgb(236 241 248 / 0.48)",
  };
  return v as CSSProperties;
}
