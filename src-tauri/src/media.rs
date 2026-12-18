//! Windows Global System Media Transport Controls (the same source as the volume flyout).
//! Event-driven: WinRT change events wake the worker, which diffs and emits only on change.
//! A slow heartbeat catches seeks and timeline drift.

use crate::Runtime;
use base64::Engine;
use serde::Serialize;
use std::sync::{atomic::Ordering, mpsc, Arc};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use windows::core::RuntimeType;
use windows::Foundation::TypedEventHandler;
use windows::Media::Control::{
    CurrentSessionChangedEventArgs, GlobalSystemMediaTransportControlsSession as Session,
    GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as PlayStatus,
    MediaPropertiesChangedEventArgs, PlaybackInfoChangedEventArgs, SessionsChangedEventArgs,
};
use windows::Storage::Streams::{DataReader, IRandomAccessStreamReference};
use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};

#[derive(Serialize, Clone, PartialEq)]
struct Media {
    has: bool,
    key: String,
    app: String,
    title: String,
    artist: String,
    album: String,
    status: String,
    pos: f64,
    dur: f64,
    ts: u64,
    thumb: Option<String>,
}

impl Media {
    fn none() -> Self {
        Media {
            has: false,
            key: String::new(),
            app: String::new(),
            title: String::new(),
            artist: String::new(),
            album: String::new(),
            status: "stopped".into(),
            pos: 0.0,
            dur: 0.0,
            ts: now_ms(),
            thumb: None,
        }
    }
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn ensure_ro() {
    unsafe {
        let _ = RoInitialize(RO_INIT_MULTITHREADED);
    }
}

fn read_thumb(r: &IRandomAccessStreamReference) -> Option<String> {
    let stream = r.OpenReadAsync().ok()?.join().ok()?;
    let size = stream.Size().ok()? as u32;
    if size == 0 || size > 2_000_000 {
        return None;
    }
    let mime = stream.ContentType().ok()?.to_string();
    let reader = DataReader::CreateDataReader(&stream).ok()?;
    reader.LoadAsync(size).ok()?.join().ok()?;
    let mut buf = vec![0u8; size as usize];
    reader.ReadBytes(&mut buf).ok()?;
    let mime = if mime.is_empty() { "image/jpeg".to_string() } else { mime };
    Some(format!(
        "data:{};base64,{}",
        mime,
        base64::engine::general_purpose::STANDARD.encode(buf)
    ))
}

fn status_str(s: PlayStatus) -> &'static str {
    if s == PlayStatus::Playing {
        "playing"
    } else if s == PlayStatus::Paused {
        "paused"
    } else if s == PlayStatus::Stopped {
        "stopped"
    } else if s == PlayStatus::Changing {
        "changing"
    } else {
        "closed"
    }
}

fn snapshot(sess: &Session, with_thumb: bool) -> Option<Media> {
    let props = sess.TryGetMediaPropertiesAsync().ok()?.join().ok()?;
    let title = props.Title().ok()?.to_string();
    let artist = props.Artist().map(|s| s.to_string()).unwrap_or_default();
    let album = props.AlbumTitle().map(|s| s.to_string()).unwrap_or_default();
    let app = sess.SourceAppUserModelId().map(|s| s.to_string()).unwrap_or_default();
    let status = sess
        .GetPlaybackInfo()
        .and_then(|p| p.PlaybackStatus())
        .map(status_str)
        .unwrap_or("closed")
        .to_string();

    let (mut pos, mut dur) = (0.0f64, 0.0f64);
    if let Ok(t) = sess.GetTimelineProperties() {
        let start = t.StartTime().map(|d| d.Duration).unwrap_or(0);
        let end = t.EndTime().map(|d| d.Duration).unwrap_or(0);
        let p = t.Position().map(|d| d.Duration).unwrap_or(0);
        dur = ((end - start).max(0)) as f64 / 1e7;
        pos = ((p - start).max(0)) as f64 / 1e7;
        if status == "playing" {
            if let Ok(lu) = t.LastUpdatedTime() {
                // DateTime is 100ns ticks since 1601-01-01
                let now_ticks = (SystemTime::now().duration_since(UNIX_EPOCH).ok()?.as_nanos() / 100) as i64
                    + 116_444_736_000_000_000;
                let delta = ((now_ticks - lu.UniversalTime) as f64 / 1e7).clamp(0.0, 3600.0);
                pos += delta;
            }
        }
        if dur > 0.0 && pos > dur {
            pos = dur;
        }
    }
    let thumb = if with_thumb {
        props.Thumbnail().ok().and_then(|r| read_thumb(&r))
    } else {
        None
    };
    Some(Media {
        has: true,
        key: format!("{}|{}|{}|{}", app, title, artist, album),
        app,
        title,
        artist,
        album,
        status,
        pos,
        dur,
        ts: now_ms(),
        thumb,
    })
}

struct Subscribed {
    sess: Session,
    t_props: i64,
    t_play: i64,
}

fn unsubscribe(s: Subscribed) {
    let _ = s.sess.RemoveMediaPropertiesChanged(s.t_props);
    let _ = s.sess.RemovePlaybackInfoChanged(s.t_play);
}

fn handler<T: RuntimeType + 'static, A: RuntimeType + 'static>(
    tx: mpsc::Sender<()>,
) -> TypedEventHandler<T, A> {
    let tx = std::sync::Mutex::new(tx);
    TypedEventHandler::new(move |_, _| {
        if let Ok(g) = tx.lock() {
            let _ = g.send(());
        }
        Ok(())
    })
}

pub fn spawn(app: AppHandle, rt: Arc<Runtime>) {
    std::thread::Builder::new()
        .name("media".into())
        .spawn(move || {
            ensure_ro();
            let (tx, rx) = mpsc::channel::<()>();
            let mgr = loop {
                match Manager::RequestAsync().and_then(|op| op.join()) {
                    Ok(m) => break m,
                    Err(_) => std::thread::sleep(Duration::from_secs(10)),
                }
            };
            let _ = mgr.CurrentSessionChanged(&handler::<Manager, CurrentSessionChangedEventArgs>(tx.clone()));
            let _ = mgr.SessionsChanged(&handler::<Manager, SessionsChangedEventArgs>(tx.clone()));

            let mut sub: Option<Subscribed> = None;
            let mut last: Option<Media> = None;
            let mut thumb_tries = 0u8;
            let mut sess_key = String::new();

            loop {
                // (re)subscribe when the active session changed
                let cur = mgr.GetCurrentSession().ok();
                let cur_key = cur
                    .as_ref()
                    .and_then(|s| s.SourceAppUserModelId().ok())
                    .map(|s| s.to_string())
                    .unwrap_or_default();
                if cur_key != sess_key {
                    if let Some(old) = sub.take() {
                        unsubscribe(old);
                    }
                    sess_key = cur_key;
                    if let Some(s) = cur.clone() {
                        let t1 = s
                            .MediaPropertiesChanged(&handler::<Session, MediaPropertiesChangedEventArgs>(tx.clone()))
                            .unwrap_or(0);
                        let t2 = s
                            .PlaybackInfoChanged(&handler::<Session, PlaybackInfoChangedEventArgs>(tx.clone()))
                            .unwrap_or(0);
                        sub = Some(Subscribed { sess: s, t_props: t1, t_play: t2 });
                    }
                }

                let next = match cur.as_ref() {
                    None => Media::none(),
                    Some(s) => {
                        let probe = snapshot(s, false);
                        match probe {
                            None => Media::none(),
                            Some(mut m) => {
                                let key_changed = last.as_ref().map(|l| l.key != m.key).unwrap_or(true);
                                if key_changed {
                                    thumb_tries = 0;
                                }
                                let have_thumb = !key_changed && last.as_ref().and_then(|l| l.thumb.as_ref()).is_some();
                                if (key_changed || !have_thumb) && thumb_tries < 3 {
                                    thumb_tries += 1;
                                    m.thumb = snapshot(s, true).and_then(|x| x.thumb);
                                }
                                if m.thumb.is_none() && !key_changed {
                                    m.thumb = last.as_ref().and_then(|l| l.thumb.clone());
                                }
                                m
                            }
                        }
                    }
                };

                let emit = match &last {
                    None => true,
                    Some(l) => {
                        let drift = if l.status == "playing" {
                            let expect = l.pos + (next.ts.saturating_sub(l.ts)) as f64 / 1000.0;
                            (next.pos - expect).abs() > 3.0
                        } else {
                            (next.pos - l.pos).abs() > 1.5
                        };
                        l.has != next.has
                            || l.key != next.key
                            || l.status != next.status
                            || l.dur != next.dur
                            || l.thumb.is_some() != next.thumb.is_some()
                            || drift
                    }
                };
                if emit {
                    let _ = app.emit_to("main", "media", next.clone());
                    last = Some(next);
                }

                let beat = if rt.mode.load(Ordering::Relaxed) == 0 { 6 } else { 20 };
                if rx.recv_timeout(Duration::from_secs(beat)).is_ok() {
                    std::thread::sleep(Duration::from_millis(180));
                    while rx.try_recv().is_ok() {}
                }
            }
        })
        .expect("media thread");
}

pub fn control(action: &str) -> Result<(), String> {
    ensure_ro();
    let mgr = Manager::RequestAsync()
        .and_then(|op| op.join())
        .map_err(|e| e.to_string())?;
    let s = mgr.GetCurrentSession().map_err(|_| "no active media session".to_string())?;
    let r = match action {
        "toggle" => s.TryTogglePlayPauseAsync().and_then(|o| o.join()),
        "next" => s.TrySkipNextAsync().and_then(|o| o.join()),
        "prev" => s.TrySkipPreviousAsync().and_then(|o| o.join()),
        _ => return Err("unknown action".into()),
    };
    r.map(|_| ()).map_err(|e| e.to_string())
}
