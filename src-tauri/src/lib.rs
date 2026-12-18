// A release exe built without Tauri's `custom-protocol` feature (plain `cargo build --release`)
// embeds no UI and loads the Vite dev server instead, so it opens a blank "can't find page" window.
#[cfg(all(dev, not(debug_assertions)))]
compile_error!(
    "TopBoard: build the release exe with `npm run tauri build -- --no-bundle`, not `cargo build --release` (that exe has no UI and shows a blank page)."
);

mod ai;
mod media;
mod sysx;
mod telemetry;

use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::{AtomicBool, AtomicU8, Ordering},
    Arc, Mutex,
};
use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl,
    WebviewWindowBuilder, WindowEvent,
};

/// Runtime switches shared with the background threads.
/// mode: 0 = normal, 1 = dim (slow polling), 2 = paused (hidden / minimized)
pub struct Runtime {
    pub mode: AtomicU8,
    pub lhm: Mutex<String>,
    pub fs_watch: AtomicBool,
    pub clip_watch: AtomicBool,
}

#[derive(Serialize, Clone)]
struct MonitorInfo {
    name: String,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    wx: i32,
    wy: i32,
    ww: u32,
    wh: u32,
    scale: f64,
    primary: bool,
}

fn describe(m: &tauri::Monitor, primary: bool) -> MonitorInfo {
    let wa = m.work_area();
    MonitorInfo {
        name: m.name().cloned().unwrap_or_default(),
        x: m.position().x,
        y: m.position().y,
        w: m.size().width,
        h: m.size().height,
        wx: wa.position.x,
        wy: wa.position.y,
        ww: wa.size.width,
        wh: wa.size.height,
        scale: m.scale_factor(),
        primary,
    }
}

fn collect_monitors(app: &AppHandle) -> Result<Vec<MonitorInfo>, String> {
    let list = app.available_monitors().map_err(|e| e.to_string())?;
    let prim = app.primary_monitor().ok().flatten();
    Ok(list
        .iter()
        .map(|m| {
            let is_primary = prim
                .as_ref()
                .map(|p| p.position() == m.position() && p.size() == m.size())
                .unwrap_or(false);
            describe(m, is_primary)
        })
        .collect())
}

#[tauri::command]
fn list_monitors(app: AppHandle) -> Result<Vec<MonitorInfo>, String> {
    collect_monitors(&app)
}

/// Snap the main window to the work area of the named monitor.
/// With no name: prefer the non-primary monitor that sits highest (the "top" screen).
#[tauri::command]
fn snap_to_monitor(app: AppHandle, name: Option<String>) -> Result<MonitorInfo, String> {
    let win = app.get_webview_window("main").ok_or("main window missing")?;
    let list = collect_monitors(&app)?;
    if list.is_empty() {
        return Err("no monitors".into());
    }
    let wanted = name.filter(|n| !n.is_empty());
    let pick = wanted
        .and_then(|n| list.iter().find(|m| m.name == n).cloned())
        .or_else(|| {
            list.iter()
                .filter(|m| !m.primary)
                .min_by_key(|m| m.y)
                .cloned()
        })
        .unwrap_or_else(|| list[0].clone());

    let _ = win.set_decorations(false);
    let _ = win.unmaximize();
    let _ = win.set_position(PhysicalPosition::new(pick.wx, pick.wy));
    let _ = win.set_size(PhysicalSize::new(pick.ww, pick.wh));
    // second pass: moving between monitors with different DPI can skew the first size
    let _ = win.set_position(PhysicalPosition::new(pick.wx, pick.wy));
    let _ = win.set_size(PhysicalSize::new(pick.ww, pick.wh));
    Ok(pick)
}

#[tauri::command]
async fn http_get(url: String) -> Result<String, String> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("only http(s) urls are allowed".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(15)))
            .build()
            .into();
        let mut resp = agent
            .get(&url)
            .header("User-Agent", "TopBoard/0.1")
            .call()
            .map_err(|e| e.to_string())?;
        resp.body_mut()
            .with_config()
            .limit(8 * 1024 * 1024)
            .read_to_string()
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Real OS backdrop behind the transparent window: "acrylic" (blurs wallpaper AND windows behind),
/// "blur" (legacy blur-behind), "mica" (wallpaper tint, Windows 11) or "none" (opaque fallback in CSS).
/// `tint` is 0..1 and sets how dark the OS layer is.
#[tauri::command]
fn set_backdrop(app: AppHandle, kind: String, tint: f64) -> Result<(), String> {
    use tauri::window::{Color, Effect, EffectsBuilder};
    let win = app.get_webview_window("main").ok_or("main window missing")?;
    let kind = std::env::var("TOPBOARD_BACKDROP").unwrap_or(kind);
    let a = (20.0 + tint.clamp(0.0, 1.0) * 200.0) as u8;
    let eff = match kind.as_str() {
        "acrylic" => Some(EffectsBuilder::new().effect(Effect::Acrylic).color(Color(8, 10, 14, a)).build()),
        "blur" => Some(EffectsBuilder::new().effect(Effect::Blur).color(Color(8, 10, 14, a)).build()),
        "mica" => Some(EffectsBuilder::new().effect(Effect::MicaDark).build()),
        _ => None,
    };
    let _ = win.set_effects(None);
    if let Some(e) = eff {
        win.set_effects(e).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn open_target(app: AppHandle, target: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let t = target.trim().trim_matches('"').to_string();
    if t.is_empty() {
        return Err("empty target".into());
    }
    let lower = t.to_lowercase();
    let r = if lower.starts_with("http://") || lower.starts_with("https://") || lower.starts_with("mailto:") {
        app.opener().open_url(t, None::<&str>)
    } else {
        app.opener().open_path(t, None::<&str>)
    };
    r.map_err(|e| e.to_string())
}

#[tauri::command]
fn data_dir(app: AppHandle) -> Result<String, String> {
    app.path()
        .app_data_dir()
        .map(|p| p.to_string_lossy().to_string())
        .map_err(|e| e.to_string())
}

// ───────── drop folder: images saved here get pinned to the board ─────────
const DROP_EXT: [&str; 6] = ["jpg", "jpeg", "png", "webp", "gif", "bmp"];

fn is_image(p: &std::path::Path) -> bool {
    p.extension()
        .and_then(|e| e.to_str())
        .map(|e| DROP_EXT.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// The default drop folder: Pictures\TopBoard drop.
#[tauri::command]
fn drop_default(app: AppHandle) -> Result<String, String> {
    let pics = app.path().picture_dir().map_err(|e| e.to_string())?;
    Ok(pics.join("TopBoard drop").to_string_lossy().into_owned())
}

#[derive(Serialize)]
struct DropFile {
    path: String,
    key: String, // name + modified time: a file saved again under the same name counts as new
}

/// Images in the drop folder (created on first use). Cheap: one directory listing.
#[tauri::command]
fn drop_scan(dir: String) -> Result<Vec<DropFile>, String> {
    let d = std::path::PathBuf::from(&dir);
    if !d.is_dir() {
        std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    }
    let mut out = Vec::new();
    for e in std::fs::read_dir(&d).map_err(|e| e.to_string())?.flatten() {
        let p = e.path();
        if !p.is_file() || !is_image(&p) {
            continue;
        }
        let Ok(meta) = e.metadata() else { continue };
        let ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let name = e.file_name().to_string_lossy().into_owned();
        out.push(DropFile { key: format!("{name}|{ms}"), path: p.to_string_lossy().into_owned() });
    }
    Ok(out)
}

/// Raw bytes of one image from the drop folder (images only).
#[tauri::command]
fn drop_read(path: String) -> Result<tauri::ipc::Response, String> {
    let p = std::path::PathBuf::from(&path);
    if !is_image(&p) {
        return Err("not an image".into());
    }
    std::fs::read(&p).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}

#[derive(Deserialize)]
struct RuntimeCfg {
    mode: String,
    lhm: String,
    fullscreen_watch: bool,
    clipboard_watch: bool,
}

#[tauri::command]
fn set_runtime(cfg: RuntimeCfg, rt: State<'_, Arc<Runtime>>) {
    let m = match cfg.mode.as_str() {
        "dim" => 1,
        "paused" => 2,
        _ => 0,
    };
    rt.mode.store(m, Ordering::Relaxed);
    *rt.lhm.lock().unwrap() = cfg.lhm;
    rt.fs_watch.store(cfg.fullscreen_watch, Ordering::Relaxed);
    rt.clip_watch.store(cfg.clipboard_watch, Ordering::Relaxed);
}

#[tauri::command]
async fn media_cmd(action: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || media::control(&action))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn ai_status() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(ai::status).await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn ai_memory_dirs() -> Vec<String> {
    ai::memory_dirs()
}

#[tauri::command]
async fn ai_scan(app: AppHandle, prompt: String, dirs: Vec<String>) -> Result<String, String> {
    let work = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("ai-work")
        .to_string_lossy()
        .to_string();
    tauri::async_runtime::spawn_blocking(move || ai::scan(prompt, dirs, work, 600))
        .await
        .map_err(|e| e.to_string())?
}

fn place_capture(app: &AppHandle, w: &tauri::WebviewWindow) {
    let (cx, cy) = app
        .cursor_position()
        .map(|p| (p.x, p.y))
        .unwrap_or((960.0, 540.0));
    if let Ok(Some(m)) = app.monitor_from_point(cx, cy) {
        let sz = w.outer_size().unwrap_or(PhysicalSize::new(680, 76));
        let x = m.position().x + (m.size().width as i32 - sz.width as i32) / 2;
        let y = m.position().y + (m.size().height as f64 * 0.28) as i32;
        let _ = w.set_position(PhysicalPosition::new(x, y));
    }
}

#[tauri::command]
fn open_capture(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("capture") {
        place_capture(&app, &w);
        let _ = w.show();
        let _ = w.set_focus();
        let _ = w.emit("capture-reset", ());
        return Ok(());
    }
    let w = WebviewWindowBuilder::new(&app, "capture", WebviewUrl::App("index.html?w=capture".into()))
        .title("Quick capture")
        .inner_size(700.0, 112.0)
        .decorations(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .shadow(true)
        .visible(false)
        .focused(true)
        .build()
        .map_err(|e| e.to_string())?;
    place_capture(&app, &w);
    let _ = w.show();
    let _ = w.set_focus();
    Ok(())
}

/// Windows downgrades acrylic/mica to a flat fill whenever a window is inactive, which is
/// permanently the case for an always-on display. Telling DWM the window is always active keeps
/// the real backdrop alive.
#[cfg(windows)]
fn keep_active(win: &tauri::WebviewWindow) {
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::WM_NCACTIVATE;

    unsafe extern "system" fn proc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM, _id: usize, _data: usize) -> LRESULT {
        if msg == WM_NCACTIVATE {
            return DefSubclassProc(hwnd, msg, WPARAM(1), LPARAM(-1));
        }
        DefSubclassProc(hwnd, msg, wp, lp)
    }
    if let Ok(h) = win.hwnd() {
        unsafe {
            let _ = SetWindowSubclass(HWND(h.0 as _), Some(proc), 0x70B0, 0);
        }
    }
}

fn emit_visibility(app: &AppHandle, visible: bool) {
    let _ = app.emit_to("main", "main-visibility", visible);
}

fn toggle_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        if w.is_visible().unwrap_or(false) {
            let _ = w.hide();
            emit_visibility(app, false);
        } else {
            let _ = w.show();
            let _ = w.set_focus();
            emit_visibility(app, true);
        }
    }
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let toggle = MenuItem::with_id(app, "toggle", "Show / Hide", true, None::<&str>)?;
    let dim = MenuItem::with_id(app, "dim", "Toggle Cinema Mode", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&toggle, &dim, &settings, &sep, &quit])?;

    let mut b = TrayIconBuilder::with_id("tray")
        .tooltip("TopBoard")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "toggle" => toggle_main(app),
            "dim" => {
                let _ = app.emit_to("main", "toggle-dim", ());
            }
            "settings" => {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.show();
                    let _ = w.set_focus();
                }
                let _ = app.emit_to("main", "open-settings", ());
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        b = b.icon(icon.clone());
    }
    b.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    use tauri_plugin_window_state::StateFlags;

    let rt = Arc::new(Runtime {
        mode: AtomicU8::new(0),
        lhm: Mutex::new(String::new()),
        fs_watch: AtomicBool::new(true),
        clip_watch: AtomicBool::new(false),
    });

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.set_focus();
                emit_visibility(app, true);
            }
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .with_denylist(&["capture"])
                .build(),
        )
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(rt.clone())
        .invoke_handler(tauri::generate_handler![
            list_monitors,
            snap_to_monitor,
            set_backdrop,
            http_get,
            ai_status,
            ai_scan,
            ai_memory_dirs,
            open_target,
            data_dir,
            set_runtime,
            media_cmd,
            open_capture,
            drop_default,
            drop_scan,
            drop_read,
        ])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
                if window.label() == "main" {
                    emit_visibility(window.app_handle(), false);
                }
            }
        })
        .setup(move |app| {
            let h = app.handle().clone();
            build_tray(&h)?;
            #[cfg(windows)]
            if let Some(w) = h.get_webview_window("main") {
                keep_active(&w);
            }
            telemetry::spawn(h.clone(), rt.clone());
            media::spawn(h.clone(), rt.clone());
            sysx::spawn(h.clone(), rt.clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running TopBoard");
}
