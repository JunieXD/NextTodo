//! Encrypting what is kept with others, on a drive say: with a random key, which may be there too, wrapped by what the user alone knows.

use argon2::{Algorithm, Argon2, Params, Version};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use chacha20poly1305::aead::{Aead, AeadInOut, Generate, KeyInit, Payload};
use chacha20poly1305::{Key, XChaCha20Poly1305, XNonce};
use serde::{Deserialize, Serialize};

use crate::auth::{random_string, typed_code};

const NONCE: usize = 24;
const TAG: usize = 16;

/// A key: 32 bytes, in base64 where it is kept.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub(crate) struct DataKey([u8; 32]);

impl DataKey {
    pub(crate) fn random() -> DataKey {
        DataKey(Key::generate().into())
    }

    pub(crate) fn from_bytes(bytes: &[u8]) -> Option<DataKey> {
        Some(DataKey(bytes.try_into().ok()?))
    }

    /// `plain` encrypted as `what`, which it opens as alone: a random nonce, then the ciphertext. In one copy: a server's database is large.
    pub(crate) fn seal(&self, what: &str, plain: &[u8]) -> Vec<u8> {
        let nonce = XNonce::generate();
        let mut sealed = Vec::with_capacity(NONCE + plain.len() + TAG);
        sealed.extend_from_slice(&nonce);
        sealed.extend_from_slice(plain);
        let encrypted = self.cipher().encrypt_inout_detached(&nonce, what.as_bytes(), (&mut sealed[NONCE..]).into());
        sealed.extend_from_slice(&encrypted.expect("encrypting in memory succeeds"));
        sealed
    }

    /// What `seal` gave as `what`; nothing when it was sealed with another key or as something else, or was changed since.
    pub(crate) fn open(&self, what: &str, sealed: &[u8]) -> Option<Vec<u8>> {
        let (nonce, sealed) = sealed.split_at_checked(NONCE)?;
        self.cipher().decrypt(&XNonce::try_from(nonce).ok()?, Payload { msg: sealed, aad: what.as_bytes() }).ok()
    }

    fn cipher(&self) -> XChaCha20Poly1305 {
        XChaCha20Poly1305::new(&self.0.into())
    }
}

/// Not in a log.
impl std::fmt::Debug for DataKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("DataKey")
    }
}

impl From<DataKey> for String {
    fn from(key: DataKey) -> String {
        STANDARD.encode(key.0)
    }
}

impl TryFrom<String> for DataKey {
    type Error = &'static str;

    fn try_from(s: String) -> Result<Self, Self::Error> {
        STANDARD.decode(s).ok().and_then(|bytes| DataKey::from_bytes(&bytes)).ok_or("not 32 bytes in base64")
    }
}

/// How many characters a recovery code has: as the page makes them for the privacy lock too, of 30 letters and digits.
pub(crate) const CODE: usize = 16;

/// What a key is wrapped by.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum By {
    Password,
    Recovery,
}

/// A key as others may keep it: only what it is wrapped by opens it.
#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct Wrapped {
    pub by: By,
    /// Argon2id's: how much memory it takes, in KiB, in how many passes, and the salt.
    memory: u32,
    passes: u32,
    salt: String,
    key: String,
}

/// As RFC 9106 has it for where memory is short: 80 ms on a Mac with an M4, a phone takes a few times that. The least in a development build, as
/// for the passwords of accounts (auth.rs).
const COST: (u32, u32) = if cfg!(debug_assertions) { (Params::MIN_M_COST, Params::MIN_T_COST) } else { (64 * 1024, 3) };
/// The most that is taken on the word of whoever keeps the key.
const MOST: (u32, u32) = (1024 * 1024, 64);

const WRAPPED: &str = "key";

impl Wrapped {
    pub(crate) fn new(key: &DataKey, by: By, secret: &str) -> Wrapped {
        let mut wrapped = Wrapped { by, memory: COST.0, passes: COST.1, salt: random_string(22), key: String::new() };
        wrapped.key = STANDARD.encode(wrapped.wrapping(secret).expect("a cost Argon2 takes").seal(WRAPPED, &key.0));
        wrapped
    }

    /// The key, if `secret` is what it is wrapped by.
    pub(crate) fn open(&self, secret: &str) -> Option<DataKey> {
        DataKey::from_bytes(&self.wrapping(secret)?.open(WRAPPED, &STANDARD.decode(&self.key).ok()?)?)
    }

    /// The key as one of `wrapped` has it that `secret` opens: the password, or the recovery code however it was typed.
    pub(crate) fn any(wrapped: impl IntoIterator<Item = Wrapped>, secret: &str) -> Option<DataKey> {
        let code = typed_code(secret);
        wrapped.into_iter().find_map(|w| match w.by {
            By::Password => w.open(secret),
            By::Recovery if code.len() == CODE => w.open(&code),
            By::Recovery => None,
        })
    }

    fn wrapping(&self, secret: &str) -> Option<DataKey> {
        if self.memory > MOST.0 || self.passes > MOST.1 {
            return None;
        }
        let argon = Argon2::new(Algorithm::Argon2id, Version::V0x13, Params::new(self.memory, self.passes, 1, None).ok()?);
        let mut key = [0; 32];
        argon.hash_password_into(secret.as_bytes(), self.salt.as_bytes(), &mut key).ok()?;
        Some(DataKey(key))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_is_sealed_opens_with_its_key_as_what_it_was_alone_and_whole() {
        let key = DataKey::random();
        let mut sealed = key.seal("g/log/1.json", b"a");
        assert_ne!(sealed, key.seal("g/log/1.json", b"a"), "a new nonce each time");
        assert_eq!(key.open("g/log/1.json", &sealed).unwrap(), b"a");
        assert_eq!(key.open("g/log/2.json", &sealed), None);
        assert_eq!(DataKey::random().open("g/log/1.json", &sealed), None);
        assert_eq!(key.open("g/log/1.json", &sealed[..sealed.len() - 1]), None);
        sealed[NONCE] ^= 1;
        assert_eq!(key.open("g/log/1.json", &sealed), None);
        assert_eq!(key.open("g/log/1.json", b""), None);
    }

    #[test]
    fn a_wrapped_key_opens_with_what_wraps_it_alone_and_takes_no_more_than_so_much() {
        let key = DataKey::random();
        let kept = serde_json::to_string(&Wrapped::new(&key, By::Password, "correct horse")).unwrap();
        let mut wrapped: Wrapped = serde_json::from_str(&kept).unwrap();
        assert_eq!(wrapped.open("correct horse"), Some(key));
        assert_eq!(wrapped.open("correct horsf"), None);
        wrapped.memory = u32::MAX;
        assert_eq!(wrapped.open("correct horse"), None);
    }
}
