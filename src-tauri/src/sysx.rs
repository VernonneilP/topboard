//! Cheap Win32 watchers: fullscreen-foreground detection (drives auto Cinema Mode)
//! and a clipboard change watcher (opt-in; text only, never persisted by the backend).

use crate::Runtime;
use serde::Serialize;
use std::sync::{atomic::Ordering, Arc};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
use windows::Win32::UI::Shell::{
    SHQueryUserNotificationState, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetClassNameW, GetForegroundWindow, GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindowVisible, IsZoomed,
};

#[derive(Serialize, Clone)]
struct FsState {
    active: bool,
}

#[derive(Serialize, Clone)]
struct Clip {
    text: String,
}

fn class_of(h: HWND) -> String {
    let mut buf = [0u16; 128];
    let n = unsafe { GetClassNameW(h, &mut buf) };
    String::from_utf16_lossy(&buf[..n.max(0) as usize])
}

/// True when the foreground window of another process covers its whole monitor without being
/// merely maximized (games, fullscreen video) or Windows reports exclusive-fullscreen / presentation mode.
fn fullscreen_foreground(own_pid: u32) -> bool {
    unsafe {
        if let Ok(state) = SHQueryUserNotificationState() {
            if state == QUNS_RUNNING_D3D_FULL_SCREEN || state == QUNS_PRESENTATION_MODE {
                return true;
            }
        }
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() || !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
            return false;
        }
        // A maximized window is not fullscreen. With an auto-hidden taskbar it overhangs the monitor by
        // its invisible borders, so the size test below would wrongly count it. Browsers restore the
        // window before going fullscreen, and borderless games are never "maximized".
        if IsZoomed(hwnd).as_bool() {
            return false;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == own_pid {
            return false;
        }
        let class = class_of(hwnd);
        if matches!(
            class.as_str(),
            "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd" | "XamlExplorerHostIslandWindow"
        ) {
            return false;
        }
        let mut r = RECT::default();
        if GetWindowRect(hwnd, &mut r).is_err() {
            return false;
        }
        let mon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !GetMonitorInfoW(mon, &mut mi).as_bool() {
            return false;
        }
        let m = mi.rcMonitor;
        r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom
    }
}

pub fn spawn(app: AppHandle, rt: Arc<Runtime>) {
    // fullscreen watcher: 2.5 s cadence, 2 consecutive hits to enter, 1 miss to leave
    {
        let app = app.clone();
        let rt = rt.clone();
        thread::Builder::new()
            .name("fullscreen".into())
            .spawn(move || {
                let pid = std::process::id();
                let mut active = false;
                let mut hits = 0u8;
                loop {
                    thread::sleep(Duration::from_millis(2500));
                    if rt.mode.load(Ordering::Relaxed) == 2 && !active {
                        continue;
                    }
                    if !rt.fs_watch.load(Ordering::Relaxed) {
                        if active {
                            active = false;
                            hits = 0;
                            let _ = app.emit_to("main", "fullscreen", FsState { active });
                        }
                        continue;
                    }
                    let now = fullscreen_foreground(pid);
                    hits = if now { (hits + 1).min(2) } else { 0 };
                    let next = if active { now } else { hits >= 2 };
                    if next != active {
                        active = next;
                        let _ = app.emit_to("main", "fullscreen", FsState { active });
                    }
                }
            })
            .expect("fullscreen thread");
    }

    // clipboard watcher: a sequence-number poll costs microseconds; text is read only on change
    thread::Builder::new()
        .name("clipboard".into())
        .spawn(move || {
            let mut seq = unsafe { GetClipboardSequenceNumber() };
            let mut cb: Option<arboard::Clipboard> = None;
            loop {
                thread::sleep(Duration::from_millis(800));
                if !rt.clip_watch.load(Ordering::Relaxed) {
                    seq = unsafe { GetClipboardSequenceNumber() };
                    continue;
                }
                let now = unsafe { GetClipboardSequenceNumber() };
                if now == seq {
                    continue;
                }
                seq = now;
                if cb.is_none() {
                    cb = arboard::Clipboard::new().ok();
                }
                if let Some(c) = cb.as_mut() {
                    if let Ok(text) = c.get_text() {
                        if !text.trim().is_empty() && text.len() <= 4000 {
                            let _ = app.emit_to("main", "clipboard", Clip { text });
                        }
                    }
                }
            }
        })
        .expect("clipboard thread");
}
