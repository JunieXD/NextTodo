//! Where the server is and calling it: the saved sign-in, local mode's address, requests and their replies.

use crate::printable;
use anyhow::{Context, anyhow, bail};
use nexttodo_core::{i18n, tr};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;
use ureq::http::StatusCode;
use ureq::middleware::MiddlewareNext;
use ureq::{Body, SendBody, http};

#[derive(Serialize, Deserialize)]
pub struct Config {
    pub url: String,
    pub token: String,
}

/// The portable app's folder for all it keeps (docs/desktop.md#便携版), this being in its `bin`; none in an installed one, which has no
/// such folder.
fn beside() -> Option<PathBuf> {
    let dir = std::env::current_exe().ok()?.parent()?.parent()?.join("nexttodo-data");
    (cfg!(windows) && dir.is_dir()).then_some(dir)
}

fn config_path() -> anyhow::Result<PathBuf> {
    if let Some(dir) = beside() {
        return Ok(dir.join("cli.json"));
    }
    let base = match std::env::var_os("XDG_CONFIG_HOME") {
        Some(dir) => PathBuf::from(dir),
        None => std::env::home_dir().context(tr!("无法找到用户主目录"))?.join(".config"),
    };
    Ok(base.join("nexttodo").join("config.json"))
}

pub fn read_config() -> anyhow::Result<Option<Config>> {
    match std::fs::read_to_string(config_path()?) {
        Ok(text) => Ok(Some(serde_json::from_str(&text).context(tr!("配置文件格式错误"))?)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e).context(tr!("无法读取配置文件")),
    }
}

pub fn write_config(config: &Config) -> anyhow::Result<PathBuf> {
    let path = config_path()?;
    create_private(&path)?.write_all(serde_json::to_string_pretty(config)?.as_bytes())?;
    Ok(path)
}

/// A file only the user can read, in a directory only they can enter.
#[cfg(unix)]
fn create_private(path: &Path) -> std::io::Result<File> {
    use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
    std::fs::DirBuilder::new().recursive(true).mode(0o700).create(path.parent().expect("has a parent"))?;
    let file = std::fs::OpenOptions::new().write(true).create(true).truncate(true).open(path)?;
    // Set on the open file before the token goes in, also when the file was already there.
    file.set_permissions(std::fs::Permissions::from_mode(0o600))?;
    Ok(file)
}

/// On Windows the user's profile, where the file is, is only theirs already.
#[cfg(windows)]
fn create_private(path: &Path) -> std::io::Result<File> {
    std::fs::create_dir_all(path.parent().expect("has a parent"))?;
    File::create(path)
}

/// The address of the app on this computer in local mode, in `NEXTTODO_URL` or the configuration file.
pub const LOCAL: &str = "local";

fn local_unreachable() -> String {
    tr!("无法连接本机模式的 NextTodo：App 未运行或正在启动")
}

/// The server and token: environment variables first, then the configuration file. In local mode
/// the token comes from the environment only: the file's is a server's.
pub fn connect() -> anyhow::Result<(Server, String)> {
    let (url, token) = (std::env::var("NEXTTODO_URL").ok(), std::env::var("NEXTTODO_TOKEN").ok());
    let config = if url.is_some() && token.is_some() { None } else { read_config()? };
    let url = url.or_else(|| config.as_ref().map(|c| c.url.clone()));
    // The file's token if it is for the same kind of address: local mode's goes to no server, nor a
    // server's to the app here.
    let token = token.or_else(|| config.filter(|c| url.as_ref().is_some_and(|u| (u == LOCAL) == (c.url == LOCAL))).map(|c| c.token));
    match (url, token) {
        (Some(url), Some(token)) => Ok((Server::at(&url)?, token)),
        (Some(url), None) if url == LOCAL => {
            bail!(tr!("尚未登录本机模式的 NextTodo：请在 App 的“设置 → agent 接入”中复制接入指令，发给 agent"))
        }
        _ => bail!(tr!("尚未登录：请先运行 nexttodo login --url <服务器地址>，或设置 NEXTTODO_URL 和 NEXTTODO_TOKEN")),
    }
}

/// Local mode's directory in the desktop app's data, where the app writes the address file.
fn local_dir() -> anyhow::Result<PathBuf> {
    const APP: &str = "cn.juniexd.nexttodo";
    if cfg!(target_os = "macos") {
        Ok(std::env::home_dir().context(tr!("无法找到用户主目录"))?.join("Library/Application Support").join(APP).join("local"))
    } else if let Some(dir) = beside() {
        Ok(dir.join("local"))
    } else if cfg!(windows) {
        Ok(PathBuf::from(std::env::var_os("APPDATA").context(tr!("缺少 APPDATA 环境变量"))?).join(APP).join("local"))
    } else {
        // Where Tauri puts the app's data on Linux: $XDG_DATA_HOME when absolute, else ~/.local/share.
        let data = match std::env::var_os("XDG_DATA_HOME").map(PathBuf::from) {
            Some(dir) if dir.is_absolute() => dir,
            _ => std::env::home_dir().context(tr!("无法找到用户主目录"))?.join(".local/share"),
        };
        Ok(data.join(APP).join("local"))
    }
}

/// Where the app listens for agents, and the CA of its certificate: a new pair each time it starts.
#[derive(Deserialize)]
struct Address {
    url: String,
    ca: String,
}

/// What a tool call does, which says whether it is sent again after a network failure.
#[derive(Clone, Copy)]
pub enum Call<'a> {
    Read,
    /// Makes the change of this ID.
    Write(&'a str),
    /// Runs a plugin's action.
    Run,
}

impl Call<'_> {
    /// What to say of `e`, the server's answer lost: it may have gone in, and a write is sent again as the same change,
    /// its ID given as `option` (docs/agent.md#重试).
    fn lost(self, e: anyhow::Error, option: &str) -> anyhow::Error {
        let error = format!("{e:#}");
        match self {
            Call::Read => e,
            Call::Write(id) => anyhow!(tr!(
                "{{error}}；改动可能已生效，重发时添加 {{option}} {{id}}，不会重复生效",
                error = error,
                option = option,
                id = id
            )),
            Call::Run => anyhow!(tr!("{{error}}；动作可能已运行：看改动记录确认后再试", error = error)),
        }
    }
}

pub struct Server {
    agent: ureq::Agent,
    pub url: String,
    /// The app on this computer in local mode.
    pub local: bool,
    /// How long a request may take in all.
    pub timeout: Duration,
}

/// How long most requests may take: longer than the server waits for anything, the 30 seconds for a
/// device to run a plugin's action the longest; sending a file may take longer.
const TIMEOUT: Duration = Duration::from_secs(45);
/// How long an export or import may take: an account's files can be many.
pub const TRANSFER_TIMEOUT: Duration = Duration::from_secs(3600);

/// Asks for the server's words in the command line's language (docs/design/languages.md#翻译哪些).
fn in_language(mut request: http::Request<SendBody>, next: MiddlewareNext) -> Result<http::Response<Body>, ureq::Error> {
    request.headers_mut().insert(http::header::ACCEPT_LANGUAGE, http::HeaderValue::from_static(i18n::speaking().as_str()));
    next.handle(request)
}

impl Server {
    /// The server at `url`, or the app here at `local`.
    pub fn at(url: &str) -> anyhow::Result<Self> {
        if url == LOCAL { Self::local() } else { Ok(Self::new(url)) }
    }

    fn new(url: &str) -> Self {
        let config = ureq::Agent::config_builder().http_status_as_error(false).middleware(in_language).build();
        Server { agent: config.into(), url: url.trim_end_matches('/').to_owned(), local: false, timeout: TIMEOUT }
    }

    /// The app on this computer in local mode, as its address file has it now (docs/local.md#agent-接入).
    /// Only the app's certificate of this run is trusted, which another program on a port the app had
    /// can't show: nothing is sent to it. No proxy, which would get the token, and no redirects.
    fn local() -> anyhow::Result<Self> {
        let path = local_dir()?.join("address");
        let text = match std::fs::read_to_string(&path) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => bail!(local_unreachable()),
            read => read.with_context(|| tr!("无法读取本机模式的地址文件 {{path}}", path = path.display()))?,
        };
        let bad = || tr!("本机模式的地址文件 {{path}} 格式错误", path = path.display());
        let address: Address = serde_json::from_str(&text).with_context(bad)?;
        // Nothing but the port may vary: no user, path or query.
        let port = address.url.strip_prefix("https://127.0.0.1:").and_then(|p| p.parse::<u16>().ok()).filter(|&p| p != 0);
        if port.is_none() {
            bail!("{}", bad());
        }
        let ca = ureq::tls::Certificate::from_pem(address.ca.as_bytes()).with_context(bad)?;
        let tls = ureq::tls::TlsConfig::builder().root_certs(ureq::tls::RootCerts::new_with_certs(&[ca])).build();
        let config = ureq::Agent::config_builder()
            .tls_config(tls)
            .proxy(None)
            .max_redirects(0)
            .http_status_as_error(false)
            .middleware(in_language)
            .build();
        Ok(Server { agent: config.into(), url: address.url, local: true, timeout: TIMEOUT })
    }

    /// In local mode, whether the other end could not show this run's certificate: it is another
    /// program, or a later run of the app. Trying again is no use. ureq reports a failed handshake
    /// as invalid data.
    fn mismatch(&self, e: &ureq::Error) -> bool {
        self.local && matches!(e, ureq::Error::Io(e) if e.kind() == std::io::ErrorKind::InvalidData)
    }

    /// What to say when a request could not be sent, or its reply not read.
    pub fn unreachable(&self, e: ureq::Error) -> anyhow::Error {
        if self.mismatch(&e) {
            anyhow!(tr!("本机 NextTodo 的证书不匹配，App 可能刚刚重启"))
        } else {
            anyhow::Error::new(e).context(if self.local { local_unreachable() } else { tr!("无法连接服务器") })
        }
    }

    /// Sends once and reads the whole reply.
    pub fn send(&self, path: &str, token: Option<&str>, key: Option<&str>, body: &Value) -> Result<(StatusCode, String), ureq::Error> {
        let mut req = self.agent.post(format!("{}{path}", self.url)).config().timeout_global(Some(self.timeout)).build();
        if let Some(key) = key {
            req = req.header("Idempotency-Key", key);
        }
        if let Some(token) = token {
            req = req.header("Authorization", format!("Bearer {token}"));
        }
        let mut res = req.send_json(body)?;
        Ok((res.status(), res.body_mut().read_to_string()?))
    }

    /// Gets `path`, the reply if it is a success, else the server's error message.
    pub fn get(&self, path: &str, token: &str) -> anyhow::Result<ureq::http::Response<ureq::Body>> {
        self.get_with(path, &[], token)
    }

    /// `get`, with `query`.
    pub fn get_with(&self, path: &str, query: &[(&str, &str)], token: &str) -> anyhow::Result<ureq::http::Response<ureq::Body>> {
        let req = self.agent.get(format!("{}{path}", self.url)).query_pairs(query.iter().copied());
        let req = req.config().timeout_global(Some(self.timeout)).build();
        let mut res = req.header("Authorization", format!("Bearer {token}")).call().map_err(|e| self.unreachable(e))?;
        if !res.status().is_success() {
            let text = res.body_mut().read_to_string().map_err(|e| self.unreachable(e))?;
            reply(res.status(), &text)?;
        }
        Ok(res)
    }

    /// Whether it takes a backup's database gzipped, one larger than a file may be: since the release after 1.9.1528. A server built
    /// without a release's version says one from before.
    pub fn takes_gzipped_backups(&self) -> anyhow::Result<bool> {
        Ok(self.version()?.is_some_and(|v| v > [1, 9, 1528]))
    }

    /// What it failed with, asked for a folder's file: `e`, unless it is of a release from before there were any, 1.10.1596 the last.
    pub fn no_folder_files(&self, e: anyhow::Error) -> anyhow::Error {
        match self.version() {
            // A build without a release's version is 0.1.0.
            Ok(v) if v.is_none_or(|v| ([1, 0, 0]..=[1, 10, 1596]).contains(&v)) => {
                anyhow!(tr!("服务端的版本较旧，不支持导出和导入文件夹，请先更新服务端"))
            }
            _ => e,
        }
    }

    /// Its version, `1.10.1596` as `[1, 10, 1596]`; none of one from before they told it.
    fn version(&self) -> anyhow::Result<Option<[u32; 3]>> {
        let req = self.agent.get(format!("{}/api/v1/version", self.url)).config().timeout_global(Some(self.timeout)).build();
        let mut res = req.call().map_err(|e| self.unreachable(e))?;
        if res.status() == StatusCode::NOT_FOUND {
            return Ok(None);
        }
        let told = reply(res.status(), &res.body_mut().read_to_string().map_err(|e| self.unreachable(e))?)?;
        let mut numbers = told["version"].as_str().unwrap_or_default().split('.').map_while(|n| n.parse().ok());
        Ok(Some([(); 3].map(|()| numbers.next().unwrap_or(0))))
    }

    /// What came of a request: the body of its reply, or the server's error. `lost` has what to say when the answer
    /// never came, or a gateway's own came in its place: what was asked may have gone in.
    pub fn outcome(
        &self,
        sent: Result<(StatusCode, String), ureq::Error>,
        lost: impl Fn(anyhow::Error) -> anyhow::Error,
    ) -> anyhow::Result<Value> {
        let (status, text) = match sent {
            Ok(answer) => answer,
            Err(e) => return Err(lost(self.unreachable(e))),
        };
        // None of the server's errors at these statuses.
        let ours = |v: Value| matches!(v["code"].as_str(), Some("upstream" | "github_unreachable" | "unavailable" | "outcome_unknown"));
        let gateway = matches!(status.as_u16(), 502..=504) && !serde_json::from_str(&text).is_ok_and(ours);
        reply(status, &text).map_err(|e| if gateway { lost(e) } else { e })
    }

    /// Posts an MCP message to `/mcp`, `call` if it calls a tool: its reply, or none when it accepted a notification.
    pub fn mcp(&self, token: &str, call: Call, message: &str, version: Option<&str>) -> anyhow::Result<Option<Value>> {
        let mut req = self
            .agent
            .post(format!("{}/mcp", self.url))
            .config()
            .timeout_global(Some(self.timeout))
            .build()
            .header("Authorization", format!("Bearer {token}"))
            .header("Accept", "application/json, text/event-stream")
            .header("Content-Type", "application/json");
        if let Some(version) = version {
            req = req.header("MCP-Protocol-Version", version);
        }
        let sent = req.send(message).and_then(|mut res| Ok((res.status(), res.body_mut().read_to_string()?)));
        if matches!(sent, Ok((StatusCode::ACCEPTED, _))) {
            return Ok(None);
        }
        self.outcome(sent, |e| call.lost(e, "request_id")).map(Some)
    }

    /// Uploads `bytes` as file `id`, of `media_type`.
    pub fn put_file(&self, token: &str, id: &str, media_type: &str, bytes: &[u8]) -> anyhow::Result<()> {
        let req = self.agent.put(format!("{}/api/v1/files/{id}", self.url)).config().timeout_global(Some(self.timeout)).build();
        let req = req.header("Authorization", format!("Bearer {token}")).header("Content-Type", media_type);
        let mut res = req.send(bytes).map_err(|e| self.unreachable(e))?;
        let text = res.body_mut().read_to_string().map_err(|e| self.unreachable(e))?;
        reply(res.status(), &text)?;
        Ok(())
    }

    /// Posts JSON once and returns the reply, or the server's error message.
    pub fn post(&self, path: &str, token: Option<&str>, body: &Value) -> anyhow::Result<Value> {
        let (status, text) = self.send(path, token, None, body).map_err(|e| self.unreachable(e))?;
        reply(status, &text)
    }

    /// Calls a tool and returns `(text, data)`. Network failures, including a reply cut off on the way
    /// back, are retried, a write as the same change, so that one which reached the server applies
    /// once; a plugin's action is not, as each time runs it again. In local mode that is the same run
    /// of the app: one restarted since has another certificate, and the change never goes to a
    /// database restored meanwhile.
    pub fn tool(&self, name: &str, token: &str, call: Call, args: &Value) -> anyhow::Result<(String, Value)> {
        let path = format!("/api/v1/tools/{name}");
        let change = match call {
            Call::Write(id) => Some(id),
            Call::Read | Call::Run => None,
        };
        let mut attempt = 0;
        let sent = loop {
            match self.send(&path, Some(token), change, args) {
                Err(e) if attempt < 2 && !matches!(call, Call::Run) && !self.mismatch(&e) => {
                    attempt += 1;
                    std::thread::sleep(Duration::from_millis(500 * attempt));
                    eprintln!("{}", printable(&tr!("连接服务器失败（{{error}}），第 {{attempt}} 次重试", error = e, attempt = attempt)));
                }
                sent => break sent,
            }
        };
        match self.outcome(sent, |e| call.lost(e, "--request-id"))? {
            Value::Object(mut reply) => match (reply.remove("text"), reply.remove("data")) {
                (Some(Value::String(text)), Some(data)) => Ok((text, data)),
                _ => bail!(tr!("服务器回复缺少 text 或 data")),
            },
            _ => bail!(tr!("服务器回复格式错误")),
        }
    }
}

/// The body of a successful reply, or the error the server described.
pub fn reply(status: StatusCode, text: &str) -> anyhow::Result<Value> {
    if status == StatusCode::NO_CONTENT {
        return Ok(Value::Null);
    }
    if status.is_success() {
        return serde_json::from_str(text).context(tr!("服务器回复不是 JSON"));
    }
    // A proxy in between may answer with a page of its own.
    let reply: Value = serde_json::from_str(text).unwrap_or_default();
    let message = reply["message"].as_str().map_or_else(|| tr!("服务器返回 {{status}}", status = status), str::to_owned);
    let details = &reply["details"];
    match (details["field"].as_str(), details["mutation_id"].as_str()) {
        (Some(field), _) => bail!("{message}（{field}）"),
        // What the command is sent again with (docs/agent.md#重试).
        (None, Some(id)) => bail!("{message}（--request-id {id}）"),
        (None, None) => bail!("{message}"),
    }
}
