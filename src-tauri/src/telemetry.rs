//! Low-overhead hardware telemetry. One thread, 2 s cadence (8 s in dim mode, 0 when paused).
//! GPU through NVML (loaded dynamically from the NVIDIA driver), CPU temperature optionally
//! through a local LibreHardwareMonitor web server (no kernel driver is loaded by this app).

use crate::Runtime;
use serde::Serialize;
use serde_json::Value;
use std::net::{SocketAddr, TcpStream};
use std::sync::{atomic::Ordering, Arc};
use std::thread;
use std::time::{Duration, Instant};
use sysinfo::{Disks, Networks, System};
use tauri::{AppHandle, Emitter};

#[derive(Serialize, Clone)]
struct Gpu {
    name: String,
    util: u32,
    temp: u32,
    mem_used: u64,
    mem_total: u64,
    power_w: Option<f32>,
}

#[derive(Serialize, Clone)]
struct DiskInfo {
    mount: String,
    total: u64,
    free: u64,
}

#[derive(Serialize, Clone)]
struct Payload {
    cpu: f32,
    cpu_name: String,
    ram_used: u64,
    ram_total: u64,
    gpu: Option<Gpu>,
    cpu_temp: Option<f32>,
    net_down: f64,
    net_up: f64,
    ping: Option<u32>,
    disks: Vec<DiskInfo>,
}

fn priority(text: &str) -> Option<u8> {
    match text {
        "Core (Tctl/Tdie)" | "CPU Package" | "Package" => Some(0),
        "Core Max" | "CPU Core" | "Tdie" | "Tctl" | "CPU (Tctl/Tdie)" => Some(1),
        _ => None,
    }
}

fn walk(v: &Value, best: &mut Option<(u8, f32)>) {
    let text = v.get("Text").and_then(|t| t.as_str()).unwrap_or("");
    let val = v.get("Value").and_then(|t| t.as_str()).unwrap_or("");
    if let Some(p) = priority(text) {
        if val.ends_with('C') {
            let num = val
                .trim_end_matches(|c: char| c == 'C' || c == '°' || c == ' ')
                .replace(',', ".");
            if let Ok(t) = num.trim().parse::<f32>() {
                if best.map(|(bp, _)| p < bp).unwrap_or(true) {
                    *best = Some((p, t));
                }
            }
        }
    }
    if let Some(ch) = v.get("Children").and_then(|c| c.as_array()) {
        for c in ch {
            walk(c, best);
        }
    }
}

fn lhm_temp(url: &str) -> Option<f32> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_millis(1500)))
        .build()
        .into();
    let body = agent.get(url).call().ok()?.body_mut().read_to_string().ok()?;
    let v: Value = serde_json::from_str(&body).ok()?;
    let mut best = None;
    walk(&v, &mut best);
    best.map(|(_, t)| t)
}

fn ping_ms() -> Option<u32> {
    let addr: SocketAddr = "1.1.1.1:443".parse().ok()?;
    let t = Instant::now();
    TcpStream::connect_timeout(&addr, Duration::from_millis(2500)).ok()?;
    Some(t.elapsed().as_millis() as u32)
}

pub fn spawn(app: AppHandle, rt: Arc<Runtime>) {
    thread::Builder::new()
        .name("telemetry".into())
        .spawn(move || {
            let mut sys = System::new();
            sys.refresh_cpu_usage();
            sys.refresh_memory();
            let cpu_name = {
                sys.refresh_cpu_specifics(sysinfo::CpuRefreshKind::everything());
                sys.cpus().first().map(|c| c.brand().trim().to_string()).unwrap_or_default()
            };
            let mut nets = Networks::new_with_refreshed_list();
            let mut disks = Disks::new_with_refreshed_list();
            let nvml = nvml_wrapper::Nvml::init().ok();

            let mut last = Instant::now() - Duration::from_secs(60);
            let mut last_disks = Instant::now() - Duration::from_secs(600);
            let mut last_ping = Instant::now() - Duration::from_secs(600);
            let mut ping: Option<u32> = None;
            let mut ping_fails: u8 = 0;
            let mut cpu_temp: Option<f32>;
            let mut disk_cache: Vec<DiskInfo> = Vec::new();

            loop {
                let mode = rt.mode.load(Ordering::Relaxed);
                if mode == 2 {
                    thread::sleep(Duration::from_millis(1000));
                    continue;
                }
                let interval = if mode == 1 { Duration::from_secs(8) } else { Duration::from_secs(2) };
                let since = last.elapsed();
                if since < interval {
                    thread::sleep(Duration::from_millis(250));
                    continue;
                }
                let secs = since.as_secs_f64().min(60.0).max(0.2);
                last = Instant::now();

                sys.refresh_cpu_usage();
                sys.refresh_memory();
                nets.refresh(true);
                let (mut rx, mut tx) = (0u64, 0u64);
                for (_, d) in nets.iter() {
                    rx += d.received();
                    tx += d.transmitted();
                }

                if last_disks.elapsed() > Duration::from_secs(45) {
                    disks.refresh(true);
                    disk_cache = disks
                        .list()
                        .iter()
                        .filter(|d| d.total_space() > 0 && !d.is_removable())
                        .map(|d| DiskInfo {
                            mount: d.mount_point().to_string_lossy().to_string(),
                            total: d.total_space(),
                            free: d.available_space(),
                        })
                        .collect();
                    last_disks = Instant::now();
                }

                if last_ping.elapsed() > Duration::from_secs(12) {
                    // one failed probe keeps the previous value; two in a row means offline
                    match ping_ms() {
                        Some(ms) => {
                            ping = Some(ms);
                            ping_fails = 0;
                        }
                        None => {
                            ping_fails = ping_fails.saturating_add(1);
                            if ping_fails >= 2 {
                                ping = None;
                            }
                        }
                    }
                    last_ping = Instant::now();
                }

                let lhm = rt.lhm.lock().unwrap().clone();
                if !lhm.is_empty() {
                    cpu_temp = lhm_temp(&lhm);
                } else {
                    cpu_temp = None;
                }

                let gpu = nvml.as_ref().and_then(|n| {
                    let d = n.device_by_index(0).ok()?;
                    let util = d.utilization_rates().ok()?;
                    let mem = d.memory_info().ok()?;
                    Some(Gpu {
                        name: d.name().unwrap_or_default(),
                        util: util.gpu,
                        temp: d
                            .temperature(nvml_wrapper::enum_wrappers::device::TemperatureSensor::Gpu)
                            .unwrap_or(0),
                        mem_used: mem.used,
                        mem_total: mem.total,
                        power_w: d.power_usage().ok().map(|mw| mw as f32 / 1000.0),
                    })
                });

                let payload = Payload {
                    cpu: sys.global_cpu_usage(),
                    cpu_name: cpu_name.clone(),
                    ram_used: sys.used_memory(),
                    ram_total: sys.total_memory(),
                    gpu,
                    cpu_temp,
                    net_down: rx as f64 / secs,
                    net_up: tx as f64 / secs,
                    ping,
                    disks: disk_cache.clone(),
                };
                let _ = app.emit_to("main", "telemetry", payload);
            }
        })
        .expect("telemetry thread");
}
