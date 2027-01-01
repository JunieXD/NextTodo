//! Local mode's server in the Android app (docs/local.md#android): the native methods of
//! `cn.juniexd.nexttodo.LocalServer`. An error reaches Kotlin as a `UserError` with the message for the
//! user.

use std::collections::HashSet;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex, Once};
use std::time::Duration;

use android_logger::Config;
use jni::objects::{JClass, JString};
use jni::strings::JNIString;
use jni::{Env, EnvUnowned, jni_str};
use log::LevelFilter;
use nexttodo_core::model::FileName;
use nexttodo_core::{i18n, reminding, tr, widgets};
use nexttodo_server::backup;
use nexttodo_server::error::{Said, Say, for_user};
use nexttodo_server::lan::{self, Address, Host, WebFiles};
use nexttodo_server::local::{Local, StartError};
use nexttodo_server::log_file;
use serde::Deserialize;
use serde_json::json;
use tracing_subscriber::layer::SubscriberExt;
use zip::ZipArchive;

/// Runs the server's tasks for as long as the process does.
static RUNTIME: LazyLock<tokio::runtime::Runtime> =
    LazyLock::new(|| tokio::runtime::Builder::new_multi_thread().enable_all().build().expect("tokio runtime"));

static LOG: Once = Once::new();

/// The server once started, until the process ends.
static SERVER: Mutex<Option<Arc<Local>>> = Mutex::new(None);

/// Runs the native method that does `what`: an error becomes a `UserError` with what to tell the user
/// (`error::for_user`), a panic a `RuntimeException`.
fn run<'a, T: Default>(mut env: EnvUnowned<'a>, what: &str, f: impl FnOnce(&mut Env<'a>) -> anyhow::Result<T>) -> T {
    env.with_env(|env| -> jni::errors::Result<T> {
        f(env).or_else(|e| {
            // Throwing gives `Err(JavaException)`, which is what is wanted: the exception goes up.
            let _ = env.throw((jni_str!("cn/juniexd/nexttodo/UserError"), JNIString::from(for_user(what, e.as_ref()))));
            Ok(T::default())
        })
    })
    .resolve::<jni::errors::ThrowRuntimeExAndDefault>()
}

fn path(env: &Env, s: &JString) -> anyhow::Result<PathBuf> {
    Ok(s.try_to_string(env)?.into())
}

/// The server, once started.
fn server() -> Option<Arc<Local>> {
    SERVER.lock().expect("server lock").clone()
}

/// Runs `f` on the server started.
fn running<T>(f: impl FnOnce(&Local) -> anyhow::Result<T>) -> anyhow::Result<T> {
    f(server().said(|| tr!("本机模式未运行"))?.as_ref())
}

/// Starts the server on the data directory `dir`, the first time: `{url, user, epoch}` as JSON, or
/// `{error, locked}` when it did not start, which a later call tries again. What it says goes on in the file `log`
/// (docs/android.md#运行日志), and to logcat.
#[allow(unsafe_code, reason = "JNI finds a native method by its unmangled name")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_cn_juniexd_nexttodo_LocalServer_start<'a>(
    env: EnvUnowned<'a>,
    _: JClass<'a>,
    dir: JString<'a>,
    log: JString<'a>,
) -> JString<'a> {
    run(env, &tr!("启动本机模式"), |env| {
        let log = path(env, &log)?;
        LOG.call_once(|| {
            // As the app's own, tagged NextTodo; at the level a server logs at.
            android_logger::init_once(Config::default().with_tag("NextTodo").with_max_level(LevelFilter::Info));
            tracing::subscriber::set_global_default(tracing_subscriber::registry().with(log_file::layer())).expect("the first");
            log_file::with_panics();
            if let Err(e) = log_file::open(log, Vec::new()) {
                tracing::warn!("the log goes to logcat only: {e}");
            }
        });
        let dir = path(env, &dir)?;
        let mut server = SERVER.lock().expect("server lock");
        let started = match server.take() {
            Some(local) => Ok(local),
            None => RUNTIME.block_on(Local::start(&dir)).map(Arc::new),
        };
        let reply = match started {
            Ok(local) => {
                let local = server.insert(local);
                json!({ "url": local.url, "user": local.user, "epoch": local.epoch })
            }
            Err(e) => json!({ "error": e.for_user(), "locked": matches!(e, StartError::Locked) }),
        };
        Ok(JString::from_str(env, reply.to_string())?)
    })
}

/// Signs the app in: a new session's token, the earlier sessions revoked.
#[allow(unsafe_code, reason = "JNI finds a native method by its unmangled name")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_cn_juniexd_nexttodo_LocalServer_session<'a>(env: EnvUnowned<'a>, _: JClass<'a>) -> JString<'a> {
    run(env, &tr!("登录本机模式"), |env| {
        let token = running(|local| Ok(RUNTIME.block_on(local.session())?))?;
        Ok(JString::from_str(env, token)?)
    })
}

/// Has the server sync through the drive now, when it does by itself or the user `asked`, waiting up to `wait_ms` for what is new
/// there to be read in and what waits here to be written, or for it to be held up
/// (docs/local/drive.md#立即同步): whether it was all done. Nothing while it is not running.
#[allow(unsafe_code, reason = "JNI finds a native method by its unmangled name")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_cn_juniexd_nexttodo_LocalServer_pull<'a>(
    env: EnvUnowned<'a>,
    _: JClass<'a>,
    wait_ms: i64,
    asked: bool,
) -> bool {
    run(env, &tr!("同步"), |_| {
        Ok(match server() {
            Some(local) => RUNTIME.block_on(local.pull(Duration::from_millis(wait_ms.try_into()?), asked)),
            None => true,
        })
    })
}

/// Whether the server syncs through a drive, by itself: having the latest then needs the network. Not while it is
/// not running.
#[allow(unsafe_code, reason = "JNI finds a native method by its unmangled name")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_cn_juniexd_nexttodo_LocalServer_syncing<'a>(env: EnvUnowned<'a>, _: JClass<'a>) -> bool {
    run(env, &tr!("读取同步的状态"), |_| {
        Ok(match server() {
            Some(local) => RUNTIME.block_on(local.syncing()),
            None => false,
        })
    })
}

/// Writes a backup of the data to the file `to`.
#[allow(unsafe_code, reason = "JNI finds a native method by its unmangled name")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_cn_juniexd_nexttodo_LocalServer_backup<'a>(env: EnvUnowned<'a>, _: JClass<'a>, to: JString<'a>) {
    run(env, &tr!("备份"), |env| {
        let to = path(env, &to)?;
        running(|local| RUNTIME.block_on(local.backup(to)))
    })
}

/// Prepares the backup in the file `from` to replace the data in `dir`; works without the server,
/// which may have failed to start.
#[allow(unsafe_code, reason = "JNI finds a native method by its unmangled name")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_cn_juniexd_nexttodo_LocalServer_prepare<'a>(
    env: EnvUnowned<'a>,
    _: JClass<'a>,
    dir: JString<'a>,
    from: JString<'a>,
) {
    run(env, &tr!("读取备份"), |env| backup::prepare(&path(env, &dir)?, &path(env, &from)?))
}

/// What an attachment called `name` is called as a file (docs/desktop.md#附件), to open or save.
#[allow(unsafe_code, reason = "JNI finds a native method by its unmangled name")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_cn_juniexd_nexttodo_LocalServer_fileName<'a>(
    env: EnvUnowned<'a>,
    _: JClass<'a>,
    name: JString<'a>,
) -> JString<'a> {
    run(env, &tr!("读取附件名称"), |env| {
        let name = FileName::try_from(name.try_to_string(env)?).map_err(Said::new)?;
        Ok(JString::from_str(env, name.on_disk())?)
    })
}

/// What the reminders are to do after `call`, with what was `kept` of them, none at first (docs/reminders.md).
#[allow(unsafe_code, reason = "JNI finds a native method by its unmangled name")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_cn_juniexd_nexttodo_LocalServer_remind<'a>(
    env: EnvUnowned<'a>,
    _: JClass<'a>,
    kept: JString<'a>,
    call: JString<'a>,
) -> JString<'a> {
    run(env, &tr!("设置提醒"), |env| {
        let kept = if kept.is_null() { None } else { Some(kept.try_to_string(env)?) };
        Ok(JString::from_str(env, reminding::run(kept.as_deref(), &call.try_to_string(env)?)?)?)
    })
}

/// What a widget says of `list`, which it keeps, as `ask` has it, the days as the page has them `written`, none before it gave any
/// (docs/android/widgets.md).
#[allow(unsafe_code, reason = "JNI finds a native method by its unmangled name")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_cn_juniexd_nexttodo_LocalServer_says<'a>(
    env: EnvUnowned<'a>,
    _: JClass<'a>,
    ask: JString<'a>,
    list: JString<'a>,
    written: JString<'a>,
) -> JString<'a> {
    run(env, &tr!("更新小组件"), |env| {
        let written = if written.is_null() { None } else { Some(written.try_to_string(env)?) };
        Ok(JString::from_str(env, widgets::says(&ask.try_to_string(env)?, &list.try_to_string(env)?, written.as_deref())?)?)
    })
}

/// Speaks `language`, the app's, from now on (docs/design/languages.md#实现): what goes to the user is in
/// it.
#[allow(unsafe_code, reason = "JNI finds a native method by its unmangled name")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_cn_juniexd_nexttodo_LocalServer_speak<'a>(env: EnvUnowned<'a>, _: JClass<'a>, language: JString<'a>) {
    run(env, &tr!("设置语言"), |env| {
        i18n::speak(i18n::language(&language.try_to_string(env)?).expect("a language the app has words in"));
        Ok(())
    })
}

/// The port for other devices (docs/local/lan.md#手机当主机), once it is asked for.
static HOST: Mutex<Option<Host>> = Mutex::new(None);

/// What is to be done with it, if anything.
#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Hosting {
    /// Opened, if it is to be and isn't.
    Start,
    Look,
    On(bool),
    Port(u16),
}

/// The web app's files, as Capacitor has them in the APK at `apk`.
fn web_files(apk: &Path) -> anyhow::Result<WebFiles> {
    let apk = Mutex::new(ZipArchive::new(File::open(apk)?)?);
    Ok(Arc::new(move |path| {
        let mut apk = apk.lock().expect("the APK's lock");
        let mut bytes = Vec::new();
        apk.by_name(&format!("assets/public{path}")).ok()?.read_to_end(&mut bytes).ok()?;
        Some((bytes, mime_guess::from_path(path).first_or_octet_stream().to_string()))
    }))
}

/// Where other devices reach `host`, of this phone's addresses `found`, `Address`es as JSON.
fn addresses(host: &Host, found: &str) -> anyhow::Result<Vec<String>> {
    let found: Vec<Address> = serde_json::from_str(found)?;
    Ok(host.lan().map(|open| lan::addresses(found, open.port())).unwrap_or_default())
}

/// Does what `what` says, `Hosting` as JSON, with the port for other devices, for the data in `dir`, with the web app in the APK at
/// `apk`: how it is now, `HostState`, and while it is open, `open`, the port and this phone's id, for the network to be told of it.
#[allow(unsafe_code, reason = "JNI finds a native method by its unmangled name")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_cn_juniexd_nexttodo_LocalServer_host<'a>(
    env: EnvUnowned<'a>,
    _: JClass<'a>,
    dir: JString<'a>,
    apk: JString<'a>,
    what: JString<'a>,
    found: JString<'a>,
) -> JString<'a> {
    run(env, &tr!("让其他设备连接"), |env| {
        let (dir, apk) = (path(env, &dir)?, path(env, &apk)?);
        let what: Hosting = serde_json::from_str(&what.try_to_string(env)?)?;
        let found = found.try_to_string(env)?;
        let state = running(|local| {
            let mut host = HOST.lock().expect("the host's lock");
            let host = host.get_or_insert_with(|| Host::new(dir));
            RUNTIME.block_on(async {
                match what {
                    Hosting::Start if host.lan().is_none() => _ = host.apply(local, &web_files(&apk)?).await,
                    Hosting::Start | Hosting::Look => {}
                    Hosting::On(on) => host.switch(on, local, &web_files(&apk)?).await.map_err(Said::new)?,
                    Hosting::Port(port) => host.set_port(port, local, &web_files(&apk)?).await.map_err(Said::new)?,
                }
                anyhow::Ok(())
            })?;
            let mut state = serde_json::to_value(host.state(addresses(host, &found)?, None).map_err(Said::new)?)?;
            state["open"] = json!(host.lan().map(|lan| json!({ "port": lan.port(), "computer": lan.computer() })));
            Ok(state)
        })?;
        Ok(JString::from_str(env, state.to_string())?)
    })
}

/// Closes the port for other devices, if it is open, the switch as it is: its service is gone.
#[allow(unsafe_code, reason = "JNI finds a native method by its unmangled name")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_cn_juniexd_nexttodo_LocalServer_closeHost<'a>(env: EnvUnowned<'a>, _: JClass<'a>) {
    run(env, &tr!("让其他设备连接"), |_| {
        if let Some(host) = HOST.lock().expect("the host's lock").as_mut() {
            RUNTIME.block_on(host.close());
        }
        Ok(())
    })
}

/// A code to pair a device with, at this phone's addresses `found`, as `host` takes them: `Pairing` as JSON.
#[allow(unsafe_code, reason = "JNI finds a native method by its unmangled name")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_cn_juniexd_nexttodo_LocalServer_pairing<'a>(
    env: EnvUnowned<'a>,
    _: JClass<'a>,
    found: JString<'a>,
) -> JString<'a> {
    run(env, &tr!("生成配对码"), |env| {
        let found = found.try_to_string(env)?;
        let pairing = running(|local| {
            let host = HOST.lock().expect("the host's lock");
            let host = host.as_ref().said(|| tr!("请先打开“让其他设备连接”"))?;
            Ok(host.pairing(local, addresses(host, &found)?).map_err(Said::new)?)
        })?;
        Ok(JString::from_str(env, serde_json::to_string(&pairing)?)?)
    })
}

/// How many devices are connected, once it is no longer `seen`; -1 once the port is closed.
#[allow(unsafe_code, reason = "JNI finds a native method by its unmangled name")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_cn_juniexd_nexttodo_LocalServer_connected<'a>(env: EnvUnowned<'a>, _: JClass<'a>, seen: i32) -> i32 {
    run(env, &tr!("让其他设备连接"), |_| {
        // Not held as it waits.
        let sessions = HOST.lock().expect("the host's lock").as_ref().and_then(|host| Some(host.lan()?.sessions()));
        let Some(mut sessions) = sessions else { return Ok(-1) };
        Ok(RUNTIME.block_on(async {
            loop {
                let there = i32::try_from(sessions.borrow_and_update().iter().collect::<HashSet<_>>().len()).expect("a few");
                if there != seen {
                    return there;
                }
                if sessions.changed().await.is_err() {
                    return -1;
                }
            }
        }))
    })
}

/// The user's go-ahead: the backup prepared replaces the data in `dir` when the app starts next.
#[allow(unsafe_code, reason = "JNI finds a native method by its unmangled name")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_cn_juniexd_nexttodo_LocalServer_commit<'a>(env: EnvUnowned<'a>, _: JClass<'a>, dir: JString<'a>) {
    run(env, &tr!("恢复"), |env| backup::commit(&path(env, &dir)?))
}
