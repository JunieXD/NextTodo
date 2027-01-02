// The quick add bar: adds tasks to a folder or hands content to AI organizing, with attachments if
// any. In the calendar, new tasks are due on the day picked, at its time if it has one. Its draft is in add-draft.ts, the
// folder it adds to in add-to.ts, when it is in use in bar-use.ts, and what its text makes in domain/adding.ts.

import { ArrowUp, ChevronUp, Link, type LucideIcon, Sparkles } from "lucide-react";
import { createContext, useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { v7 as uuidv7 } from "uuid";
import { useLocation, useSearchParams } from "wouter";
import { aiReady, setAiMode, useAiMode, useAiVision } from "../ai";
import { app, inCard } from "../api/http";
import type { AiJobId } from "../api/types/AiJobId";
import type { FolderId } from "../api/types/FolderId";
import type { MutationId } from "../api/types/MutationId";
import type { Op } from "../api/types/Op";
import type { TaskId } from "../api/types/TaskId";
import { addOps, isPicture, seesAny, unseen } from "../attach";
import { type AddsWith, type Chip, addLines, addTask, readIn, withDates, withoutChip } from "../domain/adding";
import type { TaskFields } from "../domain/apply";
import { takeFolder } from "../domain/at-folder";
import { type Board, before, nowOf } from "../domain/board";
import { day, daysAway, formatDay, formatDue, localTime } from "../domain/dates";
import type { DatesTab } from "../domain/dates-draft";
import { type Span, blank, checkJobText, linesIn, oneLine, without } from "../domain/text";
import type { Slot } from "../domain/timegrid";
import { tr } from "../i18n";
import { NextTodo } from "../native";
import { type PagedFilter, addingFor, useFilter, useListedBy } from "../next-filter";
import { dueWithDefaults, jobReminders } from "../remind-settings";
import { useBuiltIn, useCommit, useConnection, useSession, useUndo, useView, useWeekStart } from "../session";
import { type Setting, pageOf } from "../sync/drafts";
import { useDropAnywhere } from "../ui/drop";
import { Tip, forUser, useFeedback, useFloor } from "../ui/feedback";
import { focusAtEnd } from "../ui/focus";
import { useNow } from "../ui/hooks";
import { Clock, Icon, Paperclip, Plus } from "../ui/icons";
import { composing, isSendKey, useEnterSends } from "../ui/keys";
import { useAddDraft } from "./add-draft";
import { type AddsOn, addedTo, useInto } from "./add-to";
import { AiEditor } from "./ai-editor";
import { ChooseFiles, StagedFiles } from "./attachments";
import { useInUse, useOut } from "./bar-use";
import { useCompletion } from "./completion";
import { DatesEditor } from "./due";
import { FolderGlyph, besideGlyph } from "./folder-look";
import { drawDownTo } from "./lists";
import { useMarking } from "./marks";
import { settingsUrl } from "./nav";
import { NewTaskPage, SetChips } from "./new-task";
import { FolderPicker } from "./pickers";
import { setTyped } from "./typed";

/** What the bar sent: a task, `long` when its text was too long for a title and went into its description
 * whole, or the first of `count`, one a line; or an AI job. */
export type Sent = { changes: MutationId[] } & ({ task: TaskId; into: FolderId | null; long: boolean; count?: number; job?: never } | { job: AiJobId; task?: never });

/** Till this hour, 明天 may be meant for the day that has begun (docs/design/dates.md#写在标题里的时间). */
const EARLY = 4;

/** Task `id`'s row or block, out of sight on the page, above the list's top or `under` the bar floating
 * over it: scrolled into the middle and flashed. */
function bringIn(id: TaskId, under: HTMLElement | null, flash: (ids: TaskId[]) => void) {
  drawDownTo(id);
  const el = document.querySelector(`[data-task="${id}"]`);
  if (!el) return;
  const box = el.getBoundingClientRect();
  let [top, bottom] = [0, innerHeight];
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (!/auto|scroll/.test(getComputedStyle(p).overflowY)) continue;
    const seen = p.getBoundingClientRect();
    [top, bottom] = [Math.max(top, seen.top), Math.min(bottom, seen.bottom)];
    break;
  }
  if (under) bottom = Math.min(bottom, under.getBoundingClientRect().top);
  if (box.top >= top && box.bottom <= bottom) return;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  flash([id]);
}

/** `text` with what is written at `spans` marked, behind the field showing it. */
function Marked({ text, spans, scroller }: { text: string; spans: Span[]; scroller: React.Ref<HTMLDivElement> }) {
  const pieces: React.ReactNode[] = [];
  let at = 0;
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    if (s.from < at) continue;
    pieces.push(text.slice(at, s.from), <mark key={s.from}>{text.slice(s.from, s.to)}</mark>);
    at = s.to;
  }
  pieces.push(text.slice(at));
  return (
    <div ref={scroller} className="qa-marks" aria-hidden>
      {pieces}
    </div>
  );
}

/** Where a computer's page has the + its quick add bar folds into, `null` until it is drawn; none, as on a phone, the +
 * floats where the bar comes. */
export const AddSlotContext = createContext<HTMLElement | null | undefined>(undefined);

/** Makes field `el` as tall as its text, up to the height the style allows, where it scrolls; whether past three lines. */
function fit(el: HTMLTextAreaElement): boolean {
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight}px`;
  const style = getComputedStyle(el);
  return (el.scrollHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)) / parseFloat(style.lineHeight) > 3;
}

/** Keeps the field in `area` as tall as its `text`; whether that is past three lines. */
function useTall(area: React.RefObject<HTMLTextAreaElement | null>, text: string): boolean {
  const [tall, setTall] = useState(false);
  useLayoutEffect(() => {
    const el = area.current!;
    const measure = () => setTall(fit(el));
    measure();
    // Again when its width changes, as on turning the phone, which moves where the lines break.
    let width = el.clientWidth;
    const resized = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      measure();
    });
    resized.observe(el);
    return () => resized.disconnect();
  }, [area, text]);
  return tall;
}

/** What is written in the box's `title` besides the title, `marks`; the `due` it makes with what is `set`; `early`, whether
 * the day meant by 明天 there may be the one that has begun: up past midnight, unless that time of it is gone. AI
 * organizing (`ai`) reads all that itself (docs/design/dates.md#写在标题里的时间). */
function useWritten(board: Board, title: string, set: Setting, ai: boolean) {
  const now = useNow();
  const weekStart = useWeekStart();
  const read = (text: string) => readIn(board, text, now, weekStart, set.plain);
  const { named, tagged = [], written: found } = ai ? {} : read(title);
  // Not once the due is set or cleared in its panel, which it then goes by.
  const written = set.due === undefined ? (found ?? undefined) : undefined;
  const early = !!written?.tomorrow && now.getHours() < EARLY && !(written.time && !before(nowOf(now), board.now.today, written.starts ?? written.time));
  const due = written ? { ...dueWithDefaults(board, early && set.today ? board.now.today : written.date, written.time, written.starts), ...(written.repeat && { repeat: written.repeat }) } : (set.due ?? undefined);
  return { read, marks: [written, named, ...tagged].filter((s) => s !== undefined), named, tagged, written, early, due, now };
}

/** A button of the bar, saying its `label` on hovering. It `keeps` the focus in the text unless told not to: on a phone the
 * keyboard would go down and come up again, or what it opens takes the focus on. */
function BarButton({ icon, size = 16, label, look = "", keeps = true, onClick, ...pressed }: { icon: LucideIcon; size?: number; label: string; look?: string; keeps?: boolean; onClick(): void; "aria-pressed"?: boolean }) {
  return (
    <Tip label={label}>
      <button type="button" className={`qa-btn icon${look}`} onMouseDown={keeps ? (e) => e.preventDefault() : undefined} onClick={onClick} {...pressed}>
        <Icon of={icon} size={size} />
      </button>
    </Tip>
  );
}

/** Adds tasks by typing, or, switched to AI organizing with ✦, has AI organize what is written into
 * tasks; that text can be expanded to write at length. Files pasted or dropped in go with what is
 * added. In a folder (`null` for the root) it adds there, or to a folder in it picked beside it; elsewhere to any
 * folder picked, both as `add-to.ts` keeps it, and what is added is as the page's filter picks, for it to show there:
 * “接下来”'s, or that of the page `of` a filter. In the calendar, `on` the day picked there, a task is due that day, with the
 * defaults for a due date; AI organizing there also receives the day and time if picked. Hidden by
 * `hide`, it keeps what it has, the folder picked and the files still being saved; and so it does folded into a +
 * (bar-use.ts), which it comes out of once pressed or asked for, until a press or focus elsewhere in the page.
 * `onSent` hears of what each add sent. `at` a time picked on the day, it is due then, or a stretch, which is its span;
 * the field takes the focus each time `writing` counts up while it is not hidden. A task added due on another day than
 * `on` turns the calendar to it, by `onDay`. */
export function QuickAdd({
  folder,
  of,
  on,
  at = null,
  writing = 0,
  hide = false,
  floats = false,
  onSent,
  onDay,
}: {
  folder?: FolderId | null;
  of?: PagedFilter;
  on?: string;
  onDay?: (date: string) => void;
  /** On a phone's page, over its bottom: the snackbar keeps above it. */
  floats?: boolean;
  at?: Slot | null;
  writing?: number;
  hide?: boolean;
  onSent?: (sent: Sent) => void;
}) {
  const { board } = useView();
  const commit = useCommit();
  const undo = useUndo();
  const { snack } = useFeedback();
  const { user } = useSession();
  // The calendar's, the panel's agenda too, apart from “接下来”'s.
  const inCalendar = on !== undefined;
  const page: AddsOn = inCalendar ? "calendar" : (of ?? "next");
  const [listed, shown] = [useListedBy(board, of), useFilter(board, "calendar")];
  const filter = inCalendar ? shown : listed;
  // What it starts from for a task added to show (docs/ui/next.md#接下来的筛选): not in a folder, whose list has no filter,
  // nor in the quick add card, which shows none.
  const fits = folder === undefined && !inCard ? addingFor(filter, board.now.today) : {};
  // Under a filter by tags, written in to start with (docs/design/tags.md#加标签).
  const prefill = (fits.tags ?? []).map((g) => `#${g} `).join("");
  const here = pageOf(folder, on, of?.page);
  const draft = useAddDraft(here, prefill);
  const { title, edit, set, keepSet, staged, idle } = draft;
  const { into, picks, opens, pick: pickInto } = useInto(board, page, folder, filter, draft.picked, (folder) => keepSet({ ...set, into: { folder, on: here } }));

  const [params] = useSearchParams();
  const [location, navigate] = useLocation();
  const asked = params.has("add");
  // A calendar link's view and day, which the calendar takes first, leaving `add`.
  const linking = params.has("view");
  const bar = useOut(inCalendar, writing, asked && !linking);
  // The device remembers the mode last used.
  const [aiMode, aiOn] = [useAiMode(), useBuiltIn("ai")];
  const ai = aiMode && aiOn;
  const dropping = useDropAnywhere((d) => {
    draft.drop(d, ai);
    if (bar.folds) bar.call();
  }, hide);
  // Out as well while files are dragged over the page, to say where they go.
  const folded = bar.folds && !bar.out && !dropping;
  const gone = hide || folded;

  const { read, marks, named, tagged, written, early, due, now } = useWritten(board, title, set, ai);
  // The day a task added is due when nothing else is set.
  const dueOn = on ?? fits.day;
  // As it is to be added, that day's: what the new task page and the dates dialog show.
  const dueAdded = set.due === null ? undefined : (due ?? (dueOn !== undefined ? dueWithDefaults(board, dueOn, at?.time, at?.from) : undefined));
  // Where it goes: the folder written in it, unless that is all there is.
  const goes = named && !blank(without(title, named)) ? named.folder : into;
  const adds: AddsWith = { ...fits, into, day: dueOn, at, due: (date, time, starts) => dueWithDefaults(board, date, time, starts) };
  const starred = set.starred ?? adds.starred ?? false;
  const lines = ai ? null : draft.lines;

  const online = useConnection() === "online";
  const vision = useAiVision(user.id, online && ai && staged.some((f) => isPicture(f.type)));
  const hidden = ai && vision !== undefined ? unseen(staged, vision) : undefined;
  const toVision = ai && vision === false ? () => navigate(settingsUrl("ai")) : undefined;
  // Pictures the model sees say it all: AI organizing needs no text with them (docs/ai.md#附件).
  const empty = blank(title) && !(ai && vision !== undefined && seesAny(staged, vision));

  const [dating, setDating] = useState<DatesTab | null>(null);
  const [full, setFull] = useState(false);
  const [picking, setPicking] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { flash, viewingAdded } = useMarking();
  const [enterSends] = useEnterSends();
  const area = useRef<HTMLTextAreaElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const plus = useRef<HTMLButtonElement>(null);
  const slot = useContext(AddSlotContext);
  const { layered, shut, enter, fold } = useInUse({ form, area, bar, gone, hide, idle, leave: () => title && edit("") });
  useFloor(form, floats);
  const completion = useCompletion(area, title, edit);
  // What is typed shows in the frame of the time picked on the calendar too; not what it starts from.
  const [inField, setInField] = useState(false);
  const typed = title === prefill ? "" : title;
  useEffect(() => {
    if (!inCalendar) return;
    setTyped(typed || inField ? typed : null);
    return () => setTyped(null);
  }, [inCalendar, typed, inField]);
  // Past three lines AI organizing's can be expanded.
  const tall = useTall(area, title);

  // Android's quick add card opens with `?add` to type a new task straight away, and so does the
  // desktop app's panel each time it opens: on Android with the keyboard up, which focusing alone does
  // not bring. The HarmonyOS app opens what is next with `?add&shared` to take what another app shared
  // (docs/harmonyos.md#分享到-nexttodo), and the desktop app's main window to take the clipboard's text
  // (docs/desktop.md#剪贴板里的事项).
  const sharing = params.has("shared");
  const take = useEffectEvent(() => draft.takeShared(aiOn).catch((e: unknown) => snack(forUser(tr("读取分享的内容"), e))));
  useEffect(() => {
    // Hidden in the calendar's year, it waits for the view a link asks for.
    if (!asked || hide || linking) return;
    // To go on with a draft.
    focusAtEnd(area.current!);
    if (app === "android") void NextTodo.showKeyboard();
    if (sharing) void take();
    navigate(location, { replace: true });
  }, [asked, sharing, hide, linking, location, navigate]);

  // Back to the text at once, as the new task page or the editor goes: in the same task, a phone's
  // keyboard stays up.
  const closeTo = (close: (open: false) => void) => {
    flushSync(() => close(false));
    // Gone with it when the Android quick add card, having added, says it is saving instead.
    if (area.current) focusAtEnd(area.current);
  };

  const switchMode = async () => {
    if (!ai && !(await aiReady(user.id))) {
      snack(tr("请先选择 AI 整理使用的模型"));
      return navigate(settingsUrl("ai"));
    }
    await setAiMode(!ai);
    requestAnimationFrame(() => area.current?.focus());
  };

  /** The dates and reminders as their dialog, their chips' menus and the new task page's row of reminders set them:
   * the due written in the text goes from it, should they set the due. */
  const fixDates = (f: TaskFields) => {
    if (written && (f.due !== undefined || f.due_after)) edit(without(title, written));
    keepSet(withDates(set, f));
  };
  // The reminders on the side they go by, the due's first; those at set times only, with the others on the new task page.
  const openChip = (c: Chip) =>
    c === "due" || c === "start" ? setDating(c) : c === "reminders" && (due || set.due_after || set.start) ? setDating(due || set.due_after ? "due" : "start") : setFull(true);
  /** Leaves the time written in the text there, as words. */
  const asWords = (w: Span) => keepSet({ ...set, plain: [...(set.plain ?? []), title.slice(w.from, w.to)] });
  const clearChip = (c: Chip) => {
    // Written in the text, it stays there; set in the panel, the task has none.
    if (c === "due" && written) return asWords(written);
    if (c === "reminders" && written) edit(without(title, written));
    keepSet(withoutChip(set, c, due));
  };

  /** Hands the text to AI organizing, with the files staged, in one change: the job starts once they
   * are uploaded. Whether it went. */
  const organize = () => {
    // To the folder written in it, unless that is all there is.
    const [rest, named] = takeFolder(title, board);
    const taken = rest !== "" && named !== undefined;
    const to = taken ? named : into;
    const c = checkJobText(taken ? rest : title);
    if (!c.ok) {
      snack(c.error);
      return false;
    }
    if (!draft.canSend()) return false;
    const id = uuidv7();
    const reminders = jobReminders(board);
    const op: Op = {
      op: "ai_job.create",
      id,
      text: c.value,
      local_time: localTime(new Date()),
      ...(to && { folder_id: to }),
      ...(reminders && { reminders }),
      ...(dueOn && { day: dueOn, ...(at && { time: at.time, ...(at.from && { from_time: at.from }) }) }),
    };
    const made = commit([op, ...addOps(staged, { job_id: id })]);
    if (!made) return false;
    draft.clear();
    if (folder === undefined) addedTo(board, page, into);
    if (on !== undefined && at?.from) onDay?.(on);
    snack(tr("已交给 AI 添加"));
    onSent?.({ changes: [made.id], job: id });
    return true;
  };

  /** Tells of the tasks `ids` added in `change` by `text`, and shows the first once the page has it. */
  const tell = (change: MutationId, ids: TaskId[], text: string) => {
    if (folder === undefined) addedTo(board, page, into);
    // Undone, the files added to it go with it.
    snack({ text, more: viewingAdded(change, ids), action: tr("撤销"), onAction: () => undo(change) });
    requestAnimationFrame(() => bringIn(ids[0], floats ? form.current : null, flash));
  };

  /** Adds each of `lines` as a task; `chained`, each waiting for the one before. */
  const split = (lines: string[], chained: boolean) => {
    const adding = addLines(board, lines, read, chained, adds);
    if ("error" in adding) return snack(adding.error);
    const sent = commit(adding.ops);
    if (!sent) return;
    edit(prefill);
    const { ids } = adding;
    tell(sent.id, ids, adding.linked ? tr("已添加 {{count}} 项并串联", { count: ids.length }) : tr("已添加 {{count}} 项", { count: ids.length }));
    onSent?.({ changes: [sent.id], task: ids[0], into: adding.into, long: false, count: ids.length });
    if (on !== undefined && at?.from) onDay?.(on);
  };

  /** Adds the task as written and set. Whether it was. */
  const add = () => {
    const adding = addTask(board, title, { named, tagged, written }, due, set, adds);
    if ("error" in adding) {
      snack(adding.error);
      return false;
    }
    if (!draft.canSend()) return false;
    const sent = commit(adding.ops);
    if (!sent) return false;
    const { id, long } = adding;
    const changes = [sent.id];
    // Each file in a change of its own: one the server turns down leaves the task and the others.
    for (const f of staged) {
      const added = commit(addOps([f], { task_id: id }));
      if (added) changes.push(added.id);
    }
    draft.clear();
    const here = adding.into === (folder === undefined ? into : folder);
    const to = { folder: board.folderName(adding.into) };
    tell(
      sent.id,
      [id],
      long
        ? here
          ? tr("已添加，标题过长，全文已放进描述")
          : tr("已添加到“{{folder}}”，全文已放进描述", to)
        : here
          ? tr("已添加“{{value}}”", { value: adding.title })
          : tr("已添加到“{{folder}}”", to),
    );
    onSent?.({ changes, task: id, into: adding.into, long });
    // A stretch is used up too: the next one is hardly over the same hours.
    if (on !== undefined && (at?.from || (adding.date && adding.date !== on))) onDay?.(adding.date ?? on);
    return true;
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (empty) return;
    if (ai) organize();
    else add();
  };
  // A title is one line, so Enter adds it; AI organizing's text has many, sent by the keys set on the
  // device. Not while an input method is still composing.
  const send = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (ai ? isSendKey(e, enterSends) : e.key === "Enter" && !composing(e)) {
      e.preventDefault();
      e.currentTarget.form!.requestSubmit();
    }
  };

  const away = on && daysAway(on, new Date());
  const when = on
    ? `${formatDay(day(on).getTime(), new Date())}${at ? ` ${at.from ? `${at.from}–` : ""}${at.time}` : ""}${away ? ` · ${away}` : ""}`
    : dueOn && formatDue({ date: dueOn }, new Date());
  const button = {
    folder: picks && (
      <button type="button" className="qa-btn folder" onClick={() => setPicking(true)}>
        <FolderGlyph board={board} id={into} size={16} />
        <span>{besideGlyph(board, into)}</span>
      </button>
    ),
    send: (
      <Tip label={ai ? tr("交给 AI 添加") : tr("添加")}>
        {/* In the editor, not taking the focus from its text: sending closes it for the bar's, the keyboard still up. */}
        <button type="submit" className="qa-btn icon send" disabled={empty} onMouseDown={(e) => expanded && e.preventDefault()}>
          <Icon of={ArrowUp} size={18} width={2.2} />
        </button>
      </Tip>
    ),
    files: (
      <ChooseFiles className="qa-btn icon" label={tr("添加附件")} onAdd={(list) => void draft.addFiles(list)}>
        <Icon of={Paperclip} size={16} />
      </ChooseFiles>
    ),
    ai: aiOn && <BarButton icon={Sparkles} label={tr("AI 添加")} look={ai ? " on" : ""} aria-pressed={ai} onClick={() => void switchMode()} />,
    // Set, it has the fill of a chip.
    due: !ai && <BarButton icon={Clock} label={tr("截止时间")} look={due || set.due_after ? " set" : ""} keeps={false} onClick={() => setDating("due")} />,
    full: !ai && <BarButton icon={ChevronUp} size={18} label={tr("展开")} onClick={() => setFull(true)} />,
    expand: ai && tall && <BarButton icon={ChevronUp} size={18} label={tr("展开编辑")} look=" expand" onClick={() => setExpanded(true)} />,
  };
  const unfolder = folded && !hide && (
    <Tip label={idle ? tr("添加事项") : tr("添加事项，有未添加的内容")}>
      {/* At once, for iOS to bring up the keyboard as for a tap on the field. */}
      <button ref={plus} type="button" className={slot === undefined ? "fab plus" : "icon-btn plus"} onClick={() => flushSync(bar.call)}>
        <Icon of={Plus} size={slot === undefined ? 26 : undefined} />
        {!idle && <span className="plus-dot" />}
      </button>
    </Tip>
  );

  return (
    <>
      {slot === undefined ? unfolder : slot && createPortal(unfolder, slot)}
      <form
        ref={form}
        className={`quick-add${layered ? " layered" : ""}${shut ? " shut" : ""}${bar.folds ? " folds" : ""}`}
        hidden={gone}
        onSubmit={submit}
        onFocus={enter}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || e.defaultPrevented || composing(e)) return;
          // The time picked first, what is written staying.
          if (on !== undefined && at) return e.preventDefault(), onDay?.(on);
          if (!bar.folds) return;
          e.preventDefault();
          flushSync(fold);
          plus.current?.focus();
        }}
      >
        {dropping && <div className="drop-cover">{tr("松开添加附件")}</div>}
        <div className="qa-field">
          <StagedFiles files={staged} unseen={hidden} toVision={toVision} onRemove={draft.unstage} />
          {!ai && <SetChips set={set} due={due} board={board} now={now} onOpen={openChip} onClear={clearChip} onToday={early && !lines ? (today) => keepSet({ ...set, today }) : undefined} />}
          {/* A title pasted on many lines is joined into one, unless each is to be a task. */}
          {lines && (
            <div className="set-chips">
              {[false, true].map((chained) => (
                <button key={`${chained}`} type="button" className="set-chip ghost turn" onMouseDown={(e) => e.preventDefault()} onClick={() => split(lines, chained)}>
                  {chained && <Icon of={Link} size={14} />}
                  {chained ? tr("拆成 {{count}} 项并串联", { count: lines.length }) : tr("拆成 {{count}} 项", { count: lines.length })}
                </button>
              ))}
            </div>
          )}
          {completion.around(
            <div className="qa-input">
              {marks.length > 0 && <Marked text={title} spans={marks} scroller={scroller} />}
              <textarea
                {...completion.props}
                onPaste={draft.onPaste}
                // A tap into the time recognized leaves it as words, in this draft.
                onClick={({ currentTarget: { selectionStart: a, selectionEnd: b } }) => written && a === b && a > written.from && a < written.to && asWords(written)}
                onScroll={(e) => scroller.current && (scroller.current.scrollTop = e.currentTarget.scrollTop)}
                ref={area}
                rows={1}
                value={title}
                onFocus={() => (setInField(true), title === "" && prefill && edit(prefill))}
                onBlur={() => (setInField(false), completion.props.onBlur())}
                onChange={({ target: { value } }) => (ai ? edit(value) : edit(oneLine(value), linesIn(value)), completion.look())}
                onKeyDown={(e) => completion.key(e) || send(e)}
                placeholder={when ? /^\d/.test(when) ? tr("添加到 {{when}}", { when }) : tr("添加到{{when}}", { when }) : ai ? tr("交给 AI 添加事项") : tr("添加事项")}
                autoComplete="off"
                enterKeyHint={ai ? undefined : "done"}
                aria-label={ai ? tr("交给 AI 添加的内容") : when ? tr("新事项标题，截止{{when}}", { when }) : tr("新事项标题")}
              />
            </div>,
          )}
        </div>
        {layered ? (
          <div className="qa-row" inert={shut}>
            <div className="qa-row-in">
              <div className="qa-btns">
                {button.files}
                {button.ai}
                {button.due}
                {button.full}
                {button.expand}
              </div>
              <div className="qa-btns">
                {button.folder}
                {button.send}
              </div>
            </div>
          </div>
        ) : (
          <div className="qa-side">
            {button.expand}
            <div className="qa-btns">
              {button.files}
              {button.ai}
              {button.due}
              {button.full}
              {button.folder}
              {button.send}
            </div>
          </div>
        )}
      </form>
      {expanded && (
        <AiEditor
          text={title}
          staged={staged}
          unseen={hidden}
          toVision={toVision}
          onPaste={draft.onPaste}
          onEdit={edit}
          onUnstage={draft.unstage}
          onEnter={send}
          onSubmit={() => !empty && organize() && closeTo(setExpanded)}
          onClose={() => closeTo(setExpanded)}
          clip={button.files}
        >
          {button.folder}
          {button.send}
        </AiEditor>
      )}
      {full && (
        <NewTaskPage
          title={title}
          onTitle={edit}
          set={set}
          onSet={keepSet}
          due={dueAdded}
          onDates={fixDates}
          starred={starred}
          onStar={() => keepSet({ ...set, starred: starred === (adds.starred ?? false) ? !starred : undefined })}
          into={goes}
          onFolder={opens ? () => setPicking(true) : undefined}
          onDating={setDating}
          staged={staged}
          onStage={(list) => void draft.addFiles(list)}
          onUnstage={draft.unstage}
          canAdd={!blank(title)}
          onAdd={() => add() && closeTo(setFull)}
          onClose={() => closeTo(setFull)}
        />
      )}
      {dating && (
        <DatesEditor
          task={{ due: dueAdded ?? null, ...(set.due_after && { due_after: set.due_after }), start: set.start ?? null, start_time: set.start_time, start_reminders: set.start_reminders, remind_at: set.remind_at }}
          tab={dating}
          prereqs={!!set.before?.length}
          endedAs={null}
          adding={{ day: dueOn, time: at?.time }}
          onSave={fixDates}
          onClose={() => setDating(null)}
        />
      )}
      {picking && <FolderPicker mode="add" top={inCard ? undefined : (folder ?? undefined)} current={into} onPick={pickInto} onClose={() => setPicking(false)} />}
    </>
  );
}
