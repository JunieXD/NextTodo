// When what the phone shows of the data, its reminders and widgets, is handed over.

import { expect, test, vi } from "vitest";
import { Board } from "../domain/board";
import { emptySnapshot } from "../domain/data";
import type { Session } from "../signed-in";

const page = Object.assign(new EventTarget(), { documentElement: {}, visibilityState: "visible" });
vi.stubGlobal("document", page);
vi.stubGlobal("addEventListener", () => {});

let handed = 0;
/** What the app has kept to send, how long it takes to say so, and what it was told of those the page took over, in turn with what it
 * was handed. */
let kept: { id: string; ops: [] }[] = [];
let late = 0;
const told: string[] = [];
vi.mock("../native", () => ({
  NextTodo: {
    updateCalendar: async () => {},
    setReminders: async () => void (handed++, told.push("handed")),
    takeChanges: async () => {
      await new Promise((done) => setTimeout(done, late));
      return { changes: JSON.stringify(kept) };
    },
    settleChanges: async ({ ids }: { ids: string[] }) => void told.push(...ids),
  },
}));
vi.mock(import("../api/http"), async (original) => ({ ...(await original()), app: "ios" as const }));
vi.mock("./widgets", () => ({ widgetFeed: () => async () => {} }));

const { watch } = await import("./watch");

/** Watches a session whose changes stand with the server as `standing` says: how to make one. */
function start(standing: () => string = () => "confirmed") {
  const heard = new Set<() => void>();
  const store = {
    getView: () => ({ board: new Board(emptySnapshot(), { today: "2026-11-20" }, "019a4b2c-0000-7000-8000-0000000000ee") }),
    since: 5,
    subscribe: (f: () => void) => (heard.add(f), () => void heard.delete(f)),
    adopt() {},
    standing,
  };
  watch({ store, user: { id: "u" } } as unknown as Session, { list: () => [], made: () => 0, on: () => () => {} }, async () => {}, () => {}, (e) => { throw e; });
  return () => heard.forEach((f) => f());
}

test("a change is handed over once it settles, but at once just after the app is left, which the system may soon freeze", async () => {
  vi.useFakeTimers();
  const turn = (to: "visible" | "hidden") => {
    page.visibilityState = to;
    page.dispatchEvent(new Event("visibilitychange"));
  };
  /** How many times it was handed over after `ms` more. */
  const after = async (ms: number) => {
    const before = handed;
    await vi.advanceTimersByTimeAsync(ms);
    return handed - before;
  };
  const change = start();
  await after(5000);

  change();
  change();
  expect([await after(1000), await after(2000)]).toEqual([0, 1]);
  // Left with one waiting to settle; and a plugin's card, written a moment after.
  change();
  turn("hidden");
  expect(await after(0)).toBe(1);
  await after(1500);
  change();
  change();
  expect(await after(0)).toBe(1);
  // Not frozen by then, it goes on as ever.
  await after(20_000);
  change();
  expect([await after(1000), await after(2000)]).toEqual([0, 1]);
  turn("visible");
  vi.useRealTimers();
});

test("the app hears that a change taken over from it is not to be sent again once the server has answered, before what goes by it, and once", async () => {
  vi.useFakeTimers();
  kept = [{ id: "ticked", ops: [] }];
  let standing = "waiting";
  const change = start(() => standing);
  await vi.advanceTimersByTimeAsync(5000);
  told.length = 0;
  change();
  await vi.advanceTimersByTimeAsync(5000);
  standing = "turned down";
  change();
  await vi.advanceTimersByTimeAsync(5000);
  change();
  await vi.advanceTimersByTimeAsync(5000);
  expect(told.join(" ")).toMatch(/^(handed )+ticked( handed)+$/);
  vi.useRealTimers();
});

test("the app hears of a change the server had answered before the page took it over, with nothing else changing", async () => {
  vi.useFakeTimers();
  [kept, late] = [[{ id: "ticked", ops: [] }], 10_000];
  start(() => "turned down");
  told.length = 0;
  await vi.advanceTimersByTimeAsync(30_000);
  expect(told.filter((t) => t !== "handed")).toEqual(["ticked"]);
  vi.useRealTimers();
});
