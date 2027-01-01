//! Letting other devices connect to local mode's server (docs/local/lan.md): the addresses to type in, and this
//! computer announced on the local network, for the devices paired with it to find when its address
//! changes. The switch, the port and the codes to pair with are the server's (crates/server/src/lan/host.rs).

use std::path::PathBuf;
use std::sync::Arc;

use mdns_sd::{DaemonStatus, IfKind, ServiceDaemon, ServiceInfo};
use nexttodo_core::tr;
use nexttodo_server::error::for_user;
use nexttodo_server::lan::{self, Address, Host, HostState, Pairing, WebFiles};
use nexttodo_server::local::Local;
use tauri::{AppHandle, State};

use crate::local::Server;

/// The port, this computer announced while it is open, or why it couldn't be.
pub struct Open {
    host: Host,
    announced: Option<Announced>,
    problem: Option<String>,
}

impl Open {
    pub fn new(dir: PathBuf) -> Open {
        Open { host: Host::new(dir), announced: None, problem: None }
    }

    /// Stops announcing this computer, as the app quits: the devices then stop finding it at once,
    /// rather than once their caches expire.
    pub fn withdraw(&mut self) {
        if let Some(announced) = self.announced.take() {
            announced.withdraw();
        }
    }

    /// Opens the port, or leaves it closed, as the settings say, the server started.
    pub async fn start(&mut self, app: &AppHandle, local: &Local) {
        self.host.apply(local, &files(app)).await;
        self.announce();
    }

    fn announce(&mut self) {
        self.problem = None;
        let Some(lan) = self.host.lan() else { return };
        match Announced::new(lan.computer(), lan.port()) {
            Ok(announced) => self.announced = Some(announced),
            Err(e) => self.problem = Some(for_user(&tr!("在局域网中登记这台电脑"), &e)),
        }
    }

    fn addresses(&self) -> Vec<String> {
        self.host.lan().map(|lan| addresses(lan.port())).unwrap_or_default()
    }

    fn state(&self) -> Result<HostState, String> {
        self.host.state(self.addresses(), self.problem.clone())
    }
}

/// The service the devices look for (docs/local/lan.md#地址变了).
const SERVICE: &str = "_nexttodo._tcp.local.";

/// This computer announced by mDNS as a `SERVICE` named by its id, at its addresses on IPv4 networks
/// as they change, each network told its own.
struct Announced {
    daemon: ServiceDaemon,
    name: String,
}

impl Announced {
    fn new(computer: &str, port: u16) -> mdns_sd::Result<Announced> {
        let daemon = ServiceDaemon::new()?;
        daemon.disable_interface(IfKind::IPv6)?;
        // The daemon starts with either of its sockets bound, and it announces on the IPv4 one alone.
        if let DaemonStatus::Running(state) = daemon.status()?.recv().map_err(|_| mdns_sd::Error::DaemonShutdown)?
            && let Some(e) = state.ipv4_socket().bind_error()
        {
            let _ = daemon.shutdown();
            return Err(mdns_sd::Error::Msg(e.to_owned()));
        }
        let service = ServiceInfo::new(SERVICE, computer, &format!("{computer}.local."), (), port, None)?.enable_addr_auto();
        let name = service.get_fullname().to_owned();
        daemon.register(service)?;
        Ok(Announced { daemon, name })
    }

    /// Says goodbye on the networks, and stops, once the daemon has done both: it does what it is told
    /// in order, on a thread of its own, which the app quitting would end first.
    fn withdraw(self) {
        // Failing only once the daemon has stopped by itself, when there is nothing to withdraw.
        let _ = self.daemon.unregister(&self.name);
        if let Ok(stopped) = self.daemon.shutdown() {
            let _ = stopped.recv();
        }
    }
}

/// The web app's files, as the app has them.
fn files(app: &AppHandle) -> WebFiles {
    let resolver = app.asset_resolver();
    // For a file it doesn't have, the resolver gives index.html. Not told by the media type: it says
    // text/html for those it doesn't know, the web app's manifest say.
    let index = resolver.get("/index.html".into()).map(|a| a.bytes);
    Arc::new(move |path: &str| {
        resolver.get(path.to_owned()).filter(|a| path == "/index.html" || Some(&a.bytes) != index.as_ref()).map(|a| (a.bytes, a.mime_type))
    })
}

/// The addresses other devices reach this computer at, through `port`. The networks shared with others are those with a router: virtual
/// machines' and the like have none, and no other device.
fn addresses(port: u16) -> Vec<String> {
    let found = netdev::get_interfaces().into_iter().filter(|i| i.is_up()).flat_map(|i| {
        let (shared, default) = (i.gateway.is_some(), i.default);
        i.ipv4.into_iter().map(move |net| Address { ip: net.addr(), shared, default })
    });
    lan::addresses(found.collect(), port)
}

fn not_running() -> String {
    tr!("本机模式未运行")
}

#[tauri::command]
pub async fn lan(server: State<'_, Server>) -> Result<HostState, String> {
    server.0.lock().await.lan.as_ref().ok_or_else(not_running)?.state()
}

#[tauri::command]
pub async fn switch_lan(app: AppHandle, server: State<'_, Server>, on: bool) -> Result<HostState, String> {
    let mut running = server.0.lock().await;
    let (local, open) = running.hosting().ok_or_else(not_running)?;
    open.withdraw();
    let switched = open.host.switch(on, local, &files(&app)).await;
    open.announce();
    switched?;
    open.state()
}

#[tauri::command]
pub async fn set_lan_port(app: AppHandle, server: State<'_, Server>, port: u16) -> Result<HostState, String> {
    let mut running = server.0.lock().await;
    let (local, open) = running.hosting().ok_or_else(not_running)?;
    open.withdraw();
    let moved = open.host.set_port(port, local, &files(&app)).await;
    open.announce();
    moved?;
    open.state()
}

#[tauri::command]
pub async fn pairing_code(server: State<'_, Server>) -> Result<Pairing, String> {
    let mut running = server.0.lock().await;
    let (local, open) = running.hosting().ok_or_else(not_running)?;
    open.host.pairing(local, open.addresses())
}
