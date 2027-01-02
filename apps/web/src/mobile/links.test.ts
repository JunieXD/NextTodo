// The folders' files the phone app is opened with: each asked about until the user has answered, though the app starts again meanwhile, as
// it does to enter local mode (docs/design/folder-file.md#直接打开文件).

import "fake-indexeddb/auto";
import { openDB } from "idb";
import { expect, test, vi } from "vitest";

/** What the page listens for, told as the app is opened at an address. */
let openedAt: (e: { url: string }) => void;
/** What is at each address; the app keeps the last asked for in one place, for the page to fetch. */
const files = new Map([["file:///a.nexttodo", "甲"], ["file:///b.nexttodo", "乙"]]);
let inCache = "";

vi.mock("../native", () => ({
  NextTodo: {
    openedFile: async ({ url }: { url: string }) => {
      if (!files.has(url)) throw new Error("gone");
      inCache = files.get(url)!;
      return { path: "/cache/opened.nexttodo", name: url.split("/").at(-1)! };
    },
    addListener: async () => {},
    setSteps: async () => {},
  },
}));
vi.mock("../capacitor", () => ({
  App: { addListener: async (name: string, f: typeof openedAt) => void (name === "appUrlOpen" && (openedAt = f)) },
  convertFileSrc: (path: string) => path,
  webFetch: async () => new Response(inCache),
}));
vi.mock("../api/http", () => ({ app: "ios", beside: false, inCard: false }));
vi.mock("../plugins/auth", () => ({}));
vi.mock("../server-update", () => ({}));
vi.mock("./session", () => ({}));

/** The app starts: what its page has waiting. */
async function start() {
  vi.resetModules();
  await (await import("./links")).listen();
  return import("../offered-folders");
}

/** How many it asks about as it starts again. */
const kept = async () => (await openDB("nexttodo-opened", 1)).count("files");

test("files opened one right after another are each asked about, again once the app has started again, until answered", async () => {
  let page = await start();
  openedAt({ url: "file:///a.nexttodo" });
  openedAt({ url: "file:///b.nexttodo" });
  const first = async () => {
    const file = await vi.waitFor(() => page.firstOffered() ?? Promise.reject(new Error("none yet")));
    return [file.name, await (await file.read()).text()];
  };
  expect(await first()).toEqual(["a.nexttodo", "甲"]);
  page = await start();
  expect(await first()).toEqual(["a.nexttodo", "甲"]);
  page.over(page.firstOffered()!);
  expect(await first()).toEqual(["b.nexttodo", "乙"]);
  page = await start();
  expect(await first()).toEqual(["b.nexttodo", "乙"]);
  page.over(page.firstOffered()!);
  expect(page.firstOffered()).toBeUndefined();
  await vi.waitFor(async () => expect(await kept()).toBe(0));
});

test("one that can't be read is offered all the same, for the page to say why, once", async () => {
  const page = await start();
  openedAt({ url: "file:///gone.nexttodo" });
  const file = await vi.waitFor(() => page.firstOffered() ?? Promise.reject(new Error("none yet")));
  await expect(file.read()).rejects.toThrow("gone");
  expect(await kept()).toBe(0);
});

test("while one is imported nothing is asked, and it again where that was cut short", async () => {
  const page = await start();
  openedAt({ url: "file:///a.nexttodo" });
  openedAt({ url: "file:///b.nexttodo" });
  const named = (name: string) => vi.waitFor(() => (page.firstOffered()?.name === name ? page.firstOffered()! : Promise.reject(new Error("not yet"))));
  let end: (done: boolean) => void = () => {};
  const add = () => new Promise<boolean>((ok) => (end = ok));
  const a = await named("a.nexttodo");
  const first = page.take(a, add);
  expect(page.firstOffered()).toBeUndefined();
  end(false);
  await first;
  expect([page.firstOffered(), await kept()]).toEqual([a, 2]);
  const second = page.take(a, add);
  end(true);
  await second;
  page.over(await named("b.nexttodo"));
  await vi.waitFor(async () => expect(await kept()).toBe(0));
});

test("those left that can't be read don't keep the ones opened after from being asked about", async () => {
  vi.spyOn(indexedDB, "open").mockImplementationOnce(() => {
    throw new Error("broken");
  });
  const page = await start();
  openedAt({ url: "file:///a.nexttodo" });
  const first = () => vi.waitFor(() => page.firstOffered() ?? Promise.reject(new Error("none yet")));
  const left = await first();
  await expect(left.read()).rejects.toThrow("broken");
  page.over(left);
  const opened = await first();
  expect(opened.name).toBe("a.nexttodo");
  page.over(opened);
});
