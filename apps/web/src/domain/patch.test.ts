import { expect, test } from "vitest";
import cases from "../../../../fixtures/patch.json";
import type { Edit } from "../api/types/Edit";
import { diff, patched } from "./patch";

test.each(cases)("$name", ({ before, after, patch }) => {
  const was = JSON.stringify(before);
  expect(diff(before, after)).toEqual(patch);
  expect(patched(before, patch as Edit[])).toEqual(after);
  expect(JSON.stringify(before), "as it was").toBe(was);
});

test("a key named as an object's own parts are is one like any other", () => {
  const [before, after] = [JSON.parse('{"a":1}'), JSON.parse('{"__proto__":{"b":2}}')];
  expect(JSON.stringify(patched(before, diff(before, after)))).toBe('{"__proto__":{"b":2}}');
});
