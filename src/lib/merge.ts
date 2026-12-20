// The sync merge, kept free of Firebase and app state so it can be tested on its own (scripts/test-merge.mjs).
// Values are JSON strings, one per synced path; undefined means the path is absent on that side.

const keyOf = (x: unknown) => (x && typeof x === "object" && "id" in x ? String((x as { id: unknown }).id) : JSON.stringify(x));

/** Three-way merge of two versions of a list of things with ids: keeps additions from both sides,
 *  honours a delete from either side, and prefers whichever side changed an item. */
export function merge3(lj: string, rj: string, bj: string | undefined): string {
  const L = (JSON.parse(lj) ?? []) as unknown[], R = (JSON.parse(rj) ?? []) as unknown[];
  const B = bj ? ((JSON.parse(bj) ?? []) as unknown[]) : null;
  const mL = new Map(L.map((x) => [keyOf(x), x])), mR = new Map(R.map((x) => [keyOf(x), x]));
  const mB = B ? new Map(B.map((x) => [keyOf(x), x])) : null;
  const js = JSON.stringify;
  const out: unknown[] = [];
  const seen = new Set<string>();
  for (const x of [...L, ...R]) {
    const id = keyOf(x);
    if (seen.has(id)) continue;
    seen.add(id);
    const l = mL.get(id), r = mR.get(id), b = mB?.get(id);
    let v: unknown = null;
    if (l !== undefined && r !== undefined) v = js(l) === js(r) ? l : b !== undefined && js(l) === js(b) ? r : l;
    else if (l !== undefined) v = b !== undefined && js(b) === js(l) ? null : l; // gone remotely unless changed here
    else if (r !== undefined) v = b !== undefined && js(b) === js(r) ? null : r; // gone here unless changed there
    if (v !== null) out.push(v);
  }
  return JSON.stringify(out);
}

const EMPTY = new Set<string | undefined>([undefined, "null", "[]", "{}", '""']);

/** Decide one path at sign-in. l = this device, r = the database, b = the last state the two agreed on.
 *  `trustEmpty` is false on the first launch of a version that records the device's last state: then an empty
 *  local copy is read as "missing", never as "deleted here". */
export function mergePath(path: string, l: string | undefined, r: string | undefined, b: string | undefined,
  o: { list: boolean; web: boolean; trustEmpty: boolean }): string | undefined {
  if (l === r) return l;
  if (path === "board_z") return String(Math.max(Number(l ?? 0), Number(r ?? 0)));
  if (b === undefined) {
    // first meeting: keep both sides' lists; for single values the PC's copy wins on its first sync,
    // and the database's copy wins on a new phone or laptop
    if (r === undefined) return l;
    if (l === undefined) return r;
    if (o.list) return merge3(l, r, undefined);
    return o.web ? r : l;
  }
  const lc = l !== b && (o.trustEmpty || !EMPTY.has(l)), rc = r !== b;
  if (!lc) return r; // nothing changed here (or the local copy can't be trusted): the database's copy
  if (!rc) return l;
  if (o.list && l !== undefined && r !== undefined) return merge3(l, r, b);
  return l ?? r; // both changed: the edit on this device is the latest you made here
}
