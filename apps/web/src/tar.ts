// The tars NextTodo writes: backups (docs/local/backup.md#备份) and folders' files (docs/design/folder-file.md#文件格式), plain files
// one after another, each named in full.

const BLOCK = 512;

/** The files in the tar `tar`, each with its name; null when it isn't one, whole and of plain files alone: no links, directories,
 * long names or name prefixes. */
export async function readTar(tar: Blob): Promise<[string, Blob][] | null> {
  const files: [string, Blob][] = [];
  for (let at = 0; at < tar.size; ) {
    if (at + BLOCK > tar.size) return null;
    const header = new Uint8Array(await tar.slice(at, at + BLOCK).arrayBuffer());
    // The end: blocks of zeros.
    if (header.every((b) => b === 0)) break;
    const field = (from: number, to: number) => new TextDecoder().decode(header.subarray(from, to)).split("\0")[0];
    const octal = (from: number, to: number) => (/^[0-7]+$/.test(field(from, to).trim()) ? parseInt(field(from, to).trim(), 8) : NaN);
    const size = octal(124, 136);
    const end = at + BLOCK + Math.ceil(size / BLOCK) * BLOCK;
    const plain = (header[156] === 0 || header[156] === 0x30) && !(field(257, 263) === "ustar" && field(345, 500));
    if (octal(148, 156) !== sum(header) || !plain || !(end <= tar.size)) return null;
    files.push([field(0, 100), tar.slice(at + BLOCK, at + BLOCK + size)]);
    at = end;
  }
  return files;
}

/** A tar of `files`, each with its name, of at most 100 bytes. */
export function writeTar(files: [string, Blob][]): Blob {
  const parts = files.flatMap(([name, file]) => [header(name, file.size), file, new Uint8Array(-file.size & (BLOCK - 1))]);
  return new Blob([...parts, new Uint8Array(2 * BLOCK)]);
}

function header(name: string, size: number) {
  const block = new Uint8Array(BLOCK);
  const put = (at: number, text: string) => block.set(new TextEncoder().encode(text), at);
  put(0, name);
  put(100, "0000644\0");
  put(108, "0000000\0");
  put(116, "0000000\0");
  put(124, `${size.toString(8).padStart(11, "0")}\0`);
  put(136, "00000000000\0");
  put(156, "0");
  put(257, "ustar\0" + "00");
  put(148, `${sum(block).toString(8).padStart(6, "0")}\0 `);
  return block;
}

/** A header's checksum: of all its bytes, its own counted as spaces. */
const sum = (header: Uint8Array) => header.reduce((n, b, i) => n + (i >= 148 && i < 156 ? 32 : b), 0);
