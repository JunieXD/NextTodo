//! The system's own accent, for the look to follow (docs/ui.md#跟随壁纸和系统): Windows', which it can take from the wallpaper, and macOS'. As
//! it is when a page asks, and again as it changes, for the widgets on the desktop too.

use tauri::{AppHandle, Emitter};

/// What every window's page listens to, with the colour.
const CHANGED: &str = "system-accent";

/// The colour, `#rrggbb`; none where it can't be read.
#[tauri::command]
pub fn system_accent() -> Option<String> {
    color().map(|[r, g, b]| format!("#{r:02x}{g:02x}{b:02x}"))
}

/// Tells the pages from now on.
pub fn follow(app: &AppHandle) {
    let app = app.clone();
    let tell = move || {
        if let Err(e) = app.emit(CHANGED, system_accent()) {
            tracing::warn!("system accent not told: {e}");
        }
    };
    #[cfg(windows)]
    {
        use windows::Foundation::TypedEventHandler;
        let changed = TypedEventHandler::new(move |_, _| {
            tell();
            Ok(())
        });
        if let Err(e) = SETTINGS.as_ref().map_err(Clone::clone).and_then(|s| s.ColorValuesChanged(&changed)) {
            tracing::warn!("system accent not followed: {e}");
        }
    }
    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::NSSystemColorsDidChangeNotification;
        use objc2_foundation::NSNotificationCenter;
        let changed = block2::RcBlock::new(move |_| tell());
        // SAFETY: the block holds only an AppHandle, which is Send; with no queue, it runs where AppKit posts it. The center keeps it.
        #[expect(unsafe_code, reason = "objc2-foundation marks it unsafe for a block that may not be Send")]
        unsafe {
            NSNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(
                Some(NSSystemColorsDidChangeNotification),
                None,
                None,
                &changed,
            );
        }
    }
}

/// What tells of its colours, and of their changes as long as it is there.
#[cfg(windows)]
static SETTINGS: std::sync::LazyLock<windows::core::Result<windows::UI::ViewManagement::UISettings>> =
    std::sync::LazyLock::new(windows::UI::ViewManagement::UISettings::new);

#[cfg(windows)]
fn color() -> Option<[u8; 3]> {
    use windows::UI::ViewManagement::UIColorType;
    let c = SETTINGS.as_ref().ok()?.GetColorValue(UIColorType::Accent).ok()?;
    Some([c.R, c.G, c.B])
}

#[cfg(target_os = "macos")]
fn color() -> Option<[u8; 3]> {
    use objc2_app_kit::{NSColor, NSColorSpace};
    let c = NSColor::controlAccentColor().colorUsingColorSpace(&NSColorSpace::sRGBColorSpace())?;
    Some([c.redComponent(), c.greenComponent(), c.blueComponent()].map(|part| (part * 255.0).round() as u8))
}
