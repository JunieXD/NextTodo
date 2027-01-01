import { Check as CheckIcon, Copy, Eye, EyeOff, type LucideIcon, Minus, Pause } from "lucide-react";
import { Select as Choice, DropdownMenu, RadioGroup, Switch as Toggle } from "radix-ui";
import { type CSSProperties, type ComponentProps, Fragment, type ReactNode, useContext, useId, useState } from "react";
import type { Status } from "../domain/board";
import type { Hex } from "../domain/color";
import { useBack } from "./back";
import { useCopy } from "./clipboard";
import { ends } from "./ends";
import { RootContext, SafeAreaContext, Tip } from "./feedback";
import { unlessTaken } from "./focus";
import { Back, Downward, Dropped, Icon, Increment, Onward, UpDown } from "./icons";
import { lens } from "./lens";
import { useTapOpens } from "./menu";
import { tint } from "./tint";
import { tr } from "../i18n";

/** The round check box of a task, in `color`, its folder's, or the theme's: solid ring when ready, dashed
 * while waiting, filled when done, and crossed when given up. */
export function Check({
  status,
  color,
  large,
  pop,
  left,
  picture,
  label,
  onToggle,
}: {
  status: Status;
  color: Hex | null;
  large?: boolean;
  pop?: boolean;
  left?: number;
  /** Only shown, not pressed, and left out by screen readers: what a press there does is what it is on's. */
  picture?: boolean;
  /** What it does, where not what ticking or unticking the task does. */
  label?: string;
  /** None where the task can't be changed. */
  onToggle?: () => void;
}) {
  const look = tint(`check ${status}${large ? " lg" : ""}${pop ? " pop" : ""}`, color);
  const style = left === undefined ? look.style : { ...look.style, left };
  const mark = status === "paused" ? <Icon of={Pause} size={large ? 14 : 12} width={2.6} /> : <Icon of={status === "dropped" ? Dropped : CheckIcon} size={large ? 18 : 15} width={2.6} />;
  if (picture)
    return (
      <span className={look.className} style={style} aria-hidden>
        {mark}
      </span>
    );
  return (
    <button
      className={look.className}
      style={style}
      aria-label={label ?? (status === "done" || status === "dropped" ? tr("标为待办") : status === "paused" ? tr("恢复", { context: "pause" }) : tr("标为完成"))}
      disabled={!onToggle}
      onClick={(e) => {
        e.stopPropagation();
        onToggle?.();
      }}
    >
      {mark}
    </button>
  );
}

/** A round swatch to choose a colour by, ringed and ticked when chosen, the tick in `on`. Without a
 * colour, a hollow circle, for a default with none of its own; or, `rainbow`, every hue, for a colour
 * still to make. */
export function Swatch({
  label,
  color,
  on,
  rainbow = false,
  icon,
  chosen,
  onChoose,
}: {
  label: string;
  color?: string;
  on?: string;
  rainbow?: boolean;
  /** On it, while it isn't chosen. */
  icon?: LucideIcon;
  chosen: boolean;
  onChoose(): void;
}) {
  return (
    <button type="button" className="color-choice" aria-label={label} aria-pressed={chosen} title={label} onClick={onChoose}>
      <span className={`swatch${color ? "" : rainbow ? " rainbow" : " none"}`} style={{ "--swatch": color, "--swatch-on": on }}>
        {(chosen || icon) && <Icon of={chosen ? CheckIcon : icon!} size={16} />}
      </span>
    </button>
  );
}

/** The square box of a checklist item, ticked or not, or `"mixed"` when what it stands for is so for
 * only some; what is clicked is the item around it. */
export function Box({ checked }: { checked: boolean | "mixed" }) {
  return (
    <span className="box" data-checked={checked}>
      <Icon of={checked === "mixed" ? Minus : CheckIcon} size={12} width={3} />
    </span>
  );
}

/** A row of a list of choices, its box at the end `ticked`, which `onTick` turns. With `only`, that is the box's alone
 * and the rest of the row picks it by itself, or, picked so already, all of them again. */
export function CheckRow({ ticked, onTick, only, name, style, className = "", children }: {
  ticked: boolean | "mixed";
  onTick(): void;
  only?: { on: boolean; pick(): void };
  /** What the box alone is of, for screen readers. */
  name: string;
  style?: CSSProperties;
  className?: string;
  children: ReactNode;
}) {
  if (!only)
    return (
      <button className={`row ${className}`} style={style} role="checkbox" aria-checked={ticked} onClick={onTick}>
        <div className="row-inner">
          {children}
          <Box checked={ticked} />
        </div>
      </button>
    );
  return (
    <div className={`row prop-split ${className}`} style={style}>
      <div className="row-inner">
        <button className="prop-main" aria-pressed={only.on} onClick={only.pick}>
          {children}
        </button>
        <button className="check-end" role="checkbox" aria-checked={ticked} aria-label={name} onClick={onTick}>
          <Box checked={ticked} />
        </button>
      </div>
    </div>
  );
}

/** The whole row toggles it, as in the system's settings. */
export function Switch({ label, sub, icon, on, disabled, onChange }: { label: string; sub?: string; icon?: ReactNode; on: boolean; disabled?: boolean; onChange(on: boolean): void }) {
  return (
    <label className={`row${disabled ? " off" : ""}`}>
      <div className="row-inner">
        {icon}
        <span className="folder-main">
          <span>{label}</span>
          {sub && <span className="folder-sub full">{sub}</span>}
        </span>
        <Toggle.Root className="switch" checked={on} disabled={disabled} onCheckedChange={onChange}>
          <Toggle.Thumb />
        </Toggle.Root>
      </div>
    </label>
  );
}

/** iOS-style segmented control: one of a few, picked as radio buttons are, arrow keys too. `label`
 * names the choice for screen readers. */
export function Seg<T extends string>({
  label,
  items,
  value,
  onChange,
  small,
  disabled,
}: {
  label: string;
  items: [T, string, LucideIcon?][];
  value: T;
  onChange(v: T): void;
  small?: boolean;
  /** Those that can't be picked now. */
  disabled?: T[];
}) {
  return (
    <RadioGroup.Root
      ref={lens}
      className={`seg${small ? " sm" : ""}`}
      style={{ "--n": items.length, "--i": items.findIndex(([v]) => v === value) }}
      aria-label={label}
      value={value}
      onValueChange={(v) => onChange(v as T)}
    >
      {items.map(([v, label, icon]) => (
        <RadioGroup.Item key={v} value={v} disabled={disabled?.includes(v)}>
          {icon && <Icon of={icon} size={16} />}
          {label}
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}

/** One of `items`, too many for a `Seg`, from a menu like the "…" button's, the current one ticked, each with what
 * a third part says of it on its right, such as a count; a line between those `null` parts. A `row` of settings,
 * `label` on the left, with `sub` under it, and the value on the right;
 * `text`, the value and ▾ among the buttons of a title row; or a box like a text field's, labelled above
 * by the field. */
export function Select<T extends string>({
  label,
  sub,
  look,
  items,
  value,
  onChange,
  disabled,
}: {
  label: string;
  sub?: string;
  look?: "row" | "text";
  items: ([T, string, string?] | null)[];
  value: T;
  onChange(v: T): void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  useBack("dialog", open ? () => setOpen(false) : null);
  const text = items.find((i) => i?.[0] === value)![1];
  const chevron = <UpDown />;
  return (
    <Choice.Root value={value} onValueChange={(v) => onChange(v as T)} open={open} onOpenChange={setOpen} disabled={disabled}>
      {look === "row" ? (
        <Choice.Trigger className="row pick" aria-label={label}>
          <div className="row-inner">
            {/* Its name already: what is read out after it is the value. */}
            {sub ? (
              <span className="folder-main" aria-hidden>
                <span className="full">{label}</span>
                <span className="folder-sub full">{sub}</span>
              </span>
            ) : (
              <span className="row-name" aria-hidden>{label}</span>
            )}
            <span className="row-value long">{text}</span>
            {chevron}
          </div>
        </Choice.Trigger>
      ) : look === "text" ? (
        <Choice.Trigger className="text-btn select-text" aria-label={label}>
          {text}
          <Downward />
        </Choice.Trigger>
      ) : (
        <Choice.Trigger className="select" aria-label={label}>
          {text}
          {chevron}
        </Choice.Trigger>
      )}
      <SelectMenu items={items} align={look ? "end" : "start"} />
    </Choice.Root>
  );
}

/** The menu a `Select` opens under what opened it: `items`, the chosen one ticked. */
export function SelectMenu({ items, align, onCloseAutoFocus = unlessTaken }: { items: ([string, string, string?] | null)[]; align: "start" | "end"; onCloseAutoFocus?(e: Event): void }) {
  const root = useContext(RootContext);
  const safe = useContext(SafeAreaContext);
  const hint = useId();
  return (
    <Choice.Portal container={root}>
      <Choice.Content className="menu choose" position="popper" align={align} sideOffset={4} collisionBoundary={safe} onCloseAutoFocus={onCloseAutoFocus}>
        <Choice.Viewport className="menu-scroll" ref={ends}>
          {items.map((i, n) =>
            i ? (
              // What is on its right read out after its name.
              <Choice.Item key={i[0]} value={i[0]} className="menu-item" aria-describedby={i[2] === undefined ? undefined : `${hint}-${n}`}>
                <Choice.ItemText>{i[1]}</Choice.ItemText>
                {i[2] !== undefined && (
                  <span id={`${hint}-${n}`} className="menu-hint">
                    {i[2]}
                  </span>
                )}
                <Choice.ItemIndicator className="tick">
                  <Icon of={CheckIcon} size={18} />
                </Choice.ItemIndicator>
              </Choice.Item>
            ) : (
              <Choice.Separator key={n} className="menu-sep" />
            ),
          )}
        </Choice.Viewport>
      </Choice.Content>
    </Choice.Portal>
  );
}

/** An option of a `MultiSelect`; one with a `note` is greyed, the note after it, and can be ticked off
 * all the same. */
export interface Option<T> {
  value: T;
  text: string;
  note?: string;
}

/** Options that go together, under `label`; or on a page of their own, which a row called `page` leads to. `mixed` where what is
 * ticked of them isn't the same for all it is for. */
type Options<T> = { options: Option<T>[]; mixed?: boolean } & ({ label: string; page?: never } | { page: string; label?: never });

type Ticks<T> = {
  groups: Options<T>[];
  value: T[];
  onChange(v: T[]): void;
  none: string;
  more?: [string, () => void];
};

/** What the menu of a `MultiSelect` holds, or a page of it, the way back above. */
function TickItems<T extends string>({ groups, value, onChange, none, more }: Ticks<T>) {
  const [at, setAt] = useState<string | null>(null);
  const pages = groups.filter((g) => g.page !== undefined);
  const page = pages.find((g) => g.page === at);
  // Left open.
  const turn = (to: string | null) => (e: Event) => (e.preventDefault(), setAt(to));
  const tick = (
    <DropdownMenu.ItemIndicator className="tick">
      <Icon of={CheckIcon} size={18} />
    </DropdownMenu.ItemIndicator>
  );
  const items = (g: Options<T>) =>
    g.options.map((o) => (
      <DropdownMenu.CheckboxItem
        key={o.value}
        className={o.note ? "menu-item noted" : "menu-item"}
        checked={value.includes(o.value)}
        onSelect={(e) => e.preventDefault()}
        onCheckedChange={(on) => onChange(on ? [...value, o.value] : value.filter((x) => x !== o.value))}
      >
        {o.text}
        {o.note && <span className="menu-note">{o.note}</span>}
        {tick}
      </DropdownMenu.CheckboxItem>
    ));
  if (page)
    return (
      <Fragment key={at}>
        <DropdownMenu.Item className="menu-item menu-back" onSelect={turn(null)}>
          <Icon of={Back} />
          {page.page}
        </DropdownMenu.Item>
        <DropdownMenu.Separator className="menu-line" />
        <div className="menu-scroll" ref={ends}>
          {items(page)}
        </div>
      </Fragment>
    );
  return (
    <Fragment key="">
      <div className="menu-scroll" ref={ends}>
        <DropdownMenu.CheckboxItem className="menu-item" checked={value.length === 0 && !groups.some((g) => g.mixed)} onSelect={(e) => e.preventDefault()} onCheckedChange={() => onChange([])}>
          {none}
          {tick}
        </DropdownMenu.CheckboxItem>
        {groups.map(
          (g) =>
            g.label !== undefined && (
              <DropdownMenu.Group key={g.label}>
                <DropdownMenu.Label className="menu-label">{g.label}</DropdownMenu.Label>
                {items(g)}
              </DropdownMenu.Group>
            ),
        )}
      </div>
      {(pages.length > 0 || more) && <DropdownMenu.Separator className="menu-sep" />}
      {pages.map((g) => (
        <DropdownMenu.Item key={g.page} className="menu-item" onSelect={turn(g.page!)}>
          {g.page}
          <span className="menu-hint">{g.mixed ? tr("各不相同") : g.options.filter((o) => value.includes(o.value)).map((o) => o.text).join(tr("、")) || none}</span>
          <span className="tick more">
            <Onward />
          </span>
        </DropdownMenu.Item>
      ))}
      {more && (
        <DropdownMenu.Item className="menu-item" onSelect={more[1]}>
          {more[0]}
        </DropdownMenu.Item>
      )}
    </Fragment>
  );
}

/** A row whose menu ticks any number of options, in `groups`, and stays open meanwhile; `text` says what
 * is ticked. First is `none`, ticked while nothing else is nor any group is mixed, which takes the rest off; last, in view while those
 * scroll, the groups with pages of their own, and `more`, an action of its own that closes the menu, such as adding one not listed. A
 * `chip` is one of those of a task in its details instead (docs/ui.md#详情), saying `label` while nothing is ticked; its menu opens from
 * elsewhere too, so `open` holds whether it is. */
export function MultiSelect<T extends string>({
  label,
  chip,
  text,
  ...ticks
}: {
  label: string;
  chip?: { icon: LucideIcon; open: boolean; onOpenChange(open: boolean): void };
  text: string;
} & Ticks<T>) {
  const { value } = ticks;
  const root = useContext(RootContext);
  const safe = useContext(SafeAreaContext);
  const [own, setOwn] = useState(false);
  const [open, setOpen] = chip ? [chip.open, chip.onOpenChange] : [own, setOwn];
  const tap = useTapOpens(() => setOpen(true));
  useBack("dialog", open ? () => setOpen(false) : null);
  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger
        className={!chip ? "row pick" : value.length ? "set-chip" : "set-chip ghost"}
        aria-label={chip && !value.length ? label : `${label} ${text}`}
        {...tap.trigger}
      >
        {chip ? (
          <>
            <Icon of={chip.icon} size={16} />
            <span>{value.length ? text : label}</span>
          </>
        ) : (
          <div className="row-inner">
            <span className="row-name" aria-hidden>
              {label}
            </span>
            <span className="row-value long">{text}</span>
            <UpDown />
          </div>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={root}>
        <DropdownMenu.Content className="menu choose multi" align="end" sideOffset={4} collisionBoundary={safe} {...tap.content}>
          <TickItems {...ticks} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** Typed out of range, it takes the nearest bound rather than refusing it. Its buttons go `step` at a time. */
export function Stepper({ label, value, min, max, step = 1, onChange }: { label: string; value: number; min: number; max: number; step?: number; onChange(n: number): void }) {
  // While typing, what is typed, empty say.
  const [typed, setTyped] = useState<string | null>(null);
  const digits = String(max).length;
  return (
    <span className="stepper">
      <Tip label={tr("减少")}>
        <button disabled={value - step < min} onClick={() => onChange(value - step)}>
          <Icon of={Minus} size={16} />
        </button>
      </Tip>
      <input
        inputMode="numeric"
        aria-label={label}
        style={{ width: `${digits + 1}ch` }}
        value={typed ?? value}
        onChange={(e) => {
          const entered = e.target.value.replace(/\D/g, "");
          // Too many is the most there can be at once; too few may be the start of more.
          setTyped(Number(entered) > max ? String(max) : entered);
          if (entered) onChange(Math.min(max, Math.max(min, Number(entered))));
        }}
        onBlur={() => setTyped(null)}
      />
      <Tip label={tr("增加")}>
        <button disabled={value + step > max} onClick={() => onChange(value + step)}>
          <Icon of={Increment} size={16} />
        </button>
      </Tip>
    </span>
  );
}

/** Text to copy, such as a token or a command, with the button that copies it; `children` go next to
 * the label. */
export function Copyable({ label, hint, text, children }: { label: string; hint?: string; text: string; children?: ReactNode }) {
  const copy = useCopy();
  return (
    <div className="field">
      <div className="copy-head">
        <span>
          {label} {hint && <span className="hint">{hint}</span>}
        </span>
        {children}
      </div>
      <div className="secret">
        <span>{text}</span>
        <Tip label={tr("复制{{label}}", { label })}>
          <button className="icon-btn sm" onClick={() => copy(text, label)}>
            <Icon of={Copy} size={18} />
          </button>
        </Tip>
      </div>
    </div>
  );
}

/** A password's text box, with an eye at its end that shows what is typed, and hides it again. */
export function Password(props: Omit<ComponentProps<"input">, "type">) {
  const [shown, setShown] = useState(false);
  return (
    <span className="password">
      <input {...props} type={shown ? "text" : "password"} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
      <Tip label={shown ? tr("隐藏密码") : tr("显示密码")}>
        <button type="button" className="icon-btn sm" onClick={() => setShown(!shown)}>
          <Icon of={shown ? EyeOff : Eye} size={18} />
        </button>
      </Tip>
    </span>
  );
}

/** A row that only tells, a value on its right. */
export function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="row">
      <div className="row-inner">
        <span className="row-name">{label}</span>
        <span className="row-value long">{value}</span>
      </div>
    </div>
  );
}

/** A row that does what it says at once, rather than open something, with what there is to do on its right. */
export function Act({ label, value, disabled, onClick }: { label: string; value?: string; disabled: boolean; onClick(): void }) {
  return (
    <button className="row" disabled={disabled} onClick={onClick}>
      <div className="row-inner">
        <span className="row-name act">{label}</span>
        <span className="row-value long">{value}</span>
      </div>
    </button>
  );
}

export function Action({ label, sub, value, onClick }: { label: string; sub?: string; value?: string; onClick(): void }) {
  return (
    <button className="row" onClick={onClick}>
      <div className="row-inner">
        {sub ? (
          <span className="folder-main">
            <span>{label}</span>
            <span className="folder-sub full">{sub}</span>
          </span>
        ) : (
          <span className="row-name">{label}</span>
        )}
        <span className="row-value long">{value}</span>
        <Onward />
      </div>
    </button>
  );
}
