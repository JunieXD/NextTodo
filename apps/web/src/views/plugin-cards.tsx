// The cards of the plugins on this device as the menu bar panel and the desktop widgets show them, by plugin
// (docs/desktop.md#菜单栏小窗): drawn as <nt-plugin-card> draws one in a plugin's page (docs/ui/plugins.md#卡片).

import { Fragment, type ReactNode, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { PluginCard } from "../api/types/PluginCard";
import { openMain, openShortcut, widgetCardsKey, widgetLabel } from "../desktop";
import { toBeDone } from "../domain/card-done";
import { faceAt } from "../domain/card-face";
import { useKept } from "../kept";
import { usePluginsHere } from "../plugins/here";
import { baseSheet, cleanContent } from "../plugins/plugin-html";
import { Sheet, fill } from "../plugins/sheet";
import { tell } from "../plugins/told";
import { useSession, useView } from "../session";
import { CheckRow } from "../ui/controls";
import { Modal, Tip, useFeedback } from "../ui/feedback";
import { useNow } from "../ui/hooks";
import { Icon, ListFilter } from "../ui/icons";
import { useTaskActions } from "./actions";
import { usePackageSheet } from "./badges";
import { type CardOpens, pluginStart, useSelection } from "./nav";
import { installedName, wentWrong } from "./plugin-switches";
import { tr } from "../i18n";

/** The cards of the plugins on this device, by plugin, in the order they were installed, each's by name. */
export function useCardGroups() {
  const { board } = useView();
  return usePluginsHere().flatMap((p) => {
    const cards = board.snapshot.plugin_cards.filter((c) => c.plugin === p.id).sort((a, b) => (a.name < b.name ? -1 : 1));
    return cards.length ? [{ plugin: p, cards }] : [];
  });
}

/** The page of the panel and the desktop widgets with these (docs/desktop.md#菜单栏小窗): listing no tasks, it has no filter. */
export const CARDS_PAGE = "/cards";

export const NO_CARDS = tr("这台设备上的插件还没有发布卡片。可在“设置 → 插件”中添加习惯打卡、番茄钟这类插件。");

export const cardKey = (c: Pick<PluginCard, "plugin" | "name">) => `${c.plugin} ${c.name}`;

/** Which cards the desktop widget `label`, or the panel, shows, each by its key, and how to have it show one or not. What is kept is those
 * it leaves out, a plugin's new one showing; or, of a widget put there for one card, `only` those it shows. */
function useShown(label = widgetLabel) {
  const [kept, keep] = useKept(label === null ? "nexttodo.panelCards" : widgetCardsKey(label));
  const picked: string[] | { only: string[] } = kept ? JSON.parse(kept) : [];
  const [keys, only] = Array.isArray(picked) ? [picked, false] : [picked.only, true];
  return {
    shows: (c: PluginCard) => keys.includes(cardKey(c)) === only,
    turn(c: PluginCard) {
      const [key, was] = [cardKey(c), keys];
      const to = was.includes(key) ? was.filter((k) => k !== key) : [...was, key];
      keep(JSON.stringify(only ? { only: to } : to));
    },
  };
}

/** Has the desktop widget `label`, put there for it, show the card with this `key`, and no other. */
export const showOnly = (label: string, key: string) => localStorage.setItem(widgetCardsKey(label), JSON.stringify({ only: [key] }));

/** A card's title and, small, its value and the first line of its text, in a list to choose from. */
export function CardName({ card }: { card: PluginCard }) {
  return (
    <span className="folder-main">
      <span>{card.title}</span>
      <span className="folder-sub">{[card.value, card.text.split("\n")[0]].filter(Boolean).join(" · ")}</span>
    </span>
  );
}

/** Which cards the desktop widget `label`, or the panel, shows, ticked by plugin; `head` over them. */
export function CardPicks({ label, head, onClose }: { label?: string; head?: ReactNode; onClose(): void }) {
  const groups = useCardGroups();
  const { shows, turn } = useShown(label);
  return (
    <Modal title={tr("显示的卡片")} onClose={onClose}>
      {head}
      {groups.map(({ plugin, cards }) => (
        <Fragment key={plugin.id}>
          <h2 className="group-title">{installedName(plugin.package!.manifest)}</h2>
          <div className="group">
            {cards.map((c) => (
              <CheckRow key={c.name} name={c.title} ticked={shows(c)} onTick={() => turn(c)}>
                <CardName card={c} />
              </CheckRow>
            ))}
          </div>
        </Fragment>
      ))}
      {groups.length === 0 && <p className="empty">{NO_CARDS}</p>}
    </Modal>
  );
}

/** The button for it in the head of the panel or of a desktop widget. */
export function CardPicksButton() {
  const groups = useCardGroups();
  const { shows } = useShown();
  const [open, setOpen] = useState(false);
  const some = groups.some(({ cards }) => !cards.every(shows));
  return (
    <>
      <Tip label={tr("显示的卡片")}>
        <button className={`icon-btn${some ? " filtering" : ""}`} aria-haspopup="dialog" onClick={() => setOpen(true)}>
          <Icon of={ListFilter} size={some ? 18 : undefined} />
        </button>
      </Tip>
      {open && <CardPicks onClose={() => setOpen(false)} />}
    </>
  );
}

export function PluginCardsBody() {
  const { board } = useView();
  const all = useCardGroups();
  const { shows } = useShown();
  const [picking, setPicking] = useState(false);
  const groups = all.flatMap(({ plugin, cards }) => {
    const shown = cards.filter(shows);
    return shown.length ? [{ plugin, cards: shown }] : [];
  });
  if (!all.length) return <p className="empty">{NO_CARDS}</p>;
  return (
    <>
      {groups.length === 0 && (
        <div className="empty">
          {tr("未选择卡片")}
          <br />
          <button className="text-btn" onClick={() => setPicking(true)}>
            {tr("选择要显示的卡片")}
          </button>
        </div>
      )}
      {groups.map(({ plugin, cards }) => (
        <section key={plugin.id}>
          <h2 className="group-title">{installedName(plugin.package!.manifest)}</h2>
          <div className="plugin-cards">
            {cards.map((c) => (
              <CardView key={c.name} card={c} onOpen={(opens) => void openMain(pluginStart(board, plugin.id, opens))} />
            ))}
          </div>
        </section>
      ))}
      {/* Still there as the first one picked shows. */}
      {picking && <CardPicks onClose={() => setPicking(false)} />}
    </>
  );
}

/** What a card's HTML has of its own buttons, each given that role, which alone in it take the pointer: the rest leaves it to
 * the card's. */
const buttonSheet = () => (buttons ??= new Sheet("[role=button] { pointer-events: auto; cursor: pointer; } [role=button]:active { opacity: .6; }"));
let buttons: Sheet | undefined;
/** Card `card` as it is now: its HTML, if any, in a shadow root of its own with its plugin's `cards.css`, nothing till that is read;
 * read out as its title, value and text. Clicked, it opens its plugin; and on a button of its own the page that `opens`, the
 * window of a shortcut, or a task, marks one done, or has the plugin's background hear of it. */
function CardView({ card, onOpen }: { card: PluginCard; onOpen(opens?: CardOpens): void }) {
  const { store, user } = useSession();
  const { snack } = useFeedback();
  const { select } = useSelection();
  const { toggle } = useTaskActions();
  const plugin = usePluginsHere().find((p) => p.id === card.plugin)!;
  const { file, manifest } = plugin.package!;
  const { face } = faceAt(card, useNow().getTime());
  const { title, value, text, progress, html } = face;
  const css = html ? manifest.cards?.css : undefined;
  const sheet = usePackageSheet(file, css);
  const own = useRef<HTMLDivElement>(null);
  const [writes, background] = [!!manifest.permissions?.includes("write"), !!manifest.background];
  const pressed = useEffectEvent(({ open, item, shortcut, task, done, due, action }: DOMStringMap) => {
    const view = store.getView();
    if (open !== undefined) return onOpen({ page: open, item: item ?? null });
    if (shortcut !== undefined) return void openShortcut({ plugin: card.plugin, shortcut, item });
    if (task !== undefined) return view.board.task(task) ? select(task) : snack(tr("该事项已删除"));
    if (done !== undefined) {
      const t = toBeDone(view, plugin, done, due);
      return typeof t === "string" ? snack(t) : void toggle(t);
    }
    void tell(user.id, card.plugin, { event: "card.action", value: { card: card.name, action: action! } }).then((error) => error !== undefined && snack(wentWrong(manifest, error)));
  });
  useLayoutEffect(() => {
    if (!html) return;
    const root = own.current!.shadowRoot ?? own.current!.attachShadow({ mode: "open" });
    fill(root, [baseSheet(), buttonSheet(), ...(sheet ? [sheet] : [])], cleanContent(css && !sheet ? "" : html));
    const does = ["open", "shortcut", "task", ...(writes ? ["done"] : []), ...(background ? ["action"] : [])];
    const buttons = root.querySelectorAll(does.map((what) => `[data-${what}]`).join());
    // Read out as the card's button is, but for buttons of its own.
    own.current!.setAttribute("aria-hidden", String(!buttons.length));
    for (const on of buttons) {
      on.setAttribute("role", "button");
      on.setAttribute("tabindex", "0");
    }
    const act = (e: Event) => {
      const on = e.target instanceof Element ? e.target.closest<HTMLElement | SVGElement>("[role=button]") : null;
      if (!on || (e instanceof KeyboardEvent && e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      pressed(on.dataset);
    };
    root.addEventListener("click", act);
    root.addEventListener("keydown", act);
    return () => {
      root.removeEventListener("click", act);
      root.removeEventListener("keydown", act);
    };
  }, [html, css, sheet, writes, background]);
  return (
    <div className="group">
      <div className="plugin-card">
        <button type="button" className="pc-open" aria-label={[title, value, text].filter(Boolean).join(tr("，"))} onClick={() => onOpen()} />
        {html ? (
          <div ref={own} className="pc-own" />
        ) : (
          <>
            <div className="pc-title">{title}</div>
            {value && <div className="pc-value">{value}</div>}
            <div className="pc-text">{text}</div>
            {progress !== undefined && (
              <div className="pc-bar">
                <div style={{ width: `${progress * 100}%` }} />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
