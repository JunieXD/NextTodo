// A task's details: title, folder, who is to do it, due date, description, attachments, what it
// waits for and what waits for it.

import { AppWindow, CalendarCheck, KeyRound, type LucideIcon, Star, User } from "lucide-react";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import type { Attachment } from "../api/types/Attachment";
import type { Completion } from "../api/types/Completion";
import type { Task } from "../api/types/Task";
import type { TaskId } from "../api/types/TaskId";
import type { TaskFields } from "../domain/apply";
import type { Board, Dated } from "../domain/board";
import { completionDateOps, completionTimeOps, lateness } from "../domain/calendar";
import { day, dueIn, formatDay, formatDue, formatMoment, isoDate, isoTime, spanIn, startLabel, took, upperFirst } from "../domain/dates";
import { type Dropped, draggingFiles, dropped, filesIn, reference } from "../attach";
import { inPanel, openMain } from "../desktop";
import { putOff } from "../domain/reschedule";
import { holds } from "../domain/search";
import { appended } from "../domain/text";
import { useCommit, useSession, useUndo, useView } from "../session";
import { Check } from "../ui/controls";
import { Modal, Tip, useFeedback } from "../ui/feedback";
import { RowFold } from "../ui/fold";
import { Hits, useLookedFor } from "../ui/hits";
import { useWide } from "../ui/hooks";
import { Icon, X } from "../ui/icons";
import { useKeyboardUp } from "../ui/keyboard";
import { OpenFully } from "../ui/Sheet";
import { useTaskActions } from "./actions";
import { useAddFiles, useAttachments, useLinkDropped } from "./attachments";
import { Calendar as DatePicker, TimeRow } from "./day-time";
import { DatesEditor } from "./due";
import { useTaskColor } from "./folder-look";
import { useMarks } from "./marks";
import { folderUrl, inMainWindow, useSelection } from "./nav";
import { FolderPicker, TaskPicker } from "./pickers";
import { dueClass } from "./rows";
import { AssigneePicker } from "./share";
import { TagPicker } from "./tags";
import { startTipSeen } from "./next-tips";
import { source, Title, DescriptionSection, DescriptionView } from "./detail-text";
import { FolderPath, PropChips } from "./detail-head";
import { tr } from "../i18n";
import { PluginPanels } from "./PluginPanels";
import { DetailBar } from "./detail-bar";
import { OwnButtons } from "./detail-buttons";
import { Adders, Links } from "./detail-links";
import { JobRows } from "./jobs";

const STATUS = { ready: tr("可做"), waiting: tr("等待中"), paused: tr("已暂停"), archived: tr("已归档"), done: tr("已完成"), dropped: tr("已放弃") };

type Panel = "folder" | "tags" | "assignees" | "start" | "from" | "due" | "pred" | "succ" | "completions" | "doneAt" | null;

/** `后续“开会”11月30日 14:00 开始`: the task after one that it is to make, by the start of its span or its due date. */
function byLabel(by: Dated, now: Date): string {
  const f = by.due.from;
  const v = { title: by.title, when: formatDue(f ?? by.due, now) };
  if (f) return f.time ? tr("后续“{{title}}”{{when}} 开始", v) : tr("后续“{{title}}”{{when}}开始", v);
  return by.due.time ? tr("后续“{{title}}”{{when}} 截止", v) : tr("后续“{{title}}”{{when}}截止", v);
}

/** Who made a change, followed by a space before the Chinese. */
/** `创建于 11月2日 10:29`, `Bob 创建于 …`: when, and by whom when not the user themselves. */
function made(board: Board, user: string, via: string | null, at: number, now: Date) {
  const who = source(board, user, via);
  const when = formatMoment(at, now);
  return who ? tr("{{who}} 创建于 {{when}}", { who, when }) : tr("创建于 {{when}}", { when });
}

/** `，修改于 …`, `，Bob 修改于 …`. */
function edited(board: Board, user: string, via: string | null, at: number, now: Date) {
  const who = source(board, user, via);
  const when = formatMoment(at, now);
  return who ? tr("，{{who}} 修改于 {{when}}", { who, when }) : tr("，修改于 {{when}}", { when });
}

/** `closing`: the desktop pane is sliding away with this task still in it. Its panels close at once,
 * so their focus trap does not hold on to focus that has moved on, such as to a quick add. */
export function Detail({ id, now, closing, onClose }: { id: TaskId; now: Date; closing?: boolean; onClose?: () => void }) {
  const { select } = useSelection();
  // Opened from the one before, as what that waits for or what waits for it: it comes in from there.
  const [went, setWent] = useState<{ to: TaskId; dir: "pred" | "succ" } | null>(null);
  const go = (to: Task, dir: "pred" | "succ") => {
    setWent({ to: to.id, dir });
    select(to.id);
  };
  return <TaskDetail key={id} id={id} now={now} closing={closing} onClose={onClose} from={went?.to === id ? went.dir : undefined} onGo={go} />;
}

function TaskDetail({ id, now, closing, onClose, from, onGo }: { id: TaskId; now: Date; closing?: boolean; onClose?: () => void; from?: "pred" | "succ"; onGo(t: Task, dir: "pred" | "succ"): void }) {
  const { board } = useView();
  const t = board.task(id);
  const { pop, was, leaving } = useMarks();
  const actions = useTaskActions();
  const asked = board.snapshot.ai_jobs.filter((j) => j.tasks?.includes(id));
  const color = useTaskColor();
  const commit = useCommit();
  const { snack } = useFeedback();
  const [location] = useLocation();
  const wide = useWide();
  const [panel, setPanel] = useState<Panel>(null);
  const update = (fields: TaskFields) => commit([{ op: "task.update", id, ...fields }]);
  const { store } = useSession();
  const undo = useUndo();
  /** Puts text where the description is being edited, while it is. */
  const editing = useRef<((text: string) => boolean) | null>(null);
  /** Puts `text` in the description, saying so with `done`: where it is being edited, else on a line of
   * its own after what is there. */
  const put = (text: string, done: string) => {
    if (editing.current) {
      if (!editing.current(text)) return;
    } else {
      // Deleted meanwhile, as while the files were being picked.
      const task = store.getView().board.task(id);
      if (!task) return snack(tr("该事项已删除"));
      const c = appended(task.description, text);
      if (!c.ok) return snack(c.error);
      if (!update({ description: c.value })) return;
    }
    snack(done);
  };
  const refer = (a: Attachment) => put(reference(a), tr("已在描述中引用"));
  const link = (links: string) => put(links, tr("已在描述中添加链接"));
  const addFiles = useAddFiles();
  const add = (files: File[]) => addFiles(id, files);
  // In a folder shared with the user only to view: everything shows, nothing changes; a panel open
  // when it came to be so closes.
  const viewing = !!t && !board.editable(t.folder_id);
  const listed = !!t && board.shows(t.folder_id, "tree");
  if ((closing || viewing) && panel) setPanel(null);
  const attachments = useAttachments(id, refer, !viewing);
  const linkDropped = useLinkDropped();
  const take = ({ files, folders }: Dropped) => {
    if (files.length) void add(files);
    linkDropped(folders, link);
  };
  const dropping = useFileDrop(id, viewing ? null : take);
  const keyboard = useKeyboardUp();
  const top = useRef<HTMLDivElement>(null);
  const scroller = () => top.current!.closest(".sheet-scroll, .pane-inner")!;
  useLayoutEffect(() => {
    scroller().scrollTop = 0;
  }, []);
  const looked = useLookedFor();
  const openFully = useContext(OpenFully);
  /** What it was opened for, to go to as the description is there: no more once that was edited, and is shown again. */
  const sought = useRef(looked);
  /** Scrolls to the first place in the description of what a search found the task by that its title doesn't have, where that is far down,
   * with what comes before it in sight too. On a phone it opens fully for that. */
  const toSought = () => {
    const words = sought.current?.words.filter((w) => !holds(t!.title, w)) ?? [];
    const hit = [...top.current!.querySelectorAll(".md .hit")].find((h) => words.some((w) => h.textContent!.toLowerCase().includes(w)));
    if (!hit) return;
    openFully();
    // By how far apart the two are, the panel sliding in still.
    const { top: from, height } = scroller().getBoundingClientRect();
    const down = hit.getBoundingClientRect().top - from;
    if (down > height * 0.7) scroller().scrollTop += down - height / 3;
  };
  if (!t) return <div className="detail-empty">{tr("该事项已删除")}</div>;
  const status = board.status(t);
  // A repeating task's time just done stays done a moment in the check, which takes it back (docs/ui.md#交互细节).
  const ghost = !leaving.has(id) && was.get(id);
  const shown = ghost ? "done" : status;
  const shared = board.sharedRoot(t.folder_id);
  // None while put aside, nor overdue (docs/design.md#暂停); till the start of a span, till then.
  const countdown = t.due && board.active(t) ? (spanIn(t.due, now, status === "ready") ?? dueIn(t.due, now)) : null;
  // The deadline of a task after it that it is to make (docs/design/dates.md#后续的截止).
  const by = board.dueBy().get(t.id);
  const spent = took(t);
  const lastDone = store.lastDone(t);
  // The times a repeating task was done, also once it no longer repeats.
  const done = board.completionsOf(t);
  const today = board.doneToday(t, isoDate(now));
  const record = (t.due?.repeat || done) && (
    <Prop
      icon={CalendarCheck}
      label={tr("完成记录")}
      value={completionsLabel(done, today, now)}
      cls={done ? "" : "muted"}
      onClick={done && !viewing ? () => setPanel("completions") : undefined}
    />
  );

  const toggle = viewing || (ghost && !lastDone) ? undefined : () => actions.toggle(ghost || t);
  const [before, after] = [board.before(t), board.after(t)];

  return (
    <div ref={top} className={`detail${keyboard ? "" : " barred"}${from ? ` from-${from}` : ""}`} {...dropping.handlers}>
      {dropping.on && <div className="drop-cover">{tr("松开添加附件")}</div>}
      <div className="d-body">
      <div className="d-crumb" data-drag>
        <FolderPath
          board={board}
          folder={t.folder_id}
          // Out of the folder tree, it can't be moved, nor shown in its folder (docs/design/plugins/folders.md).
          onClick={viewing || !listed ? undefined : () => setPanel("folder")}
          // On a phone, not while the folder is the page under the details.
          onReveal={listed && (wide || location !== folderUrl(t.folder_id)) ? () => actions.reveal(t) : undefined}
        />
        <OwnButtons task={t} now={now} actions={actions} />
        <Tip label={t.starred ? tr("取消标星") : tr("标星")}>
          <button className={t.starred ? "icon-btn d-star on" : "icon-btn d-star"} aria-pressed={!!t.starred} disabled={viewing} onClick={() => actions.star(t)}>
            <Icon of={Star} />
          </button>
        </Tip>
        {t.number > 0 && <span className="d-number">{board.label(t)}</span>}
        {inPanel && (
          <Tip label={tr("在主窗口打开")}>
            <button className="icon-btn" onClick={() => void openMain(inMainWindow(location, t.id))}>
              <Icon of={AppWindow} />
            </button>
          </Tip>
        )}
        {onClose && (
          <Tip label={tr("关闭")}>
            <button className="icon-btn" onClick={onClose}>
              <Icon of={X} />
            </button>
          </Tip>
        )}
      </div>
      <Links dir="pred" task={t} list={before} board={board} now={now} onOpen={(o) => onGo(o, "pred")} onRemove={viewing ? undefined : (o) => actions.unlink(o.id, t.id)} />
      <div className={["d-head", after.length && "to", status === "ready" && "live"].filter(Boolean).join(" ")} data-drag>
        <span className="d-check">
          <Check
            status={t.paused ? "paused" : shown}
            color={color(t)}
            large
            pop={pop.has(t.id)}
            label={ghost ? tr("撤销上一次完成") : undefined}
            onToggle={toggle}
          />
        </span>
        <div className="d-title-wrap">
          {viewing ? (
            <h2 className="d-title">
              <Hits q={looked} text={t.title} read />
            </h2>
          ) : (
            <Title key={t.id} task={t} looked={looked} onSave={(title) => update({ title })} />
          )}
          <div className="d-status">
            <span className={`pill ${shown}`}>{STATUS[shown]}</span>
            {/* What it waits for. */}
            {status === "waiting" && board.waitingOn(t) > 0 && <span>{tr("尚有 {{count}} 项前置未完成", { count: board.waitingOn(t) })}</span>}
            {status === "waiting" && board.notStarted(t) && <span>{upperFirst(startLabel(t.start!, t.start_time, now))}</span>}
            {t.paused &&
              (viewing ? (
                t.pause_note && <span>{t.pause_note}</span>
              ) : (
                <button type="button" className="d-note" aria-label={t.pause_note && `${tr("在等什么")} ${t.pause_note}`} onClick={() => actions.notePause(t)}>
                  {t.pause_note ?? tr("写上在等什么")}
                </button>
              ))}
            {countdown && <span className={dueClass(board, t, now) === "overdue" ? "overdue" : undefined}>{countdown}</span>}
            {today && <span>{tr("今天已完成")}</span>}
            {spent && <span>{tr("用时 {{v1}}", { v1: spent })}</span>}
            {by &&
              (t.due ? (
                <>
                  <span className="m-warn">
                    {by.due.from
                      ? tr("晚于后续“{{title}}”的开始（{{v1}}）", { title: by.title, v1: formatDue(by.due.from, now) })
                      : tr("晚于后续“{{title}}”的截止（{{v1}}）", { title: by.title, v1: formatDue(by.due, now) })}
                  </span>
                  {!viewing && putOff(board, t) && (
                    <button type="button" className="d-note" onClick={() => actions.putOffAfter(t)}>
                      {tr("后续一并顺延")}
                    </button>
                  )}
                </>
              ) : (
                <span>{byLabel(by, now)}</span>
              ))}
            {t.due?.repeat?.moved_from && <span>{tr("仅修改本次，原为{{v1}}", { v1: formatDue({ date: t.due.repeat.moved_from }, now) })}</span>}
          </div>
          {/* Anew for another task, as on a phone: its reminders' menu and dialog are this one's. */}
          <PropChips key={`${t.id} chips`} board={board} task={t} now={now} shared={!!shared} onOpen={viewing ? undefined : setPanel} update={update} onNotLater={() => actions.remindLater(t, null)} />
        </div>
      </div>
      <Links dir="succ" task={t} list={after} board={board} now={now} onOpen={(o) => onGo(o, "succ")} onRemove={viewing ? undefined : (o) => actions.unlink(t.id, o.id)} />
      {/* AI at work on it (docs/ai.md#ai-修改). */}
      {asked.length > 0 && (
        <div className="group d-jobs">
          <JobRows jobs={asked} board={board} within />
        </div>
      )}

      {viewing ? (
        <DescriptionView text={t.description} attachments={board.attachments(t.id)} onAttachment={attachments.open} looked={looked} onShown={toSought} />
      ) : (
        <DescriptionSection
          key={t.id}
          task={t}
          attachments={board.attachments(t.id)}
          onEditing={(insert) => {
            editing.current = insert;
            sought.current = null;
          }}
          onSave={(description) => update({ description })}
          onFiles={add}
          onAttachment={attachments.open}
          looked={looked}
          onShown={toSought}
        />
      )}
      {!viewing && <Adders before={() => setPanel("pred")} after={() => setPanel("succ")} files={{ onAdd: add, onLink: link }} />}

      {attachments.section}
      <PluginPanels at="detail" task={t.id} />

      <p className="provenance">
        <Icon of={t.created_via ? KeyRound : User} size={14} />
        {made(board, t.created_by, t.created_via, t.created_at, now)}
        {t.updated_at !== t.created_at && edited(board, t.updated_by, t.updated_via, t.updated_at, now)}
      </p>
      {record && <div className="group record">{record}</div>}
      </div>
      <DetailBar
        task={t}
        now={now}
        actions={actions}
        away={keyboard}
        onSave={viewing ? undefined : onClose}
        onMove={viewing || !listed ? undefined : () => setPanel("folder")}
      />

      {panel === "folder" && (
        <FolderPicker
          mode="move"
          current={t.folder_id}
          onPick={(f) => actions.move(t, f)}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "tags" && <TagPicker tasks={[t]} onTag={(name, on) => !!update(on ? { tag: [name] } : { untag: [name] })} onClose={() => setPanel(null)} />}
      {panel === "assignees" && shared && (
        <AssigneePicker
          folder={shared}
          chosen={t.assignees}
          onToggle={(user, on) => update(on ? { assign: [user] } : { unassign: [user] })}
          onClose={() => setPanel(null)}
        />
      )}
      {(panel === "due" || panel === "from" || panel === "start") && (
        <DatesEditor
          task={t}
          tab={panel}
          prereqs={board.before(t).length > 0}
          endedAs={status === "done" || status === "dropped" ? STATUS[status] : null}
          onSave={(f) => update(f) && f.start && startTipSeen(board.me)}
          onClose={() => setPanel(null)}
        />
      )}
      {(panel === "pred" || panel === "succ") && (
        <TaskPicker
          link={{ task: t, dir: panel, onCreate: (title, folder) => actions.linkNew(t, panel, title, folder) }}
          onPick={(o) => (panel === "pred" ? actions.link(o.id, t.id) : actions.link(t.id, o.id))}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "doneAt" && t.done_at !== null && (
        <DoneAtEditor at={t.done_at} dropped={t.dropped} now={now} onClose={() => setPanel(null)} onSave={(done_at) => {
          if (done_at === t.done_at) return;
          const r = commit(completionTimeOps(board, t, done_at));
          if (r) snack({ text: t.dropped ? tr("已修改放弃时间") : tr("已修改完成时间"), action: tr("撤销"), onAction: () => undo(r.id) });
        }} />
      )}
      {panel === "completions" && done && (
        <Completions records={board.completions(t.id).filter((c) => !c.deleted)} count={done.count} now={now} onClose={() => setPanel(null)} onSave={(c, done) => {
          if (c.done === done) return;
          const r = commit(completionDateOps(board, t, c, done));
          if (r) snack({ text: tr("已修改完成日期"), action: tr("撤销"), onAction: () => undo(r.id) });
        }} />
      )}
    </div>
  );
}

function DoneAtEditor({ at, dropped, now, onSave, onClose }: { at: number; dropped: boolean; now: Date; onSave(at: number): void; onClose(): void }) {
  const [date, setDate] = useState(() => isoDate(new Date(at)));
  const [time, setTime] = useState(() => isoTime(new Date(at)));
  const today = isoDate(now);
  const [error, setError] = useState(false);
  const save = () => {
    const picked = new Date(`${date}T${time}`).getTime();
    if (picked > Date.now()) return setError(true);
    onSave(date === isoDate(new Date(at)) && time === isoTime(new Date(at)) ? at : picked);
    onClose();
  };
  return (
    <Modal title={dropped ? tr("放弃时间") : tr("完成时间")} onClose={onClose} footer={
      <>
        {error && <p className="form-error" role="alert">{tr("时间不能晚于当前时间")}</p>}
        <button className="filled-btn" onClick={save}>{tr("保存")}</button>
      </>
    }>
      <DatePicker value={date} max={today} onChange={(d) => {
        setDate(d);
        if (d === today && time > isoTime(now)) setTime(isoTime(now));
        setError(false);
      }} />
      <div className="group">
        <TimeRow value={time} max={date === today ? isoTime(now) : undefined} onChange={(t) => {
          if (date === today && t > isoTime(now)) return setError(true);
          setTime(t);
          setError(false);
        }} />
      </div>
    </Modal>
  );
}

/** How many of the times a repeating task was done are listed, the rest folded away under them: a daily one has hundreds in a year. */
const LATEST = 20;

/** The times a repeating task was done, the latest first, `count` in all: those done before there were
 * records are only counted. */
function Completions({ records, count, now, onClose, onSave }: { records: Completion[]; count: number; now: Date; onClose(): void; onSave(record: Completion, date: string): void }) {
  const [editing, setEditing] = useState<Completion | null>(null);
  const [date, setDate] = useState("");
  const [all, setAll] = useState(false);
  if (editing) {
    return (
      <Modal title={tr("完成日期")} onClose={() => setEditing(null)}>
        <DatePicker value={date} max={isoDate(now)} onChange={setDate} onPicked={(picked) => {
          onSave(editing, picked);
          setEditing(null);
        }} />
      </Modal>
    );
  }
  const unrecorded = count - records.length;
  const row = (c: Completion) => (
    <button key={`${c.due} ${c.again}`} className="row prop" onClick={() => { setEditing(c); setDate(c.done); }}>
      <div className="row-inner controls">
        <span className="row-name">{upperFirst(formatDay(day(c.done).getTime(), now))}</span>
        <span className="row-value">
          {tr("截止{{v1}} · {{v2}}", { v1: formatDue({ date: c.due }, now), v2: lateness(c) })}
        </span>
      </div>
    </button>
  );
  const earlier = records.slice(LATEST);
  return (
    <Modal title={tr("完成记录")} onClose={onClose}>
      <div className="group">
        {records.slice(0, LATEST).map(row)}
        {earlier.length > 0 && (
          <RowFold label={tr("更早的 {{count}} 次", { count: earlier.length })} open={all} onToggle={() => setAll(!all)}>
            {earlier.map(row)}
          </RowFold>
        )}
      </div>
      {unrecorded > 0 && <p className="group-note">{tr("更早的 {{count}} 次无记录", { count: unrecorded })}</p>}
    </Modal>
  );
}

/** A property of the task; one without `onClick` is only shown. */
function Prop({ icon, label, value, cls = "", onClick }: { icon: LucideIcon; label: string; value: string; cls?: string; onClick?(): void }) {
  const inner = (
    <div className="row-inner">
      <Icon of={icon} />
      <span className="row-name">{label}</span>
      <span className={`row-value long ${cls}`}>{value}</span>
    </div>
  );
  return onClick ? (
    <button className="row prop" onClick={onClick}>
      {inner}
    </button>
  ) : (
    <div className="row prop">{inner}</div>
  );
}

/** `共 12 次，上次是昨天`, `共 12 次，今天已完成`. */
function completionsLabel(done: Task["completions"], today: boolean, now: Date): string {
  if (!done) return tr("暂无完成记录");
  const { count, last } = done;
  return tr("共 {{count}} 次，{{v1}}", { count, v1: today ? tr("今天已完成") : tr("上次是{{v1}}", { v1: formatDay(day(last).getTime(), now) }) });
}

/** What is dropped on the details is for `take`, and files pasted while nothing that takes text has the
 * focus; while files are dragged over, `on`. One dropped in the description's editor goes there. None of
 * it without `take`, where the task can only be viewed. */
function useFileDrop(task: TaskId, take: ((d: Dropped) => void) | null) {
  const [on, setOn] = useState(false);
  // Entering a child of the details leaves the one before.
  const depth = useRef(0);
  const latest = useRef(take);
  useEffect(() => {
    latest.current = take;
  });
  const taking = take !== null;
  useEffect(() => {
    if (!taking) return;
    const paste = (e: ClipboardEvent) => {
      const files = filesIn(e.clipboardData);
      if (!files.length || (e.target as Element).closest("input, textarea, [contenteditable]")) return;
      e.preventDefault();
      latest.current?.({ files, folders: [] });
    };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, [task, taking]);
  // Not those over a dialog opened from here, which come by React's tree too: they are the quick add's.
  const ours = (e: React.DragEvent) => draggingFiles(e) && e.target instanceof Node && e.currentTarget.contains(e.target);
  const handlers = {
    onDragEnter: (e: React.DragEvent) => {
      if (!ours(e)) return;
      depth.current++;
      setOn(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (ours(e) && --depth.current === 0) setOn(false);
    },
    onDragOver: (e: React.DragEvent) => ours(e) && e.preventDefault(),
    onDrop: (e: React.DragEvent) => {
      if (!ours(e)) return;
      depth.current = 0;
      setOn(false);
      const d = dropped(e.dataTransfer);
      // The description's editor has taken the files.
      const taken = e.defaultPrevented;
      e.preventDefault();
      latest.current?.(taken ? { files: [], folders: d.folders } : d);
    },
  };
  return { on, handlers: taking ? handlers : {} };
}
