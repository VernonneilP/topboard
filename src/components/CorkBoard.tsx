import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode, type Ref, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { PIN_HEX, photo, type CorkItem, type PinColor } from "../lib/cork";
import { WEB } from "../lib/env";
import { idbGet, idbSet } from "../lib/idb";

const WALL = 30; // px of painted wall visible around the frame (part of it sits off-screen for pixel shift)
const FRAME = 36; // pine frame width

// ── baked textures (web app) ──
// The wall, cork and frame are drawn with SVG noise filters. A PC's graphics card draws those once, but iPhone
// Safari redraws them on the processor whenever anything on top of them changes (a dragged photo, a turn of
// the phone), which made the phone seconds slow. In the web app each texture is drawn once into a picture,
// kept in this browser's storage for next time, and shown as a plain image.
const BAKE_V = 1;
const baked = new Map<string, string>(); // this visit: key -> object URL
type Shadow = { blur: number; y: number; color: string };

async function bake(svg: SVGSVGElement, w: number, h: number, k: number, shadow?: Shadow): Promise<Blob | string> {
  const xml = new XMLSerializer().serializeToString(svg);
  const src = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.decoding = "sync";
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error("svg")); img.src = src; });
    const c = document.createElement("canvas");
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    const g = c.getContext("2d")!;
    if (shadow) { g.shadowBlur = shadow.blur * k; g.shadowOffsetY = shadow.y * k; g.shadowColor = shadow.color; }
    g.drawImage(img, 0, 0, c.width, c.height);
    const out = await new Promise<Blob | null>((res) => { try { c.toBlob(res, "image/png"); } catch { res(null); } });
    if (out) return out;
    return src; // the canvas refused: the SVG picture itself is still drawn only once
  } catch {
    return src;
  }
}

/** Shows `children` (one <svg>) as a picture drawn once, in the web app; as live SVG elsewhere. */
function Baked({ name, w, h, shadow, style, children }: { name: string; w: number; h: number; shadow?: Shadow; style?: CSSProperties; children: ReactElement }) {
  const holder = useRef<HTMLDivElement>(null);
  const key = `${name}:${w}x${h}:v${BAKE_V}`;
  const [url, setUrl] = useState<string | undefined>(() => baked.get(key));
  const [want, setWant] = useState(key); // settles 250 ms after the last size change

  useEffect(() => {
    if (!WEB) return;
    const t = window.setTimeout(() => setWant(key), url ? 250 : 0);
    return () => window.clearTimeout(t);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!WEB || want !== key) return;
    const hit = baked.get(key);
    if (hit) { setUrl(hit); return; }
    let live = true;
    const box = holder.current;
    if (!box) return;
    // the board is laid out large and scaled to fit the screen: draw only as many pixels as the screen shows
    const r = box.getBoundingClientRect();
    const shown = Math.max(r.width, r.height) / Math.max(w, h) || 1;
    const k = Math.round(Math.min(2, Math.max(0.5, (window.devicePixelRatio || 1) * shown)) * 10) / 10;
    const full = `${key}@${k}`;
    void (async () => {
      const stored = await idbGet<{ key: string; blob: Blob }>(`bake:${name}`);
      let made: string;
      if (stored?.key === full && stored.blob instanceof Blob) made = URL.createObjectURL(stored.blob);
      else {
        const svg = box.querySelector("svg");
        if (!svg) return;
        const out = await bake(svg, w, h, k, shadow);
        if (typeof out === "string") made = out;
        else { made = URL.createObjectURL(out); void idbSet(`bake:${name}`, { key: full, blob: out }); }
      }
      baked.set(key, made);
      if (live) setUrl(made);
    })();
    return () => { live = false; };
  }, [want]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!WEB) return children;
  const pic = url ? <img src={url} alt="" aria-hidden style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", ...style }} /> : null;
  // the live SVG is only kept (hidden, never painted) until its picture is ready
  return <>{pic}{(!url || baked.get(key) !== url) && <div ref={holder} style={{ visibility: "hidden", position: "absolute", inset: 0 }}>{children}</div>}</>;
}

// Pastel wall paint: a grid of squares, each split into two triangles. Colours are a guess until
// the board photo arrives; a wall.jpg in board-photos replaces this.
const WALL_PAINT = ["#f3d3d6", "#cfe6da", "#f5e6b6", "#cddff1", "#e0d5ee", "#f6ede2", "#f7dcc6"];

function rand(i: number) {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function Wall({ w, h }: { w: number; h: number }) {
  const c = 96;
  const tris: ReactElement[] = [];
  for (let r = 0; r * c < h; r++) {
    for (let k = 0; k * c < w; k++) {
      const x = k * c, y = r * c, i = r * 131 + k;
      const flip = rand(i + 7) > 0.5;
      const a = WALL_PAINT[Math.floor(rand(i) * WALL_PAINT.length)];
      const b = WALL_PAINT[Math.floor(rand(i + 3.3) * WALL_PAINT.length)];
      const p1 = flip ? `${x},${y} ${x + c},${y} ${x},${y + c}` : `${x},${y} ${x + c},${y} ${x + c},${y + c}`;
      const p2 = flip ? `${x + c},${y} ${x + c},${y + c} ${x},${y + c}` : `${x},${y} ${x + c},${y + c} ${x},${y + c}`;
      tris.push(<polygon key={`a${i}`} points={p1} fill={a} />, <polygon key={`b${i}`} points={p2} fill={b} />);
    }
  }
  return (
    <Baked name="wall" w={w} h={h}>
    <svg width={w} height={h} style={{ position: "absolute", inset: 0 }} aria-hidden>
      <defs>
        <filter id="wallpaint" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="4" />
          <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.09 0" />
        </filter>
      </defs>
      <g stroke="#ffffff55" strokeWidth="1">{tris}</g>
      <rect width={w} height={h} filter="url(#wallpaint)" />
    </svg>
    </Baked>
  );
}

/** Light pine: stretched noise for grain, mitred corners, light from the top-left. */
function Frame({ w, h }: { w: number; h: number }) {
  const o = WALL, f = FRAME;
  const L = o, T = o, R = w - o, B = h - o;
  const sides = [
    { id: "t", pts: `${L},${T} ${R},${T} ${R - f},${T + f} ${L + f},${T + f}`, grain: "h", light: 0.16 },
    { id: "b", pts: `${L + f},${B - f} ${R - f},${B - f} ${R},${B} ${L},${B}`, grain: "h", light: -0.14 },
    { id: "l", pts: `${L},${T} ${L + f},${T + f} ${L + f},${B - f} ${L},${B}`, grain: "v", light: 0.08 },
    { id: "r", pts: `${R},${T} ${R},${B} ${R - f},${B - f} ${R - f},${T + f}`, grain: "v", light: -0.08 },
  ];
  const pine = (
    <feComponentTransfer>
      <feFuncR type="table" tableValues="0.70 0.86 0.92 0.79 0.95" />
      <feFuncG type="table" tableValues="0.50 0.67 0.76 0.62 0.81" />
      <feFuncB type="table" tableValues="0.30 0.44 0.53 0.40 0.59" />
    </feComponentTransfer>
  );
  return (
    <Baked name="frame" w={w} h={h} shadow={{ blur: 10, y: 6, color: "rgba(0,0,0,0.28)" }}>
    <svg width={w} height={h} style={{ position: "absolute", inset: 0, pointerEvents: "none", filter: WEB ? undefined : "drop-shadow(0 6px 10px rgb(0 0 0 / 0.28))" }} aria-hidden>
      <defs>
        <filter id="grain-h" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.004 0.22" numOctaves="4" seed="11" />
          <feColorMatrix values="1 0 0 0 0  1 0 0 0 0  1 0 0 0 0  0 0 0 0 1" />
          {pine}
        </filter>
        <filter id="grain-v" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.22 0.004" numOctaves="4" seed="23" />
          <feColorMatrix values="1 0 0 0 0  1 0 0 0 0  1 0 0 0 0  0 0 0 0 1" />
          {pine}
        </filter>
        {sides.map((s) => (
          <clipPath key={s.id} id={`fr-${s.id}`}><polygon points={s.pts} /></clipPath>
        ))}
      </defs>
      {sides.map((s) => (
        <g key={s.id} clipPath={`url(#fr-${s.id})`}>
          <rect width={w} height={h} filter={`url(#grain-${s.grain})`} />
          <polygon points={s.pts} fill={s.light > 0 ? "#fff" : "#3a2410"} opacity={Math.abs(s.light)} />
          {/* rounded outer edge and the inner lip where the frame meets the cork */}
          <polygon points={s.pts} fill="none" stroke="#fff6e4" strokeOpacity="0.35" strokeWidth="2" />
        </g>
      ))}
      <rect x={L + f - 1} y={T + f - 1} width={R - L - 2 * f + 2} height={B - T - 2 * f + 2} fill="none" stroke="#5c3d1c" strokeOpacity="0.55" strokeWidth="2" />
    </svg>
    </Baked>
  );
}

/** Cork: granules from quantised noise, relief from a light pass, dark specks, broad mottling. */
function Cork({ w, h }: { w: number; h: number }) {
  return (
    <Baked name="cork" w={w} h={h} style={{ background: "#b88a5a" }}>
    <svg width={w} height={h} style={{ position: "absolute", inset: 0 }} aria-hidden>
      <defs>
        <filter id="cork" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.38" numOctaves="3" seed="7" result="n" />
          <feColorMatrix in="n" values="1 0 0 0 0  1 0 0 0 0  1 0 0 0 0  0 0 0 0 1" result="g" />
          <feComponentTransfer in="g" result="col">
            <feFuncR type="discrete" tableValues="0.58 0.69 0.77 0.83 0.88 0.74" />
            <feFuncG type="discrete" tableValues="0.40 0.50 0.58 0.64 0.69 0.55" />
            <feFuncB type="discrete" tableValues="0.25 0.32 0.38 0.43 0.48 0.36" />
          </feComponentTransfer>
          <feColorMatrix in="n" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 0 0 0 0" result="hmap" />
          <feDiffuseLighting in="hmap" surfaceScale="2.4" diffuseConstant="1.12" lightingColor="#fff" result="lit">
            <feDistantLight azimuth="225" elevation="52" />
          </feDiffuseLighting>
          <feBlend in="col" in2="lit" mode="multiply" result="relief" />
          <feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="1" seed="3" result="sp" />
          <feColorMatrix in="sp" values="0 0 0 0 0.16  0 0 0 0 0.09  0 0 0 0 0.04  -9 0 0 0 4.15" result="specks" />
          <feComposite in="specks" in2="relief" operator="over" result="sp2" />
          <feTurbulence type="fractalNoise" baseFrequency="0.005" numOctaves="2" seed="9" result="m" />
          <feColorMatrix in="m" values="0 0 0 0 0.2  0 0 0 0 0.12  0 0 0 0 0.05  0 0 0 0.5 -0.12" result="mottle" />
          <feComposite in="mottle" in2="sp2" operator="over" />
        </filter>
      </defs>
      <rect width={w} height={h} fill="#b88a5a" filter="url(#cork)" />
    </svg>
    </Baked>
  );
}

export function Pin({ color, style }: { color: PinColor; style: CSSProperties }) {
  const c = PIN_HEX[color];
  const id = `pin-${color}`;
  return (
    <svg className="corkpin" width="30" height="34" viewBox="0 0 30 34" style={style} aria-hidden>
      <defs>
        <radialGradient id={id} cx="0.36" cy="0.32" r="0.75">
          <stop offset="0" stopColor="#fff" stopOpacity="0.9" />
          <stop offset="0.22" stopColor={c} />
          <stop offset="0.85" stopColor={`color-mix(in oklab, ${c} 62%, black)`} />
          <stop offset="1" stopColor={`color-mix(in oklab, ${c} 45%, black)`} />
        </radialGradient>
      </defs>
      {/* cast shadow, light from the top-left */}
      <ellipse className="pin-shade" cx="18.5" cy="20.5" rx="9" ry="6.5" fill="#000" opacity="0.32" style={{ filter: "blur(2.2px)" }} />
      {/* grip body, seen from slightly above */}
      <rect x="10.5" y="12" width="9" height="7" rx="3" fill={`color-mix(in oklab, ${c} 70%, black)`} />
      <circle cx="15" cy="12.5" r="8.4" fill={`url(#${id})`} />
      <ellipse cx="12.2" cy="9.4" rx="2.6" ry="1.6" fill="#fff" opacity="0.75" transform="rotate(-30 12.2 9.4)" />
    </svg>
  );
}

/** The face of a real board item without its position: photo paper, a sticky note, or a cut-out (tag, keychain). */
export function ItemFace({ it }: { it: CorkItem }) {
  const src = photo(it.file);
  if (it.kind === "card" || it.kind === "hang") {
    const [px, py] = it.pin ?? [0.5, 0];
    return (
      <>
        {src ? (
          <div className="cutout" style={{ aspectRatio: `1 / ${it.aspect}` }}>
            <img src={src} alt={it.label} draggable={false} />
            {/* laminate glare, cut to the tag's own outline */}
            {it.kind === "card" && <i className="sheen" style={{ WebkitMaskImage: `url(${src})`, maskImage: `url(${src})` }} />}
          </div>
        ) : (
          <div className="paper blank" style={{ aspectRatio: `1 / ${it.aspect}`, borderRadius: 10 }}>
            <span>{it.label}<br /><b>{it.file}.webp</b></span>
          </div>
        )}
        <Pin color={it.pins[0]} style={{ left: `calc(${px * 100}% - 15px)`, top: `calc(${py * 100}% - 12.5px)` }} />
      </>
    );
  }
  return (
    <>
      <div className={`paper ${it.kind}`}>
        {src ? (
          <img src={src} alt={it.label} draggable={false} style={{ aspectRatio: `1 / ${it.aspect}` }} />
        ) : (
          <div className="blank" style={{ aspectRatio: `1 / ${it.aspect}` }}>
            <span>{it.label}<br /><b>{it.file}.webp</b></span>
          </div>
        )}
        {it.kind === "print" && <i className="sheen" />}
        <i className="paper-shade" />
      </div>
      <Pins pins={it.pins} />
    </>
  );
}

export function Pins({ pins }: { pins: PinColor[] }) {
  const at: CSSProperties[] = pins.length > 1 ? [{ left: "6%" }, { right: "6%" }] : [{ left: "50%", marginLeft: -15 }];
  return <>{pins.map((p, i) => <Pin key={i} color={p} style={{ ...at[i], top: -12 }} />)}</>;
}

/** Wall, pine frame and cork, sized to the container; children go on the cork. */
export const BoardSurface = memo(function BoardSurface({ children, layerRef, onLayerDoubleClick, onLayerPointerUp }: {
  children: ReactNode;
  layerRef: Ref<HTMLDivElement>;
  onLayerDoubleClick: (e: ReactMouseEvent<HTMLDivElement>) => void;
  onLayerPointerUp?: (e: ReactPointerEvent<HTMLDivElement>) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const wallPhoto = photo("wall");
  const corkPhoto = photo("cork");

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { w, h } = size;
  const inner = WALL + FRAME;
  return (
    <div ref={ref} className="corkboard">
      {w > 0 && (
        <>
          {wallPhoto ? <img src={wallPhoto} alt="" className="cover" /> : <Wall w={w} h={h} />}
          <div className="cork-area" style={{ left: inner, top: inner, right: inner, bottom: inner }}>
            {corkPhoto ? <img src={corkPhoto} alt="" className="cover" /> : <Cork w={w - 2 * inner} h={h - 2 * inner} />}
            <div className="cork-lip" />
            <div ref={layerRef} className="cork-items" onDoubleClick={onLayerDoubleClick} onPointerUp={onLayerPointerUp}>{children}</div>
          </div>
          <Frame w={w} h={h} />
        </>
      )}
    </div>
  );
});
