//! Pairing another device with the desktop in local mode (docs/local/lan.md#配对): one code at a time,
//! made on the desktop and kept in memory, to sign in with once.

use std::sync::{Mutex, PoisonError};

use crate::auth;

/// How long a code lasts, and how many wrong ones it takes.
const VALID_MS: i64 = 10 * 60_000;
const TRIES: u32 = 5;

#[derive(Default)]
pub struct Pairing(Mutex<Option<Code>>);

struct Code {
    code: String,
    until: i64,
    wrong: u32,
}

impl Pairing {
    /// A new code as of `now`, in place of the one before.
    pub fn code(&self, now: i64) -> (String, i64) {
        let code = auth::digits();
        let until = now + VALID_MS;
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(Code { code: code.clone(), until, wrong: 0 });
        (code, until)
    }

    /// Whether `given` is the code, still good at `now`, which it uses up; wrong too often, none is.
    pub(crate) fn redeem(&self, given: &str, now: i64) -> bool {
        let mut held = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        // Gone for good once it is over, should the clock be put back.
        if held.as_ref().is_some_and(|c| c.until <= now) {
            *held = None;
        }
        let Some(code) = held.as_mut() else { return false };
        if auth::typed_code(given) == code.code {
            *held = None;
            return true;
        }
        code.wrong += 1;
        if code.wrong >= TRIES {
            *held = None;
        }
        false
    }
}
