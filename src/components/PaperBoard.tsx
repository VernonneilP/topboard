import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useApp } from "../state/app";
import { CM, NOTE_COLORS, WIDGETS, boardItems, photo, useAssets, type PinColor, type WidgetObj } from "../lib/cork";
import { dropAdded, readAdded, storeAdded } from "../lib/assets";
import { endDrag, streamDrag, useSync, type Drag } from "../lib/sync";
import { WEB } from "../lib/env";
import { inv, isTauri } from "../lib/tauri";
import { undoTidy, useTidy } from "../lib/tidy";
import { uid } from "../lib/util";
import type { BoardNote, BoardPhoto, BoardPos } from "../lib/types";
import { BoardSurface, ItemFace, Pins } from "./CorkBoard";
import { Header } from "./Header";
import { Ticker } from "./Ticker";
import { Footer } from "./Footer";
import { TaskPanel } from "./TaskPanel";
import { BatchPanel } from "./BatchPanel";
import { FocusPanel } from "./FocusPanel";
import { SchedulePanel } from "./SchedulePanel";
import { NotesPanel } from "./NotesPanel";
import { SnippetsPanel } from "./SnippetsPanel";
import { LauncherPanel } from "./LauncherPanel";

// Pressing on these never starts a drag: they keep their own clicks, typing and task re-ordering.
const NODRAG = "button, input, textarea, select, a, [role=switch], .row, .panel-body, .nodrag";
const PIN_ORDER: PinColor[] = ["red", "green", "yellow", "blue", "white"];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const tilt = () => Math.round((Math.random() * 8 - 4) * 10) / 10;

// ───────── hand physics ─────────
// Picking something up pulls its pin: it rises toward you (perspective + a longer, softer shadow), leans into the
// direction you move it, and swings on its pin from your hand's acceleration. Letting go pushes the pin back in:
// it dips past flat, then settles, keeping a little of the swing as its new tilt. Keychains and tags keep swinging
// on their pin after you let go, and sway when the pointer brushes past them. Nothing animates while untouched.

interface Phys {
  held: boolean; moved: boolean; pending: boolean; active: boolean;
  sx: number; sy: number; dx: number; dy: number; pdx: number; pdy: number; // pointer start, offset, offset last frame
  gx: number; gy: number; bw: number; bh: number; // grab point and box size, px
  vx: number; vy: number; pvx: number; ax: number; // hand velocity (px/s) and acceleration
  lift: number; liftV: number; rx: number; rxV: number; ry: number; ryV: number; th: number; thV: number;
  rot0: number; raf: number; last: number;
  cx: number; cy: number; sc: number; // resizing while held: offset that keeps the grab point under the hand, size
  lx: number; ly: number; pid: number; pid2: number; qx: number; qy: number; pd0: number; ps0: number; // two-finger pinch
  off: (() => void) | null;
}
const fresh = (): Phys => ({
  held: false, moved: false, pending: false, active: false, sx: 0, sy: 0, dx: 0, dy: 0, pdx: 0, pdy: 0,
  gx: 0, gy: 0, bw: 0, bh: 0, vx: 0, vy: 0, pvx: 0, ax: 0,
  lift: 0, liftV: 0, rx: 0, rxV: 0, ry: 0, ryV: 0, th: 0, thV: 0, rot0: 0, raf: 0, last: 0,
  cx: 0, cy: 0, sc: 1, lx: 0, ly: 0, pid: -1, pid2: -1, qx: 0, qy: 0, pd0: 1, ps0: 1, off: null,
});
const MIN_SIZE = 0.4, MAX_SIZE = 3;

/** The web app on a phone held upright is drawn turned a quarter (it is landscape only). */
export const stageTurned = () => WEB && document.documentElement.classList.contains("turned");

/** Pointer movement on screen → movement in the cork's own pixels (undoes the stage's scale and turn). */
function toLocal(sx: number, sy: number, layer: HTMLElement | null): [number, number] {
  if (!layer) return [sx, sy];
  const turned = stageTurned();
  const r = layer.getBoundingClientRect();
  const k = (turned ? r.height : r.width) / layer.offsetWidth || 1;
  return turned ? [sy / k, -sx / k] : [sx / k, sy / k];
}

type Pivot = [number, number]; // where the pin is, as a fraction of the box
const baseTransform = (pv: Pivot, rot: number) =>
  `translate(${pv[0] * 100}%, ${pv[1] * 100}%) rotate(${rot}deg) translate(${-pv[0] * 100}%, ${-pv[1] * 100}%)`;

/** Anything on the cork: drag to move (kept after restart), click when it did not move.
 *  Resizable things also change size while held: scroll the wheel, or pinch with a second finger. */
function Obj({ id, x, y, z, rot, w, h, s = 1, resizable = false, layer, className = "", pivot = [0.5, 0], swing = "paper", ghost, onTap, onHover, children }: {
  id: string; x: number; y: number; z: number; rot: number; w: number; h?: number; s?: number; resizable?: boolean;
  layer: RefObject<HTMLDivElement | null>; className?: string; pivot?: Pivot; swing?: "paper" | "hang";
  ghost?: Drag; // being dragged on another screen right now
  onTap?: () => void;
  onHover?: (el: HTMLElement | null) => void; // mouse resting on it (for the peek), null when it leaves or is grabbed
  children: ReactNode;
}) {
  const el = useRef<HTMLDivElement>(null);
  const P = useRef<Phys>(fresh());
  const moveObj = useApp((s) => s.moveObj);
  const hang = swing === "hang";
  const props = useRef({ rot, pivot, hang, z, w, s, resizable });
  props.current = { rot, pivot, hang, z, w, s, resizable };

  const paint = () => {
    const e = el.current, p = P.current;
    if (!e) return;
    const { rot: r, pivot: pv } = props.current;
    const PX = pv[0] * p.bw, PY = pv[1] * p.bh;
    e.style.transform =
      `translate(${p.dx + p.cx}px, ${p.dy + p.cy}px) translate(${PX}px, ${PY}px) rotate(${r + p.th}deg) translate(${p.gx - PX}px, ${p.gy - PY}px) ` +
      `perspective(900px) translateZ(${p.lift * 46}px) rotateX(${p.rx}deg) rotateY(${p.ry}deg) translate(${-p.gx}px, ${-p.gy}px)`;
    e.style.setProperty("--lift", Math.max(0, p.lift).toFixed(3));
    e.style.setProperty("--ry", p.ry.toFixed(2));
  };

  const rest = () => {
    const e = el.current, p = P.current;
    p.active = false;
    if (!e) return;
    const { rot: r, pivot: pv, z: zz } = props.current;
    e.style.transform = baseTransform(pv, r);
    e.style.removeProperty("--lift");
    e.style.removeProperty("--ry");
    e.style.zIndex = String(zz);
    e.classList.remove("held");
  };

  const step = (t: number) => {
    const p = P.current;
    const dt = Math.min(1 / 30, Math.max(1 / 240, (t - (p.last || t - 16)) / 1000));
    p.last = t;
    // hand velocity and acceleration, smoothed
    const vx = (p.dx - p.pdx) / dt, vy = (p.dy - p.pdy) / dt;
    p.pdx = p.dx; p.pdy = p.dy;
    p.vx += (vx - p.vx) * 0.35; p.vy += (vy - p.vy) * 0.35;
    const ax = (p.vx - p.pvx) / dt; p.pvx = p.vx;
    p.ax += (ax - p.ax) * 0.25;
    const hg = props.current.hang;
    // lift: up while held; on release it overshoots below flat (the pin push), then settles
    const lk = p.held ? 220 : 320, lc = p.held ? 26 : 19;
    p.liftV += (lk * ((p.held ? 1 : 0) - p.lift) - lc * p.liftV) * dt;
    p.lift = Math.max(-0.18, Math.min(1.25, p.lift + p.liftV * dt));
    // lean into the motion
    const tx = p.held ? Math.max(-24, Math.min(24, -p.vy * 0.016)) : 0;
    const ty = p.held ? Math.max(-24, Math.min(24, p.vx * 0.016)) : 0;
    p.rxV += (170 * (tx - p.rx) - 17 * p.rxV) * dt; p.rx += p.rxV * dt;
    p.ryV += (170 * (ty - p.ry) - 17 * p.ryV) * dt; p.ry += p.ryV * dt;
    // swing on the pin: a damped pendulum driven by the hand's acceleration (bottom lags behind)
    const k = hg ? 26 : 70, c = hg ? 1.5 : 10, drive = p.held ? (hg ? 0.0016 : 0.00035) : 0, lim = hg ? 42 : 14;
    p.thV += (-k * p.th - c * p.thV + p.ax * drive * k) * dt; // rotate(+) is clockwise: the bottom trails the hand
    p.th = Math.max(-lim, Math.min(lim, p.th + p.thV * dt));
    paint();
    const still = !p.held && Math.abs(p.lift) < 0.003 && Math.abs(p.liftV) < 0.02 && Math.abs(p.th) < 0.03 && Math.abs(p.thV) < 0.08 &&
      Math.abs(p.rx) < 0.03 && Math.abs(p.ry) < 0.03 && Math.abs(p.rxV) + Math.abs(p.ryV) < 0.1;
    if (still && !p.pending) { p.th = 0; rest(); return; }
    p.raf = requestAnimationFrame(step);
  };

  const wake = () => {
    const p = P.current, e = el.current;
    if (p.active || !e) return;
    p.active = true;
    p.bw = e.offsetWidth; p.bh = e.offsetHeight;
    if (!p.held) { p.gx = props.current.pivot[0] * p.bw; p.gy = props.current.pivot[1] * p.bh; }
    p.last = 0;
    p.raf = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(P.current.raf), []);

  // after a drop the stored spot changes: take the hand offset and the kept swing back out in the same frame
  useLayoutEffect(() => {
    const p = P.current;
    if (!p.pending) return;
    p.pending = false;
    p.dx = 0; p.dy = 0; p.pdx = 0; p.pdy = 0; p.cx = 0; p.cy = 0;
    p.th -= rot - p.rot0;
    if (el.current) el.current.style.zIndex = String(z);
    paint();
  }, [x, y, rot, z, s]);

  // change size around the grab point, so the spot under your hand stays put
  const resizeTo = (want: number) => {
    const p = P.current, e = el.current;
    if (!e) return;
    const ns = clamp(want, MIN_SIZE, MAX_SIZE);
    if (Math.abs(ns - p.sc) < 0.002) return;
    const k = ns / p.sc;
    const pv = props.current.pivot, a = ((props.current.rot + p.th) * Math.PI) / 180;
    const PX = pv[0] * p.bw, PY = pv[1] * p.bh;
    const gx = PX + Math.cos(a) * (p.gx - PX) - Math.sin(a) * (p.gy - PY); // grab point inside the turned box
    const gy = PY + Math.sin(a) * (p.gx - PX) + Math.cos(a) * (p.gy - PY);
    p.cx -= (k - 1) * gx; p.cy -= (k - 1) * gy;
    p.gx *= k; p.gy *= k; p.sc = ns;
    e.style.width = `${props.current.w * ns}%`;
    p.bw = e.offsetWidth; p.bh = e.offsetHeight;
    paint();
  };
  const pinch = () => { const p = P.current; resizeTo((p.ps0 * Math.hypot(p.qx - p.lx, p.qy - p.ly)) / p.pd0); };

  // while held: the wheel resizes; a second finger anywhere pinches (and can't start a page zoom or another drag)
  const arm = () => {
    const p = P.current;
    p.sc = props.current.s;
    if (!props.current.resizable || p.off) return;
    const wheel = (ev: WheelEvent) => { ev.preventDefault(); resizeTo(P.current.sc * Math.exp(-ev.deltaY * 0.0015)); };
    const pd = (ev: PointerEvent) => {
      if (ev.pointerType !== "touch" || ev.pointerId === p.pid) return;
      ev.stopPropagation(); ev.preventDefault();
      if (p.pid2 !== -1) return;
      p.pid2 = ev.pointerId; p.qx = ev.clientX; p.qy = ev.clientY;
      p.pd0 = Math.hypot(p.qx - p.lx, p.qy - p.ly) || 1; p.ps0 = p.sc;
    };
    const pm = (ev: PointerEvent) => { if (ev.pointerId === p.pid2) { ev.stopPropagation(); p.qx = ev.clientX; p.qy = ev.clientY; pinch(); } };
    const pu = (ev: PointerEvent) => { if (ev.pointerId === p.pid2) { ev.stopPropagation(); p.pid2 = -1; } };
    const tm = (ev: TouchEvent) => { if (ev.touches.length > 1) ev.preventDefault(); };
    const html = document.documentElement, ta = html.style.touchAction;
    html.style.touchAction = "none";
    window.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("pointerdown", pd, true);
    window.addEventListener("pointermove", pm, true);
    window.addEventListener("pointerup", pu, true);
    window.addEventListener("pointercancel", pu, true);
    window.addEventListener("touchmove", tm, { passive: false });
    p.off = () => {
      window.removeEventListener("wheel", wheel);
      window.removeEventListener("pointerdown", pd, true);
      window.removeEventListener("pointermove", pm, true);
      window.removeEventListener("pointerup", pu, true);
      window.removeEventListener("pointercancel", pu, true);
      window.removeEventListener("touchmove", tm);
      html.style.touchAction = ta;
      p.pid2 = -1; p.off = null;
    };
  };
  useEffect(() => () => P.current.off?.(), []);

  const down = (e: RPointerEvent<HTMLDivElement>) => {
    onHover?.(null);
    if (e.button !== 0 || (e.target as Element).closest(NODRAG)) return;
    const p = P.current;
    if (p.held) return; // a second finger: the pinch handler has it
    p.sx = e.clientX; p.sy = e.clientY; p.moved = false;
    p.lx = e.clientX; p.ly = e.clientY; p.pid = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    const p = P.current, box = el.current;
    if (!box) return;
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
      // brushing past a hanging thing sets it swaying
      if (props.current.hang && !p.held && Math.abs(e.movementX) > 1) {
        p.thV = Math.max(-160, Math.min(160, p.thV - e.movementX * 1.4));
        wake();
      }
      return;
    }
    if (e.pointerId !== p.pid) return;
    p.lx = e.clientX; p.ly = e.clientY;
    const [dx, dy] = toLocal(e.clientX - p.sx, e.clientY - p.sy, layer.current);
    if (!p.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      p.moved = true; p.held = true; p.rot0 = props.current.rot;
      const r = box.getBoundingClientRect();
      p.bw = box.offsetWidth; p.bh = box.offsetHeight;
      if (stageTurned() || Math.abs(r.width - box.offsetWidth) > 40) { p.gx = p.bw / 2; p.gy = p.bh * 0.35; } // scaled or turned stage
      else { p.gx = Math.max(0, Math.min(p.bw, p.sx - r.left)); p.gy = Math.max(0, Math.min(p.bh, p.sy - r.top)); }
      box.classList.add("held");
      box.style.zIndex = "9999";
      p.active = false; // restart the loop with the grab point
      cancelAnimationFrame(p.raf);
      wake();
      arm();
    }
    p.dx = dx; p.dy = dy;
    if (p.pid2 !== -1) pinch();
    paint(); // follow the finger now, not only on the next animation frame (iPhone can hold those back)
    const L = layer.current;
    if (L) streamDrag(id, x + ((dx + p.cx) / L.offsetWidth) * 100, y + ((dy + p.cy) / L.offsetHeight) * 100, props.current.rot + p.th, props.current.resizable ? p.sc : undefined);
  };
  // Let go: pin it where it is. Also used when the phone cancels the touch or takes the grab away mid-drag,
  // so this screen and the others always agree on where it ended up.
  const drop = () => {
    const p = P.current;
    if (!p.held) return;
    p.off?.();
    p.held = false; p.moved = false; p.pid = -1;
    el.current?.classList.remove("held");
    el.current?.classList.add("pinning");
    setTimeout(() => el.current?.classList.remove("pinning"), 360);
    const L = layer.current;
    endDrag(id);
    if (!L) return;
    const nx = clamp(x + ((p.dx + p.cx) / L.offsetWidth) * 100, -4, 97);
    const ny = clamp(y + ((p.dy + p.cy) / L.offsetHeight) * 100, -2, 96);
    // re-pinning keeps a little of the swing as the new tilt (hanging things always settle straight down)
    const nr = props.current.hang ? rot : Math.round(clamp(rot + p.th * 0.35, -14, 14) * 10) / 10;
    p.pending = true;
    moveObj(id, Math.round(nx * 100) / 100, Math.round(ny * 100) / 100, nr, props.current.resizable ? Math.round(p.sc * 1000) / 1000 : undefined);
  };
  const up = (e: RPointerEvent<HTMLDivElement>) => {
    const p = P.current;
    if (e.pointerId !== p.pid) return;
    if (p.held) { drop(); return; } // drop first: letting go of the grab below would otherwise report a lost grab
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    p.off?.(); p.pid = -1;
    if (onTap) onTap();
    else if (props.current.hang) { p.thV += (Math.random() < 0.5 ? -1 : 1) * 130; wake(); }
  };
  const lost = (e: RPointerEvent<HTMLDivElement>) => {
    const p = P.current;
    if (e.pointerId !== p.pid) return;
    if (p.held) drop(); else { p.off?.(); p.pid = -1; }
  };

  const style: CSSProperties = {
    left: `${ghost ? ghost.x : x}%`, top: `${ghost ? ghost.y : y}%`, width: `${w * (ghost?.s ?? s)}%`, height: h ? `${h}%` : undefined,
    zIndex: ghost ? 9998 : z, transform: baseTransform(pivot, ghost?.r ?? rot),
  };
  return (
    <div
      ref={el}
      className={`cork-item ${className} ${ghost ? "remote-held" : ""}`}
      style={style}
      onPointerDown={down}
      onPointerEnter={onHover ? (e) => { if (e.pointerType === "mouse" && !e.buttons && !P.current.held) onHover(el.current); } : undefined}
      onPointerLeave={onHover ? () => onHover(null) : undefined}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={lost}
      onLostPointerCapture={lost}
      // the header strip is a window-drag region elsewhere; on the cork it moves the strip instead
      onMouseDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

function widgetBody(id: WidgetObj["id"]): ReactNode {
  switch (id) {
    case "header": return <Header />;
    case "stats": return <Footer />;
    case "ticker": return <Ticker />;
    case "school": return <TaskPanel list="school" code="01" />;
    case "work": return <TaskPanel list="work" code="02" />;
    case "batch": return <BatchPanel />;
    case "focus": return <FocusPanel />;
    case "schedule": return <SchedulePanel />;
    case "notes": return <NotesPanel />;
    case "snippets": return <SnippetsPanel />;
    case "launcher": return <LauncherPanel />;
  }
}

/** Widgets that need the PC itself (its sensors, its programs): left off the web app. */
const PC_ONLY = new Set<WidgetObj["id"]>(["stats", "launcher"]);

const MODULE_OF: Partial<Record<WidgetObj["id"], keyof ReturnType<typeof useApp.getState>["settings"]["modules"]>> = {
  stats: "telemetry", ticker: "ticker", school: "school", work: "work", batch: "batch", focus: "focus",
  schedule: "schedule", notes: "notes", snippets: "snippets", launcher: "launcher",
};

const Note = memo(function Note({ n, fresh }: { n: BoardNote; fresh: boolean }) {
  const update = useApp((s) => s.updateNote);
  const removeNote = useApp((s) => s.removeNote);
  return (
    <>
      <div className="paper note user-note" style={{ background: n.color }}>
        <div className="note-grip" title="Drag to move" />
        <textarea
          className="note-text"
          value={n.text}
          autoFocus={fresh}
          placeholder="Write something…"
          onChange={(e) => update(n.id, { text: e.target.value })}
          spellCheck={false}
        />
        <div className="obj-tools nodrag">
          <button title="Change colour" onClick={() => update(n.id, { color: NOTE_COLORS[(NOTE_COLORS.indexOf(n.color) + 1) % NOTE_COLORS.length] })}>
            <i style={{ background: NOTE_COLORS[(NOTE_COLORS.indexOf(n.color) + 1) % NOTE_COLORS.length] }} />
          </button>
          <button title="Remove note" onClick={() => removeNote(n.id)}><X size={13} /></button>
        </div>
        <i className="paper-shade" />
      </div>
      <Pins pins={[PIN_ORDER[n.id.charCodeAt(0) % PIN_ORDER.length]]} />
    </>
  );
});

function useAddedPhoto(id: string): string | undefined {
  const src = useAssets((s) => s.added[id]);
  useEffect(() => { if (!src) void readAdded(id); }, [id, src]);
  return src;
}

const AddedPhoto = memo(function AddedPhoto({ p }: { p: BoardPhoto }) {
  const src = useAddedPhoto(p.id);
  const removePhoto = useApp((s) => s.removePhoto);
  const drop = () => {
    removePhoto(p.id);
    void dropAdded(p.id);
  };
  return (
    <>
      <div className="paper print-photo">
        {src ? <img src={src} alt="" draggable={false} /> : <div className="blank" style={{ aspectRatio: "3 / 4" }} />}
        <i className="paper-shade" />
        <div className="obj-tools nodrag">
          <button title="Take this photo off the board" onClick={drop}><X size={13} /></button>
        </div>
      </div>
      <Pins pins={[p.pin as PinColor]} />
    </>
  );
});

interface View { src: string; back?: string; turn?: number; cut?: boolean; label?: string }

/** Enlarged view: the item held up in front of you. It tilts toward the pointer with a moving glare;
 *  a tag with two printed sides turns over on click (a back printed sideways turns too). */
function Lightbox({ view, onClose }: { view: View; onClose: () => void }) {
  const [flip, setFlip] = useState(false);
  const [t, setT] = useState({ x: 0, y: 0 });
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const turn = flip && view.turn ? view.turn : 0;
  const glare: CSSProperties = { backgroundPosition: `${50 - t.x * 70}% ${50 - t.y * 70}%` };
  if (view.cut) Object.assign(glare, { WebkitMaskImage: `url(${view.src})`, maskImage: `url(${view.src})` });
  return (
    <div className="lightbox" onClick={onClose} onPointerMove={(e) => setT({ x: e.clientX / window.innerWidth - 0.5, y: e.clientY / window.innerHeight - 0.5 })}>
      <div
        className={`lb-card ${view.cut ? "cut" : ""}`}
        onClick={(e) => { e.stopPropagation(); if (view.back) setFlip((f) => !f); else onClose(); }}
        style={{ transform: `rotateX(${-t.y * 16}deg) rotateY(${t.x * 22}deg) rotateZ(${-turn}deg) rotateY(${flip ? 180 : 0}deg)` }}
      >
        <img className="lb-face" src={view.src} alt={view.label ?? ""} draggable={false}
          onLoad={(e) => setBox({ w: e.currentTarget.offsetWidth, h: e.currentTarget.offsetHeight })} />
        <i className="lb-glare" style={glare} />
        {view.back && box && (
          <img className="lb-face lb-back" src={view.back} alt="" draggable={false}
            style={view.turn
              ? { width: box.h, height: box.w, left: (box.w - box.h) / 2, top: (box.h - box.w) / 2, transform: `rotateY(180deg) rotate(${view.turn}deg)` }
              : { width: box.w, height: box.h, left: 0, top: 0, transform: "rotateY(180deg)" }} />
        )}
      </div>
      <div className="lb-hint">{view.back ? "Click the card to turn it over · click outside to close" : "Click to close"}</div>
    </div>
  );
}

/** Downscale a picked image so the board file stays small; returns a JPEG data URL. */
async function shrink(file: Blob, max = 1400): Promise<string> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.86);
}

interface PeekView { src: string; cut: boolean; left: number; top: number; w: number; h: number }

/** Hover peek: resting the mouse on a photo or tag lifts a bigger copy of it toward you, over the spot it sits. */
function Peek({ v }: { v: PeekView }) {
  return createPortal(
    <div className={`peek ${v.cut ? "cut" : ""}`} style={{ left: v.left, top: v.top, width: v.w, height: v.h }}>
      <img src={v.src} alt="" draggable={false} />
    </div>,
    document.body,
  );
}

const peekBox = (el: HTMLElement, src: string, cut: boolean): PeekView => {
  const r = el.getBoundingClientRect();
  const W = window.innerWidth, H = window.innerHeight;
  let k = Math.min(H * 0.62, Math.max(r.height * 2.4, 260)) / r.height;
  if (r.width * k > W * 0.42) k = (W * 0.42) / r.width;
  const w = r.width * k, h = r.height * k;
  return { src, cut, w, h, left: clamp(r.left + r.width / 2 - w / 2, 12, W - w - 12), top: clamp(r.top + r.height / 2 - h / 2, 12, H - h - 12) };
};

/** Drop folder (TopBoard only): any picture saved into it is pinned to the board within a few seconds.
 *  Files stay where they are; each one is pinned once (it is remembered by name and save time). */
function useDropFolder(place: (data: string) => Promise<void>) {
  const on = useApp((s) => s.settings.board.dropFolder);
  const dirSet = useApp((s) => s.settings.board.dropDir);
  useEffect(() => {
    if (!isTauri || !on) return;
    let dead = false, busy = false;
    const seen = new Set<string>(JSON.parse(localStorage.getItem("tb:dropSeen") || "[]") as string[]);
    const tries: Record<string, number> = {};
    const remember = (k: string) => { seen.add(k); localStorage.setItem("tb:dropSeen", JSON.stringify([...seen].slice(-800))); };
    const tick = async () => {
      if (busy || dead) return;
      busy = true;
      try {
        const dir = dirSet || (await inv<string>("drop_default")) || "";
        if (!dir) return;
        const files = (await inv<{ path: string; key: string }[]>("drop_scan", { dir })) ?? [];
        for (const f of files) {
          if (dead || seen.has(f.key)) continue;
          if (Date.now() - Number(f.key.split("|").pop()) < 1500) continue; // still being saved: next round
          try {
            const buf = await inv<ArrayBuffer>("drop_read", { path: f.path });
            if (!buf) continue;
            const data = await shrink(new Blob([buf]));
            remember(f.key);
            await place(data);
          } catch (e) {
            if ((tries[f.key] = (tries[f.key] ?? 0) + 1) >= 3) remember(f.key); // not a readable picture: stop trying
            console.warn("drop folder:", f.path, e);
          }
        }
      } catch (e) {
        console.warn("drop folder:", e);
      } finally {
        busy = false;
      }
    };
    void tick();
    const iv = window.setInterval(() => void tick(), 4000);
    return () => { dead = true; window.clearInterval(iv); };
  }, [on, dirSet, place]);
}

/** The cork look: no panels, every widget and every real item is a paper object on the board. */
export function PaperBoard() {
  const layer = useRef<HTMLDivElement>(null);
  const board = useApp((s) => s.board);
  const modules = useApp((s) => s.settings.modules);
  const drags = useSync((s) => s.drags);
  useAssets((s) => s.v); // re-render when board pictures arrive from the database
  const items = boardItems();
  const lastTap = useRef({ t: 0, x: 0, y: 0 });
  const addNote = useApp((s) => s.addNote);
  const addPhoto = useApp((s) => s.addPhoto);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [big, setBig] = useState<View | null>(null);
  const [fresh, setFresh] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const [peek, setPeek] = useState<PeekView | null>(null);
  const peekTimer = useRef<number | undefined>(undefined);
  const canHover = useMemo(() => window.matchMedia("(hover: hover) and (pointer: fine)").matches, []);
  const undo = useTidy((s) => s.undo);
  const tidyAt = useTidy((s) => s.at);
  const [tidying, setTidying] = useState(false);
  const dropped = useRef(0);

  // glide everything when Tidy (or its Undo) moves the board
  useEffect(() => {
    if (!tidyAt) return;
    setTidying(true);
    const t = window.setTimeout(() => setTidying(false), 900);
    return () => window.clearTimeout(t);
  }, [tidyAt]);

  const hoverFor = useCallback((src: string | undefined, cut: boolean) => {
    if (!canHover || !src) return undefined;
    return (el: HTMLElement | null) => {
      window.clearTimeout(peekTimer.current);
      if (!el) { setPeek(null); return; }
      peekTimer.current = window.setTimeout(() => setPeek(peekBox(el, src, cut)), 550);
    };
  }, [canHover]);

  const placeDropped = useCallback(async (data: string) => {
    const id = uid();
    await storeAdded(id, data);
    const k = dropped.current++ % 6;
    const b = useApp.getState().board;
    useApp.getState().addPhoto({ id, x: 44 + k * 2.2, y: 30 + k * 2.2, rot: tilt(), w: 10, pin: PIN_ORDER[b.photos.length % PIN_ORDER.length] });
  }, []);
  useDropFolder(placeDropped);

  useEffect(() => {
    if (!big && !menu) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { setBig(null); setMenu(null); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [big, menu]);

  // offsetX/Y are in the cork's own pixels, so this also works on a scaled or turned phone screen
  const openMenuAt = useCallback((el: HTMLDivElement, ox: number, oy: number) => {
    setMenu({ x: (ox / el.offsetWidth) * 100, y: (oy / el.offsetHeight) * 100 });
  }, []);
  const onDouble = useCallback((e: RMouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return; // only bare cork
    openMenuAt(e.currentTarget, e.nativeEvent.offsetX, e.nativeEvent.offsetY);
  }, [openMenuAt]);
  // phones: a double tap on bare cork (Safari does not always send dblclick)
  const onTapUp = useCallback((e: RPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch" || e.target !== e.currentTarget) return;
    const t = performance.now(), L = lastTap.current;
    if (t - L.t < 350 && Math.hypot(e.clientX - L.x, e.clientY - L.y) < 30) {
      openMenuAt(e.currentTarget, e.nativeEvent.offsetX, e.nativeEvent.offsetY);
      lastTap.current = { t: 0, x: 0, y: 0 };
    } else lastTap.current = { t, x: e.clientX, y: e.clientY };
  }, [openMenuAt]);

  const newNote = () => {
    if (!menu) return;
    const id = addNote({ x: clamp(menu.x - 4, 0, 92), y: clamp(menu.y - 3, 0, 88), rot: tilt(), color: NOTE_COLORS[board.notes.length % NOTE_COLORS.length], text: "" });
    setFresh(id);
    setMenu(null);
  };

  const pickPhoto = async (f: File | undefined) => {
    const at = menu;
    setMenu(null);
    if (!f || !at) return;
    const data = await shrink(f);
    const id = uid();
    await storeAdded(id, data);
    addPhoto({ id, x: clamp(at.x - 5, 0, 90), y: clamp(at.y - 4, 0, 85), rot: tilt(), w: 10, pin: PIN_ORDER[board.photos.length % PIN_ORDER.length] });
  };

  const pos = (id: string, d: { x: number; y: number }, z: number): BoardPos => board.pos[id] ?? { x: d.x, y: d.y, z };

  return (
    <div className={`paperui ${tidying ? "tidying" : ""}`} style={{ position: "absolute", inset: 0 }}>
      <BoardSurface layerRef={layer} onLayerDoubleClick={onDouble} onLayerPointerUp={onTapUp}>
        {items.map((it, i) => {
          const p = pos(it.id, it, 10 + i);
          const src = photo(it.file);
          const swingy = it.kind === "card" || it.kind === "hang";
          return (
            <Obj key={it.id} id={it.id} x={p.x} y={p.y} z={p.z} rot={p.r ?? it.rot} w={it.cm * CM} s={p.s ?? 1} resizable layer={layer}
              pivot={it.pin ?? [0.5, 0]} swing={swingy ? "hang" : "paper"} ghost={drags[it.id]}
              className={swingy ? `cutout-item ${it.kind}` : `sheet ${it.kind === "note" ? "is-note" : ""}`}
              onHover={hoverFor(src, swingy)}
              onTap={src && it.kind !== "hang" ? () => setBig({ src, back: it.back ? photo(it.back) : undefined, turn: it.backTurn, cut: it.kind === "card", label: it.label }) : undefined}>
              <ItemFace it={it} />
            </Obj>
          );
        })}

        {WIDGETS.map((w, i) => {
          const mod = MODULE_OF[w.id];
          if (mod && !modules[mod]) return null;
          if (WEB && PC_ONLY.has(w.id)) return null;
          const p = pos(w.id, w, 100 + i);
          const receipt = w.skin === "receipt";
          return (
            <Obj key={w.id} id={w.id} x={p.x} y={p.y} z={p.z} rot={w.rot} w={w.w} h={receipt ? undefined : w.h} layer={layer}
              pivot={receipt ? [0.5, 0.5] : [0.5, 0]} className={receipt ? "strip" : "sheet widget"} ghost={drags[w.id]}>
              <div className={`pobj skin-${w.skin}`}>{widgetBody(w.id)}<i className="paper-shade" /></div>
              {w.pins === "tape" ? (<><i className="tape tape-l" /><i className="tape tape-r" /></>) : <Pins pins={w.pins} />}
            </Obj>
          );
        })}

        {board.photos.map((p) => (
          <Obj key={p.id} id={`u:${p.id}`} x={p.x} y={p.y} z={p.z} rot={p.rot} w={p.w} s={p.s ?? 1} resizable layer={layer} className="sheet"
            ghost={drags[`u:${p.id}`]} onTap={() => { const s = useAssets.getState().added[p.id]; if (s) setBig({ src: s }); }}
            onHover={hoverFor(useAssets.getState().added[p.id], false)}>
            <AddedPhoto p={p} />
          </Obj>
        ))}

        {board.notes.map((n) => (
          <Obj key={n.id} id={`n:${n.id}`} x={n.x} y={n.y} z={n.z} rot={n.rot} w={9} s={n.s ?? 1} resizable layer={layer} className="sheet is-note" ghost={drags[`n:${n.id}`]}>
            <Note n={n} fresh={fresh === n.id} />
          </Obj>
        ))}

        {menu && (
          <div className="add-menu nodrag" style={{ left: `${menu.x}%`, top: `${menu.y}%` }} onDoubleClick={(e) => e.stopPropagation()}>
            <button onClick={newNote}>Sticky note</button>
            <button onClick={() => file.current?.click()}>Photo…</button>
            <button className="faint" onClick={() => setMenu(null)}>Cancel</button>
          </div>
        )}
      </BoardSurface>

      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = ""; }} />

      {big && <Lightbox view={big} onClose={() => setBig(null)} />}
      {peek && !big && !menu && <Peek v={peek} />}
      {undo && (
        <div className="tidy-toast nodrag">
          Board tidied
          <button onClick={undoTidy}>Undo</button>
        </div>
      )}
    </div>
  );
}

