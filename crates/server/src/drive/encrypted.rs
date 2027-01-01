//! A drive whose files are encrypted on their way there (docs/local/drive.md#加密).

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;

use nexttodo_core::tr;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::remote::{Created, Failed, Remote};
use crate::crypto::{By, DataKey, Wrapped};

/// The folder the key is in, wrapped (`crypto::Wrapped`), in the folder of what is encrypted with it.
pub(crate) const KEYS: &str = "keys";

/// A key, and how the drive is to have it: wrapped by the password and by the recovery code, each in a file of `KEYS`, here by their names.
#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct Keyring {
    pub key: DataKey,
    wrapped: BTreeMap<String, Wrapped>,
}

impl Keyring {
    /// Of a new key, wrapped by each of `secrets`.
    pub(crate) fn new(secrets: impl IntoIterator<Item = (By, String)>) -> Keyring {
        let mut ring = Keyring { key: DataKey::random(), wrapped: BTreeMap::new() };
        ring.wrap(secrets);
        ring
    }

    /// Wraps it by each of `secrets`, in place of the one of its kind before.
    pub(crate) fn wrap(&mut self, secrets: impl IntoIterator<Item = (By, String)>) {
        for (by, secret) in secrets {
            self.wrapped.retain(|_, w| w.by != by);
            self.wrapped.insert(format!("{}.json", Uuid::now_v7()), Wrapped::new(&self.key, by, &secret));
        }
    }

    pub(crate) fn has(&self, name: &str) -> bool {
        self.wrapped.contains_key(name)
    }

    /// Has folder `root` of the drive, which ends in `/` or is the drive's own, keep it as it is wrapped here, and no other way.
    pub(crate) fn put(&self, r: &dyn Remote, root: &str) -> Result<(), Failed> {
        let dir = format!("{root}{KEYS}");
        r.mkdir(&dir)?;
        self.wrapped.iter().try_for_each(|(name, wrapped)| keep(r, &format!("{dir}/{name}"), wrapped))?;
        r.list(&dir)?.iter().filter(|name| !self.has(name)).try_for_each(|name| r.delete(&format!("{dir}/{name}")))
    }
}

/// Has the drive keep `wrapped` at `path`, and sees that it does: with the key gone, all that is encrypted with it is.
pub(super) fn keep(r: &dyn Remote, path: &str, wrapped: &Wrapped) -> Result<(), Failed> {
    let body = serde_json::to_vec(wrapped).expect("plain data");
    let kept = || Ok(r.get(path)?.is_some_and(|there| there == body));
    if kept()? {
        return Ok(());
    }
    r.replace(path, &body)?;
    if kept()? { Ok(()) } else { Err(Failed::Unsent(tr!("网盘未能保存密钥文件"))) }
}

/// The drive with what is in folder `root`, which ends in `/`, encrypted with `key`, but for the keys there: each file as what is at its
/// path.
pub(crate) struct Encrypted {
    pub inner: Arc<dyn Remote>,
    pub root: String,
    pub key: DataKey,
}

impl Encrypted {
    fn seals(&self, path: &str) -> bool {
        path.strip_prefix(&self.root).is_some_and(|p| !p.starts_with(KEYS))
    }

    fn sealed(&self, path: &str, body: &[u8]) -> Option<Vec<u8>> {
        self.seals(path).then(|| self.key.seal(path, body))
    }
}

impl Remote for Encrypted {
    /// One that doesn't open reads as empty, as one cut short does: no commit, snapshot or attachment is.
    fn get(&self, path: &str) -> Result<Option<Vec<u8>>, Failed> {
        let there = self.inner.get(path)?;
        Ok(if self.seals(path) { there.map(|sealed| self.key.open(path, &sealed).unwrap_or_default()) } else { there })
    }

    fn create(&self, path: &str, body: &[u8]) -> Result<Created, Failed> {
        self.inner.create(path, self.sealed(path, body).as_deref().unwrap_or(body))
    }

    fn replace(&self, path: &str, body: &[u8]) -> Result<(), Failed> {
        self.inner.replace(path, self.sealed(path, body).as_deref().unwrap_or(body))
    }

    fn delete(&self, path: &str) -> Result<(), Failed> {
        self.inner.delete(path)
    }

    fn clear(&self, dir: &str) -> Result<(), Failed> {
        self.inner.clear(dir)
    }

    fn list(&self, dir: &str) -> Result<Vec<String>, Failed> {
        self.inner.list(dir)
    }

    fn mkdir(&self, dir: &str) -> Result<(), Failed> {
        self.inner.mkdir(dir)
    }

    fn renew(&self) {
        self.inner.renew();
    }

    fn often(&self) -> Duration {
        self.inner.often()
    }

    fn between_files(&self) -> Duration {
        self.inner.between_files()
    }
}
