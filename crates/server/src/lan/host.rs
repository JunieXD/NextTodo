//! The switch that lets other devices connect, and its port (docs/local/lan.md), kept in the data directory; and codes to pair with, as
//! a QR code too. Which networks this device is on, and telling them of it, are its system's, and the app's own.

use std::net::Ipv4Addr;
use std::path::PathBuf;

use nexttodo_core::tr;
use qrcode::{Color, QrCode};
use serde::{Deserialize, Serialize};

use super::{Lan, WebFiles, overlay, reachable};
use crate::error::for_user;
use crate::kept;
use crate::local::Local;

const SETTINGS: &str = "lan.json";
/// How many ports after the one set are tried, it taken as the switch is turned on.
const TRIED: u16 = 20;
/// At most so many addresses go in the QR code, which stays easy to scan.
const IN_QR: usize = 4;

#[derive(Clone, Copy, Serialize, Deserialize)]
struct Settings {
    on: bool,
    port: u16,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { on: false, port: 7878 }
    }
}

/// The port open; or why not, when it should be.
pub struct Host {
    dir: PathBuf,
    lan: Option<Lan>,
    problem: Option<String>,
}

/// As the settings page has it.
#[derive(Serialize)]
pub struct HostState {
    on: bool,
    port: u16,
    /// Where it is open; none while it isn't.
    addresses: Vec<String>,
    problem: Option<String>,
}

/// An address of this device's, as its system has it.
#[derive(Deserialize)]
pub struct Address {
    pub ip: Ipv4Addr,
    /// On a network with other devices, one with a router say; not a tunnel, nor a network of virtual machines.
    pub shared: bool,
    /// On the network the system goes out by.
    pub default: bool,
}

/// Where other devices reach this one through `port`, of all addresses `found`: on the networks they share with it, the one the system
/// goes out by first, then on overlay networks.
pub fn addresses(mut found: Vec<Address>, port: u16) -> Vec<String> {
    found.retain(|a| reachable(a.ip) && (a.shared || overlay(a.ip)));
    found.sort_by_key(|a| (!a.default, !a.shared, a.ip));
    found.iter().map(|a| format!("http://{}:{port}", a.ip)).collect()
}

/// A code to pair a device with, until when it lasts, and the link to it with this device's
/// addresses as a QR code: rows of its modules, `1` dark; and those addresses, to type in.
#[derive(Serialize)]
pub struct Pairing {
    code: String,
    until: i64,
    qr: Vec<String>,
    addresses: Vec<String>,
}

impl Host {
    /// Closed yet, whatever the settings in the data directory `dir` say.
    pub fn new(dir: PathBuf) -> Host {
        Host { dir, lan: None, problem: None }
    }

    /// The port open, if it is.
    pub fn lan(&self) -> Option<&Lan> {
        self.lan.as_ref()
    }

    fn settings(&self) -> Result<Settings, String> {
        let kept = kept::json(&self.dir.join(SETTINGS)).map_err(|e| for_user(&tr!("读取连接的设置"), &e))?;
        Ok(kept.unwrap_or_default())
    }

    fn save(&self, settings: Settings) -> Result<(), String> {
        kept::put_json(&self.dir.join(SETTINGS), &settings).map_err(|e| for_user(&tr!("保存连接的设置"), &e))
    }

    /// Opens the port to `local`'s data, browsers getting the web app's `files`, or closes it, as the settings say; whether another
    /// program has the port.
    pub async fn apply(&mut self, local: &Local, files: &WebFiles) -> bool {
        // First let go of the port, which may be the same one.
        self.close().await;
        self.problem = None;
        let port = match self.settings() {
            Ok(Settings { on: true, port }) => port,
            Ok(_) => return false,
            Err(e) => {
                self.problem = Some(e);
                return false;
            }
        };
        match local.open_lan(port, files.clone()).await {
            Ok(lan) => self.lan = Some(lan),
            Err(e) if e.kind() == std::io::ErrorKind::AddrInUse => {
                self.problem = Some(tr!("端口 {{port}} 已被占用，请更换", port = port));
                return true;
            }
            Err(e) => self.problem = Some(for_user(&tr!("打开端口"), &e)),
        }
        false
    }

    pub async fn close(&mut self) {
        if let Some(lan) = self.lan.take() {
            lan.close().await;
        }
    }

    /// Turns it on or off at the port set: the page's may be older, from before the port was moved.
    pub async fn switch(&mut self, on: bool, local: &Local, files: &WebFiles) -> Result<(), String> {
        let Settings { on: was, port } = self.settings()?;
        if on == was {
            return Ok(());
        }
        // Turned on, the port another program's: the next free one, kept, which the page tells. Not as
        // the app starts, which would leave behind the devices paired at it, nor for one typed in.
        let last = if on { port.saturating_add(TRIED) } else { port };
        for port in port..=last {
            self.save(Settings { on, port })?;
            if !self.apply(local, files).await {
                break;
            }
        }
        Ok(())
    }

    pub async fn set_port(&mut self, port: u16, local: &Local, files: &WebFiles) -> Result<(), String> {
        if port == 0 {
            return Err(tr!("端口须在 1–65535 之间"));
        }
        let on = self.settings()?.on;
        self.save(Settings { on, port })?;
        self.apply(local, files).await;
        Ok(())
    }

    /// How it is, `addresses` being this device's at the port open; `problem`, one of the app's own, where it has none.
    pub fn state(&self, addresses: Vec<String>, problem: Option<String>) -> Result<HostState, String> {
        let Settings { on, port } = self.settings()?;
        Ok(HostState { on, port, addresses, problem: self.problem.clone().or(problem) })
    }

    /// A code to pair a device with, at `addresses`, this device's.
    pub fn pairing(&self, local: &Local, addresses: Vec<String>) -> Result<Pairing, String> {
        if self.lan.is_none() {
            return Err(tr!("请先打开“让其他设备连接”"));
        }
        if addresses.is_empty() {
            return Err(tr!("生成配对码失败：未连接网络"));
        }
        let (code, until) = local.pairing_code();
        let servers: String = addresses.iter().take(IN_QR).map(|a| format!("&server={a}")).collect();
        let qr = QrCode::new(format!("nexttodo://connect?code={code}{servers}")).expect("a short link fits a QR code");
        let modules = qr.to_colors();
        let qr = modules.chunks(qr.width()).map(|row| row.iter().map(|c| if *c == Color::Dark { '1' } else { '0' }).collect()).collect();
        Ok(Pairing { code, until, qr, addresses })
    }
}
