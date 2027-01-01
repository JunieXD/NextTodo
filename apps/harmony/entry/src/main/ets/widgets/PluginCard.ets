import { resourceManager } from '@kit.LocalizationKit';
import { Colors } from './Colors';
import { scaleOf, signedIn, toneOf } from './Frame';
import { AppKept, Card, CardFace, cardsOf, faceAt, PictureButton, PluginCard } from './Kept';
import { CardView, PluginCardButton, PluginCardView } from './View';

/** The “插件卡片” card (docs/android/widgets.md#插件卡片, docs/harmonyos.md#小组件): the card of a plugin's that was
 * picked, as Android draws it; the one the plugin draws itself as the page drew it, once it has. */

/** Above and below the card's lines, where they fit. */
const PADDING = 12;

/** Lower than this, about a row, the text goes: the value and the progress tell what the card is about. */
const NO_TEXT_BELOW = 110;

/** How high, at the standard size, the title, the value with its margin, and a line of the text are, ArkUI's lines being
 * about 1.17 times the size of their font; and the progress with its margin. */
const TITLE = 16;
const VALUE = 35;
const LINE = 16.5;
const PROGRESS = 16;

/** As much of `p` as fits a card `height` vp high, its text `scale` times standard: the value, the progress, the title,
 * then lines of text; less padding where even the first don't fit. */
function fitted(p: CardFace, height: number, scale: number): PluginCardView {
  const value = p.value !== undefined ? VALUE * scale : 0;
  // Where it doesn't fit under the value, as on a 1×2, the progress goes: the value tells more.
  const bar = value === 0 || height - PADDING * 2 >= value + PROGRESS ? p.progress : undefined;
  const progress = bar !== undefined ? PROGRESS : 0;
  const room = height - PADDING * 2 - value - progress;
  const title = p.value === undefined || room >= TITLE * scale ? TITLE * scale : 0;
  const lines = height < NO_TEXT_BELOW ? 0 : Math.max(0, Math.floor((room - title - 4) / (LINE * scale)));
  const content = value + progress + title + (lines > 0 ? 4 + lines * LINE * scale : 0);
  return {
    title: title > 0 ? p.title : undefined,
    value: p.value,
    text: p.text,
    lines: lines,
    progress: bar,
    padding: Math.max(0, Math.min(PADDING, (height - content) / 2)),
  };
}

/** What `b`, on a card of `plugin`'s, opens, as links do (`apps/web/src/mobile/links.ts`): the plugin for what can't be done here. */
function opened(plugin: string, b: PictureButton): string {
  const item = b.item === null ? undefined : `item=${encodeURIComponent(b.item)}`;
  if (b.page !== null) {
    return `nexttodo://plugin/${plugin}?page=${encodeURIComponent(b.page)}${item === undefined ? '' : `&${item}`}`;
  }
  if (b.shortcut !== null) {
    return `nexttodo://shortcut/${plugin}/${b.shortcut}${item === undefined ? '' : `?${item}`}`;
  }
  return b.task !== null ? `nexttodo://task/${b.task}` : `nexttodo://plugin/${plugin}`;
}

const buttonOf = (plugin: string, b: PictureButton): PluginCardButton => ({
  opens: opened(plugin, b),
  label: b.label,
  left: b.at[0],
  top: b.at[1],
  width: b.at[2] - b.at[0],
  height: b.at[3] - b.at[1],
});

/** The card of a plugin's picked for the card `id`, should there be one still. */
function pickedFor(id: string, kept: AppKept): PluginCard | undefined {
  const picked = kept.picked?.[id];
  return picked === undefined ? undefined : cardsOf(kept).find((p) => p.plugin === picked.plugin && p.name === picked.name);
}

/** When what the card `id` shows says something else next, in milliseconds since 1970, should it. */
export const cardChangesAt = (id: string, kept: AppKept): number | undefined => pickedFor(id, kept)?.later?.map((l) => l.at).find((at) => at > Date.now());

/** What the card `id`, of `c`, shows: the card picked, opening its plugin; or how to pick one, opening the app's page
 * to, as none is or the one picked is gone; or that the app is signed out. */
export function cardView(id: string, c: Card, kept: AppKept, say: resourceManager.ResourceManager, told?: string): CardView {
  const look = kept.look;
  const shown = pickedFor(id, kept);
  const face = shown === undefined ? undefined : faceAt(shown, Date.now());
  let note: string | undefined = undefined;
  let opens = 'nexttodo://home';
  if (!signedIn(kept)) {
    note = say.getStringSync($r('app.string.open_to_sign_in').id);
  } else if (shown === undefined) {
    note = say.getStringSync(kept.picked?.[id] === undefined ? $r('app.string.pick_card').id : $r('app.string.card_gone').id);
    opens = `nexttodo://page/settings/widget?widget=${id}`;
  } else {
    opens = `nexttodo://plugin/${shown.plugin}`;
  }
  const plugin = note === undefined && face !== undefined ? fitted(face, c.height, scaleOf(look)) : undefined;
  // None as the card changed since, on another device with the app closed here, or another was picked.
  const drawn = kept.pictures?.[id]?.find((p) => p.plugin === shown?.plugin && p.html === face?.html);
  if (plugin !== undefined && drawn !== undefined) {
    plugin.day = drawn.day;
    plugin.night = drawn.night;
    plugin.buttons = drawn.buttons.map((b) => buttonOf(drawn.plugin, b));
  }
  return {
    kind: 'card',
    light: toneOf(new Colors(look, kept.colors, false)),
    dark: toneOf(new Colors(look, kept.colors, true)),
    refresh: false,
    add: false,
    opens: opens,
    scale: scaleOf(look),
    note: note,
    plugin: plugin,
    told: told,
  };
}
