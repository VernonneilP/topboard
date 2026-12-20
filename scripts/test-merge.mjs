// Tests for the sync merge (src/lib/merge.ts). Run: node scripts/test-merge.mjs  (Node 23.6+ loads .ts directly)
import assert from "node:assert/strict";
import { mergePath } from "../src/lib/merge.ts";

const J = JSON.stringify;
const T = (id, title, done = false) => ({ id, list: "work", title, done });
const seven = J([T("a", "one"), T("b", "two"), T("c", "three"), T("d", "four"), T("e", "five"), T("f", "six"), T("g", "seven")]);
const komune = J([{ id: "43403a02", client: "Komune", done: 111, total: 500 }]);
const list = { list: true, web: false };
const single = { list: false, web: false };
let n = 0;
const check = (name, got, want) => { assert.deepEqual(got === undefined ? undefined : JSON.parse(got), want === undefined ? undefined : JSON.parse(want), name); n++; };

// ── the 2026-12-20 wipe, first launch of the fixed version (no record of the device's last state yet)
check("empty batches on disk do not delete the batch", mergePath("batches", "[]", komune, komune, { ...list, trustEmpty: false }), komune);
check("missing activeBatch is not a delete", mergePath("activeBatch", '""', '"43403a02"', '"43403a02"', { ...single, trustEmpty: false }), '"43403a02"');
check("absent path is not a delete", mergePath("batches", undefined, komune, komune, { ...list, trustEmpty: false }), komune);

// ── with the record (healed at launch, so local equals what the device last held = base): nothing to change
check("healed local equals base: database copy kept", mergePath("tasks", seven, seven, seven, { ...list, trustEmpty: true }), seven);

// ── real edits still sync
check("real delete-all on this device still syncs", mergePath("batches", "[]", komune, komune, { ...list, trustEmpty: true }), "[]");
const six = J(JSON.parse(seven).slice(1));
check("deleting one task here syncs", mergePath("tasks", six, seven, seven, { ...list, trustEmpty: true }), six);
check("non-empty local edit syncs even on first launch", mergePath("tasks", six, seven, seven, { ...list, trustEmpty: false }), six);
const eight = J([...JSON.parse(seven), T("h", "eight")]);
check("task added elsewhere comes in", mergePath("tasks", seven, eight, seven, { ...list, trustEmpty: true }), eight);
check("both sides edited: merged", mergePath("tasks", six, eight, seven, { ...list, trustEmpty: true }), J([...JSON.parse(six), T("h", "eight")]));
check("deleted elsewhere is removed here", mergePath("activeBatch", '"x"', undefined, '"x"', { ...single, trustEmpty: true }), undefined);
check("single value changed here wins", mergePath("pinnedTask", '"b"', '"a"', '"a"', { ...single, trustEmpty: true }), '"b"');
check("first meeting keeps both lists", mergePath("tasks", J([T("a", "one")]), J([T("b", "two")]), undefined, { ...list, trustEmpty: true }), J([T("a", "one"), T("b", "two")]));
check("first meeting: PC single wins", mergePath("pinnedTask", '"pc"', '"db"', undefined, { ...single, trustEmpty: true }), '"pc"');
check("first meeting: web single takes database", mergePath("pinnedTask", '"web"', '"db"', undefined, { list: false, web: true, trustEmpty: true }), '"db"');
check("board_z takes the larger", mergePath("board_z", "300", "320", "300", { ...single, trustEmpty: true }), "320");

console.log(`merge: ${n} checks passed`);
