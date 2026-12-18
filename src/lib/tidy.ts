// Tidy: every object glides back to its home spot (the layout you keep), with an Undo for a few seconds.
import { create } from "zustand";
import { useApp } from "../state/app";
import type { BoardState } from "./types";

export const useTidy = create<{ undo: BoardState | null; at: number }>(() => ({ undo: null, at: 0 }));
let timer: number | undefined;

export function tidy() {
  const prev = useApp.getState().tidyBoard();
  useTidy.setState({ undo: prev, at: Date.now() });
  window.clearTimeout(timer);
  timer = window.setTimeout(() => useTidy.setState({ undo: null }), 8000);
}

export function undoTidy() {
  const u = useTidy.getState().undo;
  if (!u) return;
  window.clearTimeout(timer);
  useApp.getState().setBoard(u);
  useTidy.setState({ undo: null, at: Date.now() });
}
