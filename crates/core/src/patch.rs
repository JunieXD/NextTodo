//! What changed in the value a plugin keeps under a key, as JSON Patch (RFC 6902) says it, with `add`, `remove` and `replace` alone
//! (docs/design/plugins/data.md#只传改动). The web app makes and takes the same; `fixtures/patch.json` has both do so.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use ts_rs::TS;

/// One edit, of what is at `path`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
#[ts(export)]
pub enum Edit {
    Add {
        path: String,
        #[ts(type = "unknown")]
        value: Value,
    },
    Remove {
        path: String,
    },
    Replace {
        path: String,
        #[ts(type = "unknown")]
        value: Value,
    },
}

/// What makes `b` of `a`.
pub fn diff(a: &Value, b: &Value) -> Vec<Edit> {
    let mut edits = Vec::new();
    between(a, b, String::new(), &mut edits);
    edits
}

fn between(a: &Value, b: &Value, path: String, edits: &mut Vec<Edit>) {
    match (a, b) {
        (Value::Array(a), Value::Array(b)) => {
            // Alike at both ends, what differs is between: one put in or taken out moves the rest along.
            let head = a.iter().zip(b).take_while(|(x, y)| x == y).count();
            let tail = a[head..].iter().rev().zip(b[head..].iter().rev()).take_while(|(x, y)| x == y).count();
            let (from, to) = (a.len() - tail, b.len() - tail);
            let both = from.min(to);
            for i in head..both {
                between(&a[i], &b[i], format!("{path}/{i}"), edits);
            }
            edits.extend((both..from).rev().map(|i| Edit::Remove { path: format!("{path}/{i}") }));
            edits.extend((both..to).map(|i| Edit::Add { path: format!("{path}/{i}"), value: b[i].clone() }));
        }
        (Value::Object(a), Value::Object(b)) => {
            let at = |key: &str| format!("{path}/{}", key.replace('~', "~0").replace('/', "~1"));
            edits.extend(a.keys().filter(|key| !b.contains_key(*key)).map(|key| Edit::Remove { path: at(key) }));
            for (key, y) in b {
                match a.get(key) {
                    Some(x) => between(x, y, at(key), edits),
                    None => edits.push(Edit::Add { path: at(key), value: y.clone() }),
                }
            }
        }
        _ if a == b => {}
        _ => edits.push(Edit::Replace { path, value: b.clone() }),
    }
}

/// `value` with `edits` made; none where one is of something not there.
pub fn patched(mut value: Value, edits: &[Edit]) -> Option<Value> {
    for edit in edits {
        let (Edit::Add { path, .. } | Edit::Remove { path } | Edit::Replace { path, .. }) = edit;
        let Some((within, key)) = path.rsplit_once('/') else {
            value = match edit {
                Edit::Replace { path, value } if path.is_empty() => value.clone(),
                _ => return None,
            };
            continue;
        };
        match value.pointer_mut(within)? {
            Value::Array(items) => in_list(items, key.parse().ok()?, edit)?,
            Value::Object(items) => in_items(items, &key.replace("~1", "/").replace("~0", "~"), edit)?,
            _ => return None,
        }
    }
    Some(value)
}

fn in_list(items: &mut Vec<Value>, i: usize, edit: &Edit) -> Option<()> {
    match edit {
        Edit::Add { value, .. } if i <= items.len() => items.insert(i, value.clone()),
        Edit::Remove { .. } if i < items.len() => drop(items.remove(i)),
        Edit::Replace { value, .. } => *items.get_mut(i)? = value.clone(),
        _ => return None,
    }
    Some(())
}

fn in_items(items: &mut Map<String, Value>, key: &str, edit: &Edit) -> Option<()> {
    match edit {
        Edit::Add { value, .. } => drop(items.insert(key.to_owned(), value.clone())),
        Edit::Remove { .. } => drop(items.remove(key)?),
        Edit::Replace { value, .. } => *items.get_mut(key)? = value.clone(),
    }
    Some(())
}
