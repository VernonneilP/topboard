import "@fontsource-variable/geist";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
import "./styles.css";
import { createRoot } from "react-dom/client";
import App from "./App";
import { Capture } from "./components/Capture";
import { isTauri } from "./lib/tauri";
import { useLive } from "./state/live";
import { DEMO, WEB } from "./lib/env";

// the sample runs in a sandboxed frame where storage can be missing: fall back to memory
if (DEMO) {
  try { localStorage.setItem("tb:probe", "1"); localStorage.removeItem("tb:probe"); } catch {
    const m = new Map<string, string>();
    const mem = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } };
    try { Object.defineProperty(window, "localStorage", { value: mem, configurable: true }); } catch { /* keep going */ }
  }
}

const which = new URLSearchParams(location.search).get("w");

// Browser-only preview feed so the design can be reviewed without the native shell.
if (!isTauri && import.meta.env.DEV && which !== "capture") {
  const L = useLive.getState;
  const tick = () => {
    const r = (a: number, b: number) => a + Math.random() * (b - a);
    L().setTelemetry({
      cpu: r(8, 38), cpu_name: "AMD Ryzen 7 7700 8-Core Processor",
      ram_used: r(19, 22) * 2 ** 30, ram_total: 32 * 2 ** 30,
      gpu: { name: "NVIDIA GeForce RTX 5070", util: r(4, 30), temp: Math.round(r(41, 55)), mem_used: r(2.2, 3.1) * 2 ** 30, mem_total: 12 * 2 ** 30, power_w: r(30, 60) },
      cpu_temp: null, net_down: r(1e5, 2.4e6), net_up: r(1e4, 2e5), ping: Math.round(r(12, 24)),
      disks: [{ mount: "C:\\", total: 953e9, free: 412e9 }],
    });
  };
  tick();
  setInterval(tick, 2000);
  L().setMedia({ has: true, key: "k", app: "Spotify.exe", title: "Windowlicker", artist: "Aphex Twin", album: "", status: "playing", pos: 74, dur: 366, ts: Date.now(), thumb: null });
}

if (WEB && !DEMO && import.meta.env.PROD && "serviceWorker" in navigator) void navigator.serviceWorker.register("sw.js");
// landscape only, everywhere (sign-in included): an upright phone gets the page turned a quarter
if (WEB) {
  const turn = () => document.documentElement.classList.toggle("turned", window.innerHeight > window.innerWidth);
  turn();
  window.addEventListener("resize", turn);
}

createRoot(document.getElementById("root")!).render(which === "capture" ? <Capture /> : <App />);
