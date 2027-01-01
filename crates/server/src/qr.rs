//! QR codes, for another device to scan.

use qrcode::{Color, QrCode};

/// The one of `text`: the rows of its modules, `1` for dark. None where that is too long for one.
pub(crate) fn rows(text: &str) -> Option<Vec<String>> {
    let code = QrCode::new(text).ok()?;
    let modules = code.to_colors();
    Some(modules.chunks(code.width()).map(|row| row.iter().map(|c| if *c == Color::Dark { '1' } else { '0' }).collect()).collect())
}
