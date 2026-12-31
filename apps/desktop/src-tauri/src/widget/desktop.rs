//! Keeps the widgets on the desktop on Windows: under every window, over the desktop's icons, there too as the desktop is shown
//! (docs/desktop.md#桌面小组件). Showing it, Explorer brings the desktop's own window over the others and them: they are put over it
//! again as Windows tells of it. Owned by that window they would go with it, but its thread would share its input with ours: the
//! desktop would take no click while the app is stuck.

use std::sync::{Mutex, Once};

use tauri::WebviewWindow;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, TRUE, WPARAM};
use windows::Win32::Graphics::Dwm::{DWMWA_EXCLUDED_FROM_PEEK, DwmSetWindowAttribute};
use windows::Win32::UI::Accessibility::{HWINEVENTHOOK, SetWinEventHook, UnhookWinEvent};
use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{
    EVENT_OBJECT_REORDER, EnumWindows, FindWindowExW, GW_HWNDPREV, GWL_EXSTYLE, GetDesktopWindow, GetMessageW, GetShellWindow, GetWindow,
    GetWindowLongPtrW, GetWindowThreadProcessId, HWND_BOTTOM, HWND_TOP, IsWindowVisible, MSG, PostMessageW, STYLESTRUCT, SWP_NOACTIVATE,
    SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SetTimer, SetWindowLongPtrW, SetWindowPos, WINDOWPOS, WINEVENT_OUTOFCONTEXT, WM_APP,
    WM_NCDESTROY, WM_STYLECHANGING, WM_WINDOWPOSCHANGING, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW,
};
use windows::core::{BOOL, w};

/// How often the desktop is looked at without Windows telling of it, in milliseconds: Explorer may have started again, or a window
/// gone to the bottom, minimized, which is to come back over the widgets.
const LOOK: u32 = 1000;

/// Has a widget go where it belongs. Posted, for its own thread to do it in turn with whatever else moves the window: Windows asks that
/// thread first and moves it after, by which time it may have been pinned.
const PLACE: u32 = WM_APP;

/// The widgets on the desktop now, not over every window: each an `HWND`.
static ON_DESKTOP: Mutex<Vec<isize>> = Mutex::new(Vec::new());

/// Keeps `widget`, just made, on the desktop whenever tao has it under every window; and out of Alt+Tab, on every virtual desktop
/// and in sight as Windows peeks at the desktop.
#[expect(unsafe_code, reason = "the windows crate marks every Win32 call unsafe; these are for the app's own window")]
pub fn attach(widget: &WebviewWindow) -> tauri::Result<()> {
    static WATCHED: Once = Once::new();
    WATCHED.call_once(|| {
        std::thread::spawn(watch);
    });
    let made = widget.clone();
    widget.run_on_main_thread(move || {
        // Closed already.
        let Ok(window) = made.hwnd() else { return };
        let on = BOOL(1);
        // SAFETY: the app's own window, on its thread, and a procedure there for as long as the app runs. Set as it is, the style
        // passes by it, and so does the place.
        let kept = unsafe {
            SetWindowSubclass(window, Some(heard), 0, 0).ok().and_then(|()| {
                SetWindowLongPtrW(window, GWL_EXSTYLE, GetWindowLongPtrW(window, GWL_EXSTYLE));
                DwmSetWindowAttribute(window, DWMWA_EXCLUDED_FROM_PEEK, (&raw const on).cast(), size_of_val(&on) as u32)?;
                place(window)
            })
        };
        if let Err(e) = kept {
            tracing::warn!("desktop widget not kept on the desktop: {e}");
        }
    })
}

/// Has a widget go where it belongs, which `heard` knows. On its thread.
#[expect(unsafe_code, reason = "the windows crate marks every Win32 call unsafe; this one is for the app's own window")]
fn place(widget: HWND) -> windows::core::Result<()> {
    // SAFETY: a window handle and numbers; one gone meanwhile only makes the call fail.
    unsafe { SetWindowPos(widget, Some(HWND_TOP), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE) }
}

/// What Windows tells a widget of, before it changes: tao first.
#[expect(unsafe_code, reason = "a window procedure, called by Windows with a message as the documentation has it")]
unsafe extern "system" fn heard(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM, _: usize, _: usize) -> LRESULT {
    if message == WM_NCDESTROY {
        note(window, false);
        // SAFETY: as `attach` set it, on the window's thread.
        let _ = unsafe { RemoveWindowSubclass(window, Some(heard), 0) };
    }
    // SAFETY: what Windows calls this with.
    let answer = unsafe { DefSubclassProc(window, message, wparam, lparam) };
    match message {
        PLACE => {
            if let Err(e) = place(window) {
                tracing::warn!("desktop widget not put back on the desktop: {e}");
            }
        }
        WM_WINDOWPOSCHANGING => {
            // SAFETY: what comes with this message, to be changed in place.
            let to = unsafe { &mut *(lparam.0 as *mut WINDOWPOS) };
            if to.flags.contains(SWP_NOZORDER) {
                return answer;
            }
            // Tao's word for one not over every window. The desktop itself may be over them.
            let under = to.hwndInsertAfter == HWND_BOTTOM;
            note(window, under);
            if under && let Some(desktop) = desktop() {
                // SAFETY: a window handle; one gone meanwhile only makes the call fail.
                match unsafe { GetWindow(desktop, GW_HWNDPREV) } {
                    Ok(over) if over == window => to.flags |= SWP_NOZORDER,
                    Ok(over) => to.hwndInsertAfter = over,
                    Err(_) => to.hwndInsertAfter = HWND_TOP,
                }
            }
        }
        // Tao sets it anew with every change to the window.
        WM_STYLECHANGING if wparam.0 as i32 == GWL_EXSTYLE.0 => {
            // SAFETY: what comes with this message, to be changed in place.
            let style = unsafe { &mut *(lparam.0 as *mut STYLESTRUCT) };
            style.styleNew = style.styleNew & !WS_EX_APPWINDOW.0 | WS_EX_TOOLWINDOW.0;
        }
        _ => {}
    }
    answer
}

fn note(widget: HWND, on_desktop: bool) {
    let mut all = ON_DESKTOP.lock().unwrap();
    all.retain(|w| *w != widget.0 as isize);
    if on_desktop {
        all.push(widget.0 as isize);
    }
}

/// Looks at the desktop as Explorer changes the order of the windows, for as long as the app runs.
#[expect(unsafe_code, reason = "the windows crate marks every Win32 call unsafe; these have Windows tell this thread")]
fn watch() {
    let mut told: Option<(u32, HWINEVENTHOOK)> = None;
    // SAFETY: a timer and hooks of this thread's own, with `reordered` there for as long as the app runs, and a message of its own.
    unsafe {
        SetTimer(None, 0, LOOK, None);
        loop {
            if let Some(explorer) = desktop().map(whose)
                && told.is_none_or(|(by, _)| by != explorer)
            {
                if let Some((_, gone)) = told {
                    let _ = UnhookWinEvent(gone);
                }
                let hook =
                    SetWinEventHook(EVENT_OBJECT_REORDER, EVENT_OBJECT_REORDER, None, Some(reordered), explorer, 0, WINEVENT_OUTOFCONTEXT);
                if hook.is_invalid() {
                    tracing::warn!("Windows won't tell of the desktop being shown: {}", windows::core::Error::from_thread());
                }
                told = Some((explorer, hook));
            }
            look();
            // Back with the timer; meanwhile it calls `reordered`.
            let _ = GetMessageW(&mut MSG::default(), None, 0, 0);
        }
    }
}

/// Explorer has changed the order of the windows, or of what is in one of its own.
#[expect(unsafe_code, reason = "called by Windows as the documentation has it; the one call takes nothing")]
unsafe extern "system" fn reordered(_: HWINEVENTHOOK, _: u32, parent: HWND, _: i32, _: i32, _: u32, _: u32) {
    // SAFETY: no arguments, no memory.
    if parent == unsafe { GetDesktopWindow() } {
        look();
    }
}

/// Puts the widgets back where they belong: those the desktop has gone over as it is shown; and those over a window, as all are once
/// the desktop goes back under the windows. Another program's widgets, tool windows as these are, may be under them.
#[expect(unsafe_code, reason = "the windows crate marks every Win32 call unsafe; this one messages the app's own window")]
fn look() {
    let Some(desktop) = desktop() else { return };
    let all = windows();
    let Some(at) = all.iter().position(|w| *w == desktop) else { return };
    let widgets = ON_DESKTOP.lock().unwrap().clone();
    let ours = |w: HWND| widgets.contains(&(w.0 as isize));
    let lowest = all[..at].iter().rposition(|w| !ours(*w) && !tool(*w) && visible(*w)).unwrap_or(0);
    // From the top: each goes right over the desktop, under the ones before it.
    for (_, widget) in all.iter().enumerate().filter(|(i, w)| (*i < lowest || *i > at) && ours(**w)) {
        // SAFETY: a window handle and numbers. One gone meanwhile only makes the call fail, and needs it no more.
        let _ = unsafe { PostMessageW(Some(*widget), PLACE, WPARAM(0), LPARAM(0)) };
    }
}

/// Explorer's window with the desktop's icons, under all others unless the desktop is shown: the shell's own, or one beside it in
/// older versions of Windows. None while Explorer isn't running.
#[expect(unsafe_code, reason = "the windows crate marks every Win32 call unsafe; these only find windows")]
fn desktop() -> Option<HWND> {
    // SAFETY: window handles and names; one gone meanwhile only makes the call fail.
    unsafe {
        let icons = |window: &HWND| FindWindowExW(Some(*window), None, w!("SHELLDLL_DefView"), None).is_ok();
        let beside = |last| FindWindowExW(None, last, w!("WorkerW"), None).ok();
        let shell = Some(GetShellWindow()).filter(|w| !w.is_invalid())?;
        if icons(&shell) {
            return Some(shell);
        }
        std::iter::successors(beside(None), |last| beside(Some(*last))).find(icons).or(Some(shell))
    }
}

/// Every window there is, from the top.
#[expect(unsafe_code, reason = "the windows crate marks every Win32 call unsafe; this one lists the windows")]
fn windows() -> Vec<HWND> {
    unsafe extern "system" fn add(window: HWND, all: LPARAM) -> BOOL {
        // SAFETY: the list below, which outlives the call this is made in.
        unsafe { &mut *(all.0 as *mut Vec<HWND>) }.push(window);
        TRUE
    }
    let mut all = Vec::new();
    // SAFETY: `add` with the list it takes.
    if let Err(e) = unsafe { EnumWindows(Some(add), LPARAM(&raw mut all as isize)) } {
        tracing::warn!("windows not listed: {e}");
    }
    all
}

/// The process a window is of; none, 0, once it is gone.
#[expect(unsafe_code, reason = "the windows crate marks every Win32 call unsafe; this one only asks of a window")]
fn whose(window: HWND) -> u32 {
    let mut process = 0;
    // SAFETY: a window handle and a number of our own to write to.
    unsafe { GetWindowThreadProcessId(window, Some(&mut process)) };
    process
}

#[expect(unsafe_code, reason = "the windows crate marks every Win32 call unsafe; this one only asks of a window")]
fn tool(window: HWND) -> bool {
    // SAFETY: a window handle.
    unsafe { GetWindowLongPtrW(window, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0 != 0 }
}

#[expect(unsafe_code, reason = "the windows crate marks every Win32 call unsafe; this one only asks of a window")]
fn visible(window: HWND) -> bool {
    // SAFETY: a window handle.
    unsafe { IsWindowVisible(window) }.as_bool()
}
