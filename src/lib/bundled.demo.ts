// Phone sample build: drawn stand-ins (demo-photos/), laid out like the real board. No private photos.
import type { CorkItem } from "./cork";

export const BUNDLED_FILES = import.meta.glob<string>("../../demo-photos/*.svg", { eager: true, query: "?url", import: "default" });

const items = import.meta.glob<CorkItem[]>("../../demo-photos/items.json", { eager: true, import: "default" });
export const BUNDLED_ITEMS: CorkItem[] = Object.values(items)[0] ?? [];
