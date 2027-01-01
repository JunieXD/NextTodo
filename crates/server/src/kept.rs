//! The small files an app keeps for itself, its settings and where its windows are: each written whole or not at all, and one that
//! can't be read set aside, rather than in the way for good.

use std::fs::{self, File};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde::de::DeserializeOwned;

/// Puts `bytes` in place of what `file` holds, once they are on the disk: renamed sooner, a file may after a power cut be as long as
/// it should be and blank.
pub fn put(file: &Path, bytes: impl AsRef<[u8]>) -> io::Result<()> {
    write(file, bytes.as_ref(), true)
}

pub fn put_json(file: &Path, value: &impl Serialize) -> io::Result<()> {
    put(file, serde_json::to_vec(value).expect("plain data"))
}

/// As `put`, but not waited for till on the disk: for what is written often, on the thread the windows are on, and can be done
/// without once.
pub fn put_soon(file: &Path, bytes: &[u8]) -> io::Result<()> {
    write(file, bytes, false)
}

fn write(file: &Path, bytes: &[u8], sync: bool) -> io::Result<()> {
    let part = beside(file, "part");
    fs::create_dir_all(file.parent().expect("in a directory"))?;
    let mut out = File::create(&part)?;
    out.write_all(bytes)?;
    if sync {
        out.sync_all()?;
    }
    drop(out);
    fs::rename(&part, file)
}

/// What `file` holds. None without one, or once it can't be made out: it is set aside then, to start over with none, as reading it
/// would fail each time, and with it all that changes it.
pub fn json<T: DeserializeOwned>(file: &Path) -> io::Result<Option<T>> {
    let bytes = match fs::read(file) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e),
    };
    match serde_json::from_slice(&bytes) {
        Ok(value) => Ok(Some(value)),
        Err(e) => {
            tracing::warn!("{} can't be made out, set aside: {e}", file.display());
            fs::rename(file, beside(file, "broken"))?;
            Ok(None)
        }
    }
}

/// `window.json.part` beside `window.json`.
fn beside(file: &Path, ending: &str) -> PathBuf {
    let mut name = file.as_os_str().to_owned();
    name.push(".");
    name.push(ending);
    name.into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_that_cant_be_made_out_is_set_aside_and_starts_over() {
        let dir = std::env::temp_dir().join(format!("nexttodo-kept-{}", uuid::Uuid::now_v7()));
        let file = dir.join("made/settings.json");
        assert_eq!(json::<Vec<u8>>(&file).unwrap(), None);
        put_json(&file, &[1, 2]).unwrap();
        assert_eq!(json(&file).unwrap(), Some(vec![1, 2]));
        // As a power cut leaves it.
        fs::write(&file, [0; 5]).unwrap();
        assert_eq!(json::<Vec<u8>>(&file).unwrap(), None);
        assert_eq!(fs::read(dir.join("made/settings.json.broken")).unwrap(), [0; 5]);
        put_json(&file, &[3]).unwrap();
        assert_eq!(json(&file).unwrap(), Some(vec![3]));
        assert!(!dir.join("made/settings.json.part").exists());
        fs::remove_dir_all(dir).unwrap();
    }
}
