// Desktop build only: your real board photos and item list, bundled into the exe from board-photos/.
// The web build swaps this file for bundled.web.ts (see vite.config.ts), so nothing private is published.
import type { CorkItem } from "./cork";

export const BUNDLED_FILES = import.meta.glob<string>("../../board-photos/*.{jpg,jpeg,png,webp,JPG,JPEG,PNG,WEBP}", {
  eager: true,
  query: "?url",
  import: "default",
});

const items = import.meta.glob<CorkItem[]>("../../board-photos/items.json", { eager: true, import: "default" });
export const BUNDLED_ITEMS: CorkItem[] = Object.values(items)[0] ?? [];
