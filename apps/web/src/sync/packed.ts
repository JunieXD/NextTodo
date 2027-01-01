// The WebSocket to a server over a network, whose long messages go gzipped, both ways, where the browser can and the server does
// (docs/api.md#同步协议). In as few bytes, they come sooner over a slow line.

/** From how long on a message goes gzipped, in characters: a shorter one gains little. */
const LONG = 2048;

/** Whether the browser can: Safari from 16.4 on. */
export const gzips = typeof CompressionStream === "function" && typeof DecompressionStream === "function";

const through = (data: string | ArrayBuffer, by: CompressionStream | DecompressionStream) => new Response(new Blob([data]).stream().pipeThrough(by));

/** Each done once those before are, and at once where none is under way. */
function inTurn() {
  let last: Promise<void> | undefined;
  return (f: () => void | Promise<void>) => {
    const done = last ? last.then(f) : f();
    if (!done) return;
    const now = done.finally(() => {
      if (last === now) last = undefined;
    });
    last = now;
  };
}

/** What `Socket` uses of a WebSocket. */
export class PackedSocket {
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  private readonly ws: WebSocket;
  /** Whether the server takes them so: its first answer comes gzipped, however short. */
  private packing: boolean | undefined;
  private readonly hear = inTurn();
  private readonly say = inTurn();

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.binaryType = "arraybuffer";
    this.ws.onopen = () => this.onopen?.();
    this.ws.onmessage = ({ data }: { data: string | ArrayBuffer }) => {
      this.packing ??= typeof data !== "string";
      this.hear(() => {
        if (typeof data === "string") return void this.onmessage?.({ data });
        return through(data, new DecompressionStream("gzip"))
          .text()
          .then(
            (text) => this.onmessage?.({ data: text }),
            // Broken on the way: as lost, for the next connection to have it.
            () => this.close(),
          );
      });
    };
    this.ws.onclose = (e) => this.hear(() => void this.onclose?.(e));
  }

  send(text: string) {
    this.say(() => {
      if (!this.packing || text.length < LONG) return this.ws.send(text);
      return through(text, new CompressionStream("gzip"))
        .arrayBuffer()
        .then((packed) => this.ws.send(packed));
    });
  }

  /** What the server said before it ends comes no more, as with a WebSocket: nor what is being unzipped. */
  close() {
    this.onmessage = null;
    this.ws.close();
  }
}
