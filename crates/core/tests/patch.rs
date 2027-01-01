//! What changed in a value a plugin keeps, as `fixtures/patch.json` has it: the web app makes and takes the same. And of values at random,
//! that it makes the one of the other.

use nexttodo_core::patch::{Edit, diff, patched};
use serde::Deserialize;
use serde_json::{Map, Value, json};

#[derive(Deserialize)]
struct Case {
    name: String,
    before: Value,
    after: Value,
    patch: Vec<Edit>,
}

#[test]
fn a_patch_says_what_changed() {
    let cases: Vec<Case> = serde_json::from_str(include_str!("../../../fixtures/patch.json")).unwrap();
    for Case { name, before, after, patch } in cases {
        assert_eq!(diff(&before, &after), patch, "{name}");
        assert_eq!(patched(before, &patch), Some(after), "{name}");
    }
}

#[test]
fn one_of_what_is_not_there_is_turned_down() {
    let value = json!({ "a": [1, 2], "b": { "c": 1 } });
    for patch in [
        json!([{ "op": "replace", "path": "/a/2", "value": 3 }]),
        json!([{ "op": "add", "path": "/a/3", "value": 3 }]),
        json!([{ "op": "remove", "path": "/a/2" }]),
        json!([{ "op": "remove", "path": "/a/x" }]),
        json!([{ "op": "replace", "path": "/b/d", "value": 1 }]),
        json!([{ "op": "remove", "path": "/d" }]),
        json!([{ "op": "add", "path": "/d/e", "value": 1 }]),
        json!([{ "op": "add", "path": "/b/c/d", "value": 1 }]),
        json!([{ "op": "add", "path": "a", "value": 1 }]),
        json!([{ "op": "remove", "path": "" }]),
        json!([{ "op": "add", "path": "/d", "value": 1 }, { "op": "remove", "path": "/e" }]),
    ] {
        let edits: Vec<Edit> = serde_json::from_value(patch.clone()).unwrap();
        assert_eq!(patched(value.clone(), &edits), None, "{patch}");
    }
}

/// Values made by steps of a fixed sequence, alike enough to have much in common.
struct Any(u64);

impl Any {
    fn below(&mut self, n: usize) -> usize {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        usize::try_from((self.0 >> 33) % n as u64).unwrap()
    }

    fn key(&mut self) -> String {
        ["a", "b/c", "~", "~1", "", "0", "日"][self.below(7)].to_owned()
    }

    fn value(&mut self, depth: usize) -> Value {
        match self.below(if depth > 0 { 9 } else { 5 }) {
            0 => Value::Null,
            1 => json!(self.below(3)),
            2 => json!(format!("s{}", self.below(3))),
            3 => json!(self.below(2) == 1),
            4 => json!(self.below(4) as f64 / 2.0),
            5 | 6 => (0..self.below(5)).map(|_| self.value(depth - 1)).collect(),
            _ => Value::Object((0..self.below(4)).map(|_| (self.key(), self.value(depth - 1))).collect::<Map<_, _>>()),
        }
    }

    /// `v` with something in it changed.
    fn nudged(&mut self, v: &Value, depth: usize) -> Value {
        if depth == 0 || self.below(4) == 0 {
            return self.value(depth);
        }
        match v {
            Value::Array(items) if !items.is_empty() => {
                let (mut items, i) = (items.clone(), self.below(items.len()));
                match self.below(3) {
                    0 => items.insert(i, self.value(1)),
                    1 => drop(items.remove(i)),
                    _ => items[i] = self.nudged(&items[i], depth - 1),
                }
                items.into()
            }
            Value::Object(items) => {
                let (mut items, key) = (items.clone(), self.key());
                let was = items.remove(&key).unwrap_or_default();
                if self.below(3) > 0 {
                    items.insert(key, self.nudged(&was, depth - 1));
                }
                items.into()
            }
            _ => self.value(1),
        }
    }
}

#[test]
fn any_value_is_made_of_any_other_by_what_differs() {
    let mut any = Any(1);
    for _ in 0..20_000 {
        let before = any.value(3);
        let after = any.nudged(&before, 3);
        let patch = diff(&before, &after);
        assert_eq!(patch.is_empty(), before == after, "{before} to {after}");
        assert_eq!(patched(before.clone(), &patch).as_ref(), Some(&after), "{before} by {}", serde_json::to_string(&patch).unwrap());
    }
}
