import { gunzipSync, gzipSync } from "node:zlib";
import { expect, test, vi } from "vitest";
import { PackedSocket } from "./packed";

class FakeSocket {
  static made: FakeSocket;
  onmessage!: (e: { data: string | ArrayBuffer }) => void;
  onclose!: (e: { code: number }) => void;
  closed = false;
  sent: (string | ArrayBuffer)[] = [];
  constructor(readonly url: string) {
    FakeSocket.made = this;
  }
  send(data: string | ArrayBuffer) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
}
vi.stubGlobal("WebSocket", FakeSocket);

function connected() {
  const page = new PackedSocket("ws://server/sync");
  const heard: string[] = [];
  page.onmessage = ({ data }) => void heard.push(data);
  page.onclose = ({ code }) => void heard.push(`closed ${code}`);
  return { page, heard, server: FakeSocket.made };
}

/** As an ArrayBuffer of its own, which a Buffer shares with others. */
const gzipped = (text: string) => new Uint8Array(gzipSync(text)).buffer;

test("long messages go gzipped to a server whose first answer did, in the order they were said", async () => {
  const { page, heard, server } = connected();
  const long = "长".repeat(5000);
  server.onmessage({ data: gzipped("first") });
  server.onmessage({ data: "second" });
  server.onmessage({ data: gzipped(long) });
  server.onclose({ code: 1006 });
  expect(heard).toEqual([]);
  await vi.waitFor(() => expect(heard).toEqual(["first", "second", long, "closed 1006"]));

  page.send(long);
  page.send("short");
  await vi.waitFor(() => expect(server.sent).toHaveLength(2));
  const [packed, short] = server.sent as [ArrayBuffer, string];
  expect([gunzipSync(packed).toString(), short]).toEqual([long, "short"]);
});

test("they go as they are to one that answers as before, at once", () => {
  const { page, heard, server } = connected();
  server.onmessage({ data: "first" });
  page.send("长".repeat(5000));
  expect([heard, server.sent]).toEqual([["first"], ["长".repeat(5000)]]);
});

test("a message that can't be read ends the connection, as one lost does, those after it not told", async () => {
  const { heard, server } = connected();
  server.onmessage({ data: new Uint8Array([1, 2, 3]).buffer });
  server.onmessage({ data: gzipped("the next") });
  await vi.waitFor(() => expect(server.closed).toBe(true));
  server.onclose({ code: 1005 });
  await vi.waitFor(() => expect(heard).toEqual(["closed 1005"]));
});

test("closed here, it tells of no message any more, one being unzipped neither", async () => {
  const { page, heard, server } = connected();
  server.onmessage({ data: gzipped("the last") });
  page.close();
  server.onclose({ code: 1005 });
  await vi.waitFor(() => expect(heard).toEqual(["closed 1005"]));
});
