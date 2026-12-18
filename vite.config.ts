import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// `vite build` makes the TopBoard desktop UI. `vite build --mode web` makes the GitHub Pages web app:
// relative paths (works under /<repo>/), no private board photos (bundled.ts → bundled.web.ts),
// home-screen app tags for iPhone and Android, and an offline service worker.
const webShell = (): Plugin => ({
  name: "topboard-web-shell",
  transformIndexHtml(html) {
    return html
      .replace(
        '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
        `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="robots" content="noindex, nofollow" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="TopBoard" />
    <meta name="theme-color" content="#b88a5a" />
    <link rel="manifest" href="manifest.webmanifest" />
    <link rel="apple-touch-icon" href="icons/apple-touch-icon.png" />
    <link rel="icon" href="icons/icon-192.png" />`,
      )
      .replace("html,body{background:transparent;margin:0}", "html,body{background:#efe3d3;margin:0;height:100%;overscroll-behavior:none}");
  },
});

// `vite build --mode demo` makes the phone sample (a Claude artifact): web app without sync or sign-in,
// with drawn stand-ins from demo-photos/ instead of your photos.
const demoShell = (): Plugin => ({
  name: "topboard-demo-shell",
  transformIndexHtml(html) {
    return html
      .replace("<title>TopBoard</title>", `<title>TopBoard sample</title>
    <meta name="claude:search" content="A cork board dashboard you hold sideways: pinned photo prints, booth strips, tags and paper task cards on cork. Drag anything with a finger and it lifts, tilts and swings on its pin; tap to look closer, double-tap bare cork to add a note. Sample content, saved on this device only." />`)
      .replace("html,body{background:transparent;margin:0}", "html,body{background:#efe3d3;margin:0;height:100%;overscroll-behavior:none}");
  },
});

const swap = (file: string) => [{ find: /^\.\/bundled$/, replacement: fileURLToPath(new URL(`./src/lib/${file}`, import.meta.url)) }];

export default defineConfig(({ mode }) => {
  const demo = mode === "demo";
  const web = mode === "web" || demo;
  return {
    base: web ? "./" : "/",
    plugins: [react(), tailwindcss(), mode === "web" && webShell(), demo && demoShell()],
    publicDir: demo ? false : web ? "web-public" : "public",
    resolve: {
      alias: demo ? swap("bundled.demo.ts") : web ? swap("bundled.web.ts") : [],
    },
    clearScreen: false,
    server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
    build: web
      ? { outDir: demo ? "dist-demo" : "dist-web", assetsInlineLimit: 0, target: ["safari15", "chrome110"], sourcemap: false, chunkSizeWarningLimit: 1600 }
      : { target: "chrome120", sourcemap: false, chunkSizeWarningLimit: 1200 },
  };
});
