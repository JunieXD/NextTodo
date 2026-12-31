//! Where a window is and how large, kept for the next start: the main window's and the desktop widgets'
//! (docs/desktop.md#窗口和图标, #桌面小组件).

use std::collections::HashMap;
use std::sync::mpsc::{self, Sender};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, LogicalPosition, WebviewWindow, Window};

/// How far below the top of a window the row it is moved by is.
const GRIP: f64 = 22.0;

/// How long the windows stay put before where they are is kept: sooner than the app can be quit after one was moved.
const SETTLE: Duration = Duration::from_millis(300);

/// Logical pixels at the scale of the screen it was on: on Windows the scale gives back its pixels.
#[derive(Clone, Copy, Serialize, Deserialize)]
pub struct Frame {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub scale: f64,
}

/// None once it has closed.
pub fn frame_of(window: &Window) -> Option<Frame> {
    let (at, size, scale) = (window.outer_position().ok()?, window.inner_size().ok()?, window.scale_factor().ok()?);
    let (at, size) = (at.to_logical::<f64>(scale), size.to_logical::<f64>(scale));
    Some(Frame { x: at.x, y: at.y, width: size.width, height: size.height, scale })
}

/// Takes what is to be kept of a window, by its label, each time it moves, and has `keep` keep the last of each once none has moved
/// for `SETTLE`, on a thread of its own: a drag moves a window many times.
pub fn settled<T: Send + 'static>(keep: impl Fn(&str, T) + Send + 'static) -> Sender<(String, T)> {
    let (tell, told) = mpsc::channel::<(String, T)>();
    std::thread::spawn(move || {
        while let Ok(first) = told.recv() {
            let mut last = HashMap::from([first]);
            while let Ok(later) = told.recv_timeout(SETTLE) {
                last.extend([later]);
            }
            for (label, moved) in last {
                keep(&label, moved);
            }
        }
    });
    tell
}

/// Moves it to `frame` and makes it that size: in pixels at the frame's scale on Windows, where the
/// screens have pixels in common, moved first, as Windows scales one moved onto a screen of another
/// scale; in points on macOS, sized first, as macOS keeps the bottom left corner of one sized.
pub fn set_frame(window: &WebviewWindow, Frame { x, y, width, height, scale }: Frame) -> tauri::Result<()> {
    if cfg!(target_os = "macos") {
        window.set_size(tauri::LogicalSize::new(width, height))?;
        window.set_position(LogicalPosition::new(x, y))
    } else {
        window.set_position(LogicalPosition::new(x, y).to_physical::<i32>(scale))?;
        window.set_size(tauri::LogicalSize::new(width, height).to_physical::<u32>(scale))
    }
}

/// Whether the middle of its top row, where it is moved by, is on a screen at the scale it was on.
/// When tao lists no screens, as on some macOS versions (see panel.rs), where it was.
pub fn on_screen(app: &AppHandle, frame: &Frame) -> bool {
    let at = LogicalPosition::new(frame.x + frame.width / 2.0, frame.y + GRIP).to_physical::<f64>(frame.scale);
    let screens = app.available_monitors().unwrap_or_default();
    screens.is_empty()
        || screens.iter().any(|s| {
            let (corner, size) = (s.position().cast::<f64>(), s.size().cast::<f64>());
            s.scale_factor() == frame.scale
                && (corner.x..corner.x + size.width).contains(&at.x)
                && (corner.y..corner.y + size.height).contains(&at.y)
        })
}
