// Parts of the app not needed as it starts, each in a chunk of its own (docs/web.md#分块): fetched ahead once the app has
// had its start, for them to be there when opened, or as they first show.

import { type ComponentType, type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { logFailure } from "../app-log";
import { tr } from "../i18n";

const waiting: (() => Promise<unknown>)[] = [];

/** Has `load` fetched ahead too, what shows nothing by itself. */
export const ahead = (load: () => Promise<unknown>) => void waiting.push(load);

interface Options<P> {
  /** Whether it is fetched ahead: not what most never open. */
  ahead?: boolean;
  /** What is in its place till it is here. */
  meanwhile?(props: P): ReactNode;
  /** Told that it couldn't be fetched, for a part that shows nothing: its place doesn't say so then. */
  onMissing?(props: P): void;
}

/** The component `load` gives. */
export function later<P extends object>(load: () => Promise<ComponentType<P>>, { ahead = true, meanwhile, onMissing }: Options<P> = {}): ComponentType<P> {
  let here: ComponentType<P> | undefined;
  // Once, failed too: asked for again, a part whose styles alone couldn't be fetched would come without them.
  let asked: Promise<ComponentType<P>> | undefined;
  const get = () => (asked ??= load().then((part) => (here = part)));
  if (ahead) waiting.push(get);
  return function Later(props) {
    const [Part, setPart] = useState(() => here);
    const [failed, setFailed] = useState(false);
    const missing = useEffectEvent(() => onMissing?.(props));
    useEffect(() => {
      if (Part) return;
      let shown = true;
      get().then(
        (part) => shown && setPart(() => part),
        (e: unknown) => {
          logFailure(e);
          if (!shown) return;
          missing();
          setFailed(true);
        },
      );
      return () => void (shown = false);
    }, [Part]);
    if (Part) return <Part {...props} />;
    return failed ? !onMissing && <NotHere /> : meanwhile?.(props);
  };
}

/** In the place of a part that couldn't be fetched, offline or from a server upgraded since the page loaded: the rest of the
 * app goes on. Not tried again: Chromium keeps a failure till the page loads anew. */
export const NotHere = () => (
  <div className="not-here">
    <span>{tr("此处内容未能加载，请联网后重新加载。")}</span>
    <button className="text-btn" onClick={() => location.reload()}>
      {tr("重新加载")}
    </button>
  </div>
);

/** Fetches those ahead, one after another, once the app has had its start. Failing, offline say, it is no news: what is
 * opened tells of it. */
export const fetchAhead = () =>
  void setTimeout(async () => {
    for (const get of waiting) {
      // eslint-disable-next-line no-restricted-syntax -- what is opened tells of a failure
      await get().catch((e: unknown) => console.warn("not fetched ahead", e));
    }
  }, 2000);
