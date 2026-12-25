// The Markdown renderer, a large part of the app.

import { later } from "./later";

export const Description = later(() => import("./Markdown").then((m) => m.Description));
