// Plugins' badges on a task (docs/ui/plugins.md#小标签): after its own tags, those of the plugins on this device, in
// every window, the menu bar panel and the desktop widgets too, which run none; drawn by NextTodo, or as the HTML the
// plugin gives (docs/design/plugins/runtime.md#事项上的内容). And their marks on days in the calendar
// (docs/design/plugins/runtime.md).

import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FileId } from "../api/types/FileId";
import type { PluginBadge } from "../api/types/PluginBadge";
import type { PluginMark } from "../api/types/PluginMark";
import type { TaskId } from "../api/types/TaskId";
import { baseSheet, cleanContent, cleanSheet } from "../plugins/plugin-html";
import { usePluginsHere } from "../plugins/here";
import { marksOf } from "../plugins/on-device";
import { readPackage } from "../plugins/package";
import { tell } from "../plugins/told";
import { useSession, useView } from "../session";
import { useFeedback } from "../ui/feedback";
import { wentWrong } from "./plugin-switches";

/** Those on task `t`, of its time due on `due`, the one now without. */
export function useBadges(t: TaskId, due?: string): PluginBadge[] {
  const { board } = useView();
  const here = usePluginsHere();
  return board.badges(t, due).filter((b) => here.some((p) => p.id === b.plugin));
}

/** The plugins' marks on the days from `from` to `to`: on each, that of the first installed of those on this device. */
export function usePluginMarks(from: string, to: string): Map<string, PluginMark> {
  const { board } = useView();
  return marksOf(board, usePluginsHere(), from, to);
}

/** Task `t`'s badges by where its row, of its time due on `due`, shows them: after its title, with its tags, at its end and
 * under it. */
export function useRowBadges(t: TaskId, due?: string) {
  const badges = useBadges(t, due);
  const at = (place: PluginBadge["place"]) => badges.filter((b) => b.place === place);
  return { title: at("title"), tags: at(undefined), end: at("end"), below: at("below") };
}

/** A badge on a task's row, as NextTodo draws it. */
export const BadgeTag = ({ badge }: { badge: PluginBadge }) => <span className={`m-tag badge-${badge.color}`}>{badge.text}</span>;

/** A badge on a task's row: as the plugin draws it, where it gives HTML. */
export const RowBadge = ({ badge }: { badge: PluginBadge }) => (badge.html ? <BadgeHtml badge={badge} html={badge.html} /> : <BadgeTag badge={badge} />);

/** The badges put after a task's title on its row. */
export function TitleBadges({ badges }: { badges: PluginBadge[] }) {
  if (!badges.length) return null;
  return (
    <span className="title-badges blocks">
      {badges.map((b) => (
        <RowBadge key={b.plugin} badge={b} />
      ))}
    </span>
  );
}

/** The badges at the end of a task's row, `end`, or under it, `below`. */
export function EdgeBadges({ badges, at }: { badges: PluginBadge[]; at: "end" | "below" }) {
  if (!badges.length) return null;
  return (
    <span className={at === "end" ? "end-badges blocks" : "below-badges"}>
      {badges.map((b) => (
        <RowBadge key={b.plugin} badge={b} />
      ))}
    </span>
  );
}

/** Task `t`'s badges as the details show them, after its tags: those under the row on a line of their own. */
export function BadgeChips({ task }: { task: TaskId }) {
  return useBadges(task).map((b) => {
    const chip = b.html ? (
      <BadgeHtml badge={b} html={b.html} />
    ) : (
      <span className={`tag-chip badge-${b.color}`}>
        <span>{b.text}</span>
      </span>
    );
    return b.place === "below" ? (
      <span key={b.plugin} className="d-below">
        {chip}
      </span>
    ) : (
      <Fragment key={b.plugin}>{chip}</Fragment>
    );
  });
}

/** The plugins' style sheets of their badges and cards, by their packages and where they are in them: read once, and
 * cleaned. */
const sheets = new Map<string, CSSStyleSheet>();

/** The style sheet at `path` in package `file`, cleaned: none till it is read, nor for no path. */
export function usePackageSheet(file: FileId, path: string | undefined): CSSStyleSheet | undefined {
  const session = useSession();
  const key = `${file} ${path}`;
  const [, setRead] = useState(0);
  useEffect(() => {
    if (!path || sheets.has(key)) return;
    return readPackage(session, file, path, (bytes) => {
      if (!sheets.has(key)) sheets.set(key, cleanSheet(new TextDecoder().decode(bytes)));
      setRead((n) => n + 1);
    });
  }, [session, file, path, key]);
  return path ? sheets.get(key) : undefined;
}

/** Badge `badge` drawn as its `html`, in a shadow root of its own with the plugin's style sheet: nothing till that is
 * read. Read out as its text: its clicks only a pointer's. */
function BadgeHtml({ badge, html }: { badge: PluginBadge; html: string }) {
  const session = useSession();
  const { snack } = useFeedback();
  const { file, manifest } = usePluginsHere().find((p) => p.id === badge.plugin)!.package!;
  const css = manifest.badges?.css;
  const sheet = usePackageSheet(file, css);
  const host = useRef<HTMLSpanElement>(null);
  const background = !!manifest.background;
  useLayoutEffect(() => {
    const root = host.current!.shadowRoot ?? host.current!.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = sheet ? [baseSheet(), sheet] : [baseSheet()];
    root.replaceChildren(...(css && !sheet ? [] : [cleanContent(html)]));
    if (!background) return;
    const acting = (e: Event) => (e.target instanceof Element ? e.target.closest("[data-action]") : null);
    // A button of the plugin's: pressed, the row doesn't start to swipe or to be dragged; clicked, it doesn't open the task.
    const press = (e: Event) => acting(e) && e.stopPropagation();
    const click = (e: Event) => {
      const on = acting(e);
      if (!on) return;
      e.stopPropagation();
      void tell(session.user.id, badge.plugin, { event: "badge.action", value: { task: badge.task, action: on.getAttribute("data-action")! } }).then((error) => error !== undefined && snack(wentWrong(manifest, error)));
    };
    root.addEventListener("pointerdown", press);
    root.addEventListener("click", click);
    return () => {
      root.removeEventListener("pointerdown", press);
      root.removeEventListener("click", click);
    };
  }, [html, css, sheet, background, session, snack, manifest, badge.plugin, badge.task]);
  return <span ref={host} className="badge-html" role="img" aria-label={badge.text} />;
}
