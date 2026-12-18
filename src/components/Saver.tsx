import { useEffect, useState } from "react";
import { useApp } from "../state/app";
import { useTick } from "../state/live";

/** Minutes since the last mouse/key/touch input on the board window. Re-renders only on band changes. */
export function useIdleMin(): number {
  const [last, setLast] = useState(() => Date.now());
  const now = useTick(15000);
  useEffect(() => {
    let t = 0;
    const bump = () => {
      const n = Date.now();
      if (n - t > 1000) { t = n; setLast(n); }
    };
    const ev = ["pointerdown", "pointermove", "keydown", "wheel"] as const;
    ev.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    return () => ev.forEach((e) => window.removeEventListener(e, bump));
  }, []);
  return Math.max(0, (now - last) / 60e3);
}

/** 0..1 multiplier for static chrome (borders, labels); drifts slowly so no line is held at full strength. */
export function useChromeFade(on: boolean): number {
  const now = useTick(300e3);
  if (!on) return 1;
  const phase = (now / 60e3 / 120) * Math.PI * 2; // 2 h cycle
  return 0.78 + 0.22 * Math.cos(phase);
}

/** Full-screen blank-out. A dim, slowly wandering clock (or nothing) so no pixel is held. */
export function Saver() {
  const mode = useApp((s) => s.settings.burnin.saver);
  const h24 = useApp((s) => s.settings.data.clock24);
  const now = useTick(30000);
  const slot = Math.floor(now / 60e3); // new position each minute
  const x = 8 + ((slot * 37) % 62);
  const y = 10 + ((slot * 23) % 70);
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 100, background: "#000", cursor: "none" }}>
      {mode === "clock" && (
        <div
          className="mono"
          style={{ position: "absolute", left: `${x}%`, top: `${y}%`, fontSize: "3.2rem", fontWeight: 300, color: "#5b6573", transition: "left 4s, top 4s" }}
        >
          {new Date(now).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: !h24 })}
        </div>
      )}
    </div>
  );
}
