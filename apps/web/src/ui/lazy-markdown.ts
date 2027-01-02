// The Markdown renderer, a large part of the app, and what reads Markdown by its parser.

import { ahead, later } from "./later";

export const Description = later(() => import("./Markdown").then((m) => m.Description));

/** Makes Markdown plain text. */
export type Plain = (markdown: string) => string;
let plain: Plain | undefined;
const load = () => import("./md-plain").then((m) => (plain = m.plainText));
ahead(load);
/** What `write` makes with it (md-plain.ts): at once where that is here, as browsers let a page copy only
 * right after a tap. */
export const inPlain = (write: (plain: Plain) => string): string | Promise<string> => (plain ? write(plain) : load().then(write));
