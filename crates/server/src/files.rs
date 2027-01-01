//! Attachments' files (docs/design/attachments.md), each kept by its attachment's id: on disk
//! (disk.rs), and in the browser in a database of their own (browser.rs). Nothing else reads, writes or
//! deletes them: keeping them elsewhere, such as in S3, changes only this module. Syncing through a
//! drive, a file not here yet is fetched from it as it is read (docs/local/drive.md#附件).

use std::io;

use nexttodo_core::model::FileId;

#[cfg(target_family = "wasm")]
mod browser;
#[cfg(not(target_family = "wasm"))]
mod disk;

#[cfg(target_family = "wasm")]
pub use browser::{Files, Part};
#[cfg(not(target_family = "wasm"))]
pub use disk::{Files, Part};

/// Where the files are, beside the database.
pub const DIR: &str = "files";

impl Files {
    /// Those of `ids` whose files are here.
    pub(crate) fn those_here(&self, ids: impl IntoIterator<Item = FileId>) -> io::Result<Vec<FileId>> {
        ids.into_iter().filter_map(|id| self.is_here(id).map(|here| here.then_some(id)).transpose()).collect()
    }
}

/// Where files not here yet are kept.
pub trait Origin: Send + Sync {
    /// `id`'s file, none when there is none.
    fn fetch(&self, id: FileId) -> io::Result<Option<Vec<u8>>>;
}

/// The origin has no such file: the device it was added on has it still on its way there, say (docs/local/drive.md#附件).
#[derive(Debug)]
pub struct NotThere;

impl std::fmt::Display for NotThere {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("the file is not in the drive")
    }
}

impl std::error::Error for NotThere {}

/// Why a file was not received.
#[derive(Debug)]
pub enum ReceiveError {
    /// More than `MAX_FILE_SIZE` bytes.
    TooLarge,
    /// The body broke off: the client went away, say.
    Body(axum::Error),
    Io(io::Error),
}

impl From<io::Error> for ReceiveError {
    fn from(e: io::Error) -> Self {
        ReceiveError::Io(e)
    }
}
