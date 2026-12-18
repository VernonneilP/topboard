# TopBoard

Always-on top-monitor command board. Tauri 2 + React + TypeScript + Vite + Tailwind 4.

## Run

```powershell
npm install
npm run tauri dev                      # development
npm run tauri build -- --no-bundle     # optimized exe: src-tauri/target/release/topboard.exe
npm run tauri build                    # NSIS installer (needs to download NSIS the first time)
```

## Defaults

| | |
|---|---|
| Cinema mode hotkey | `Ctrl+Alt+D` |
| Quick capture hotkey | `Ctrl+Alt+Space` (Tab switches School / Work / Note) |
| Data | `%APPDATA%\app.topboard.desktop\` (`topboard.json`, `notes\*.md`, `backups\`) |

Everything visual, every module, hotkeys, monitor, data sources and automation live in **Settings** (header, sliders icon).

## Quick-add grammar

`Write report !1 @fri @5pm` — `!1/!2/!3` priority; `@today @tmr @mon..@sun @+3d @+2w @12/25 @2026-12-25` date; `@17:00 @5pm @+3h` time.

## Layout

- `src/` React UI: `components/` panels, `state/` zustand stores, `lib/` parsers and services, `hooks/Runtime.tsx` side effects.
- `src-tauri/src/` Rust: `lib.rs` window, monitor, tray, commands; `telemetry.rs` CPU/RAM/GPU(NVML)/net/disk; `media.rs` Windows media session; `sysx.rs` fullscreen and clipboard watchers.
- Capabilities: `src-tauri/capabilities/default.json`.

## Notes

- GPU data comes from NVML (NVIDIA driver). CPU temperature needs LibreHardwareMonitor's web server (Settings → Data sources).
- Weather and calendar requests run in Rust (no CORS).
- In a plain browser (`npm run dev`) the UI runs with mock telemetry for design work.
