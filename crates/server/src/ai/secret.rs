//! Keeping users' API keys encrypted in the database, with the server's own key from
//! `NEXTTODO_SECRET_KEY`, which is never stored with the data: a copy of the database alone does not
//! give them away.

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use nexttodo_core::tr;

use crate::crypto::DataKey;

pub struct SecretKey(DataKey);

impl SecretKey {
    /// From 32 bytes in base64, as `openssl rand -base64 32` gives them.
    pub fn from_base64(s: &str) -> anyhow::Result<SecretKey> {
        let bytes = STANDARD.decode(s.trim()).map_err(|_| anyhow::anyhow!(tr!("NEXTTODO_SECRET_KEY 不是 base64")))?;
        DataKey::from_bytes(&bytes).map(SecretKey).ok_or_else(|| anyhow::anyhow!(tr!("NEXTTODO_SECRET_KEY 须为 32 字节")))
    }

    /// `secret` encrypted for `user`: it does not open as anyone else's.
    pub fn seal(&self, user: &str, secret: &str) -> Vec<u8> {
        self.0.seal(user, secret.as_bytes())
    }

    /// What `seal` gave for `user`; nothing when it was sealed with another key or for someone else.
    pub fn open(&self, user: &str, sealed: &[u8]) -> Option<String> {
        String::from_utf8(self.0.open(user, sealed)?).ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: &str = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=";

    #[test]
    fn seals_for_one_user() {
        let key = SecretKey::from_base64(KEY).unwrap();
        let sealed = key.seal("alice", "sk-123");
        assert_ne!(sealed, key.seal("alice", "sk-123"), "a new nonce each time");
        assert_eq!(key.open("alice", &sealed).as_deref(), Some("sk-123"));
        assert_eq!(key.open("bob", &sealed), None);
        let other = SecretKey::from_base64(&STANDARD.encode([7u8; 32])).unwrap();
        assert_eq!(other.open("alice", &sealed), None);
        assert!(SecretKey::from_base64("AAEC").is_err());
    }
}
