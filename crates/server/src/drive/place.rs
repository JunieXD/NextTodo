//! Which generation of the drive's folder is the one, and how a history goes on in another (docs/local/drive.md#换一代).

use std::collections::BTreeMap;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use nexttodo_core::tr;
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{Reached, Trouble};
use crate::crypto::DataKey;

/// Which generation is the one, written last as it is made.
pub(crate) const POINTER: &str = "nexttodo.json";
/// The layout of the folder this version of the app writes, and the newest it reads (docs/local.md#格式版本): 2 where it is encrypted,
/// which a version before that can't read.
const PLAIN: i64 = 1;
const ENCRYPTED: i64 = 2;

/// A generation, as `nexttodo.json` points to the one in use, and as the last commit of one says where its history goes on.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Place {
    pub id: String,
    /// Whether its files are encrypted (docs/local/drive.md#加密).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub encrypted: bool,
    /// Those its history was in before, the first one first.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub from: Vec<String>,
    /// What shows of each of those that was encrypted that whoever moved the history on had its key: `nexttodo.json` can be written by
    /// anyone the drive lets, a device's data is not to go wherever that says.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub proofs: BTreeMap<String, String>,
}

/// What a proof is of.
const PROOF: &str = "moved";

/// Just the format, read first: in a newer one, the rest may be anything.
#[derive(Serialize, Deserialize)]
struct Format {
    format: i64,
}

#[derive(Serialize)]
struct Pointing<'a> {
    format: i64,
    #[serde(flatten)]
    place: &'a Place,
}

impl Place {
    /// A history's first.
    pub(crate) fn first(id: String, encrypted: bool) -> Place {
        Place { id, encrypted, from: Vec::new(), proofs: BTreeMap::new() }
    }

    /// The next one of the history that is here, `reached`.
    pub(super) fn next(&self, reached: &Reached, encrypted: bool) -> Place {
        let mut next = Place { id: Uuid::now_v7().to_string(), encrypted, from: self.from.clone(), proofs: self.proofs.clone() };
        next.from.push(self.id.clone());
        next.proofs.extend(reached.key.as_ref().map(|key| (self.id.clone(), STANDARD.encode(key.seal(PROOF, b"")))));
        next
    }

    /// Whether the history of the generation `reached` went on here, or to here.
    pub(super) fn follows(&self, reached: &Reached) -> bool {
        let proved = |key: &DataKey| {
            let proof = self.proofs.get(&reached.generation).and_then(|proof| STANDARD.decode(proof).ok());
            proof.is_some_and(|proof| key.open(PROOF, &proof).is_some())
        };
        self.from.contains(&reached.generation) && reached.key.as_ref().is_none_or(proved)
    }

    /// What `nexttodo.json` says.
    pub(crate) fn read(bytes: &[u8]) -> Result<Place, Trouble> {
        let not_ours = |_| Trouble::Unreadable(tr!("网盘的文件夹中有非 NextTodo 写入的 nexttodo.json"));
        if serde_json::from_slice::<Format>(bytes).map_err(not_ours)?.format > ENCRYPTED {
            return Err(Trouble::NewerVersion);
        }
        serde_json::from_slice(bytes).map_err(not_ours)
    }

    /// `nexttodo.json` pointing to it.
    pub(crate) fn pointer(&self) -> Vec<u8> {
        let format = if self.encrypted { ENCRYPTED } else { PLAIN };
        serde_json::to_vec(&Pointing { format, place: self }).expect("plain data")
    }

    /// As `sync_state` has it.
    pub(super) fn json(&self) -> String {
        serde_json::to_string(self).expect("plain data")
    }

    /// Notes in `c`, all of whose generation is read in, that the history goes on there, for this device to follow.
    pub(super) fn note(&self, c: &Connection) -> rusqlite::Result<()> {
        c.execute("UPDATE sync_state SET moved = ?1", [self.json()]).map(drop)
    }

    /// Where this device is, where that is kept; and where the history was noted to go on, if it was.
    pub(super) fn kept(c: &Connection) -> rusqlite::Result<[Option<Place>; 2]> {
        let kept = c.query_row("SELECT place, moved FROM sync_state", [], |r| Ok([r.get(0)?, r.get(1)?])).optional()?;
        let read = |place: Option<String>| place.map(|p| serde_json::from_str(&p).expect("written by `json`"));
        Ok(kept.unwrap_or_default().map(read))
    }
}
