//! Has the page put the number of what is due on the main window's button on the taskbar (docs/ui.md#应用图标上的数字) as Windows makes the
//! button anew, which has none: the window back from the tray, or Explorer started again.

use std::sync::OnceLock;

use tauri::{Emitter, WebviewWindow};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::RegisterWindowMessageW;
use windows::core::w;

/// The main window, there till the app quits, and the message Windows tells it with.
static MAIN: OnceLock<(WebviewWindow, u32)> = OnceLock::new();

/// Listens for `window`, just made. On the main thread.
#[expect(unsafe_code, reason = "the windows crate marks every Win32 call unsafe; these are for the app's own window")]
pub fn attach(window: &WebviewWindow) -> tauri::Result<()> {
    let hwnd = window.hwnd()?;
    // SAFETY: a name, and the main window with a procedure, both there for as long as the app runs.
    unsafe {
        let made = RegisterWindowMessageW(w!("TaskbarButtonCreated"));
        assert!(MAIN.set((window.clone(), made)).is_ok(), "one main window");
        SetWindowSubclass(hwnd, Some(heard), 0, 0).ok().map_err(std::io::Error::from)?;
    }
    Ok(())
}

#[expect(unsafe_code, reason = "a window procedure, called by Windows with a message as the documentation has it")]
unsafe extern "system" fn heard(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM, _: usize, _: usize) -> LRESULT {
    if let Some((main, made)) = MAIN.get()
        && message == *made
        && let Err(e) = main.emit_to(main.label(), "taskbar-button", ())
    {
        tracing::warn!("page not told of its new button on the taskbar: {e}");
    }
    // SAFETY: what Windows calls this with.
    unsafe { DefSubclassProc(window, message, wparam, lparam) }
}
