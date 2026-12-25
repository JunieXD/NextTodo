// What NextTodo knows of plugins' frames without one: the levels they go back by, the menus a swipe in them opens, and the
// files of their packages it shows itself; and the frames (host.tsx), fetched as the first shows.

import { createContext, useEffect, useState } from "react";
import type { FileId } from "../api/types/FileId";
import { useSession } from "../session";
import { later } from "../ui/later";
import type { swipedMenu } from "../views/rows";
import { readPackage } from "./package";

export const PluginBlock = later(() => import("./host").then((m) => m.PluginBlock), {
  ahead: false,
  meanwhile: ({ height }) => height && <div className="plugin-room" style={{ height: height.first }} />,
});
export const PluginFrame = later(() => import("./host").then((m) => m.PluginFrame), { ahead: false });

/** A plugin's levels to go back from (docs/design/plugins/runtime.md): their titles, the latest last, and going back `n` of
 * them. */
export interface Levels {
  titles: (string | null)[];
  back(n?: number): void;
}

/** What each of `levels` is called, `top` the page under them all, the latest last: one without a title goes by the
 * one under it. */
export function levelNames(top: string, levels: Levels | null): string[] {
  const names = [top];
  for (const title of levels?.titles ?? []) names.push(title ?? names.at(-1)!);
  return names;
}

/** The lists' menus a swipe on a task row in a frame opens (views/rows.tsx), given above every frame by the app: they hold
 * the plugins' menu items, whose dialogs are frames. */
export const SwipedMenus = createContext<typeof swipedMenu | null>(null);

/** `path`, a picture in package `file`, as its address: an icon is an SVG, whatever its name; a screenshot a PNG
 * or JPEG, which browsers tell by its bytes. None till it is read: the puzzle piece meanwhile, for an icon. */
export function usePackageImage(file: FileId, path: string, kind: "icon" | "screenshot"): string | undefined {
  const session = useSession();
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let made: string | undefined;
    const stop = readPackage(session, file, path, (picture) => {
      if (!picture || made) return;
      made = URL.createObjectURL(new Blob([picture], { type: kind === "icon" ? "image/svg+xml" : "" }));
      setUrl(made);
    });
    return () => {
      stop();
      if (made) URL.revokeObjectURL(made);
      setUrl(undefined);
    };
  }, [session, file, path, kind]);
  return url;
}

/** `path`, a text file in package `file`; none till it is read, nor when the package has no such file. */
export function usePackageText(file: FileId, path: string): string | undefined {
  const session = useSession();
  const [text, setText] = useState<string>();
  useEffect(() => {
    const stop = readPackage(session, file, path, (bytes) => bytes && setText(new TextDecoder().decode(bytes)));
    return () => {
      stop();
      setText(undefined);
    };
  }, [session, file, path]);
  return text;
}
