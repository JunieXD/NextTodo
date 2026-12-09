//! What the HarmonyOS app asks of the server's code (docs/harmonyos.md#本机模式): the functions
//! `apps/harmony/entry/src/main/ets/bridge/Server.ets` calls through N-API. Those that fail throw the
//! message for the user.

use napi_derive_ohos::napi;
use nexttodo_core::model::FileName;
use nexttodo_core::{i18n, tr};
use nexttodo_server::error::{Said, for_user};

/// Runs `f`, which is to `what`: its failure as the user is told it.
fn run<T>(what: &str, f: impl FnOnce() -> anyhow::Result<T>) -> napi_ohos::Result<T> {
    f().map_err(|e| napi_ohos::Error::from_reason(for_user(what, e.as_ref())))
}

/// What an attachment called `name` is called as a file (docs/desktop.md#附件), to open or save.
#[napi]
pub fn file_name(name: String) -> napi_ohos::Result<String> {
    run(&tr!("读取附件名称"), || Ok(FileName::try_from(name).map_err(Said::new)?.on_disk()))
}

/// Speaks `language`, the app's, from now on (docs/design/languages.md#实现): what goes to the user is in
/// it.
#[napi]
pub fn speak(language: String) {
    i18n::speak(i18n::language(&language).expect("a language the app has words in"));
}
