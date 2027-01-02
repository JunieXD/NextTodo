// What is in the quick add bar and not added yet (sync/drafts.ts): its text, what is set for the task besides, and the files staged with it.

import { type ClipboardEvent, useEffect, useEffectEvent, useMemo, useState, useSyncExternalStore } from "react";
import { setAiMode, aiSetUp } from "../ai";
import { app, beside } from "../api/http";
import { inPanel, widgetLabel } from "../desktop";
import { type Dropped, filesPasted, plan } from "../attach";
import { isFolderFile } from "../folder-file";
import { appended, linesIn, oneLine } from "../domain/text";
import { tr } from "../i18n";
import { takeShared } from "../mobile/shared";
import { offerFolder } from "../offered-folders";
import { useSession } from "../session";
import { DRAFT, type Setting, type Staged, draft, draftIn, draftsOf, keepDraft, keepSetting, keepStaged, onDrafts, setting, stagedFiles } from "../sync/drafts";
import { dropFiles } from "../sync/files";
import { useFeedback } from "../ui/feedback";
import { useKeepFiles, useLinkDropped } from "./attachments";
import { takeAgreed } from "./clipboard-offers";

/** `files` without the folders' files among them, which are offered to be imported instead (docs/design/folder-file.md#直接打开文件):
 * where the page can ask, in the main window. */
function notFolders(files: File[]): File[] {
  if (inPanel || beside) return files;
  for (const f of files) if (isFolderFile(f)) offerFolder({ name: f.name, read: () => Promise.resolve(f) });
  return files.filter((f) => !isFolderFile(f));
}

/** Where this window's draft is kept: a desktop widget's apart from the others', as it stays in sight while they are typed in. */
export const PLACE = widgetLabel ?? DRAFT;

/** Puts what another app shared (`takeShared`), or on the desktop what the user agreed to add from the
 * clipboard (docs/desktop.md#剪贴板里的事项), into the draft: the text after what it has, and
 * the files staged. Such text goes to AI organizing where it is on (`aiOn`) and set up, being a passage or
 * a screenshot more often than a title. */
export async function takeSharedInto(user: string, aiOn: boolean, keepFiles: ReturnType<typeof useKeepFiles>, snack: (text: string) => void) {
  const { text, files, errors } = app === "desktop" ? { text: takeAgreed(), files: [], errors: [] } : await takeShared();
  for (const e of errors) snack(e);
  const attached = notFolders(files);
  if (!text && !attached.length) return;
  const ai = aiOn && (await aiSetUp(user));
  await setAiMode(ai);
  if (text) keepDraft(user, PLACE, [draft(user, PLACE), ai ? text : oneLine(text)].filter(Boolean).join(ai ? "\n" : " "));
  const kept = await keepFiles(plan(attached, stagedFiles(user, PLACE).map((f) => f.name), snack));
  if (kept.length) keepStaged(user, PLACE, [...stagedFiles(user, PLACE), ...kept]);
}

/** The draft, in the bar on the page `here` (`pageOf`); `start`, the text it starts from there. */
export function useAddDraft(here: string, start: string) {
  const me = useSession().user.id;
  const { snack } = useFeedback();
  const kept = useSyncExternalStore(onDrafts, () => draftsOf(me));
  const { text, files: staged, set } = useMemo(() => draftIn(kept, PLACE), [kept]);
  // What it starts from is this page's, and nothing to go on with on another: not kept.
  const [started, setStarted] = useState(false);
  const title = text || (started ? start : "");
  const keepFiles = useKeepFiles();
  const linkDropped = useLinkDropped();
  const keepSet = (s: Setting) => keepSetting(me, PLACE, s);
  const idle = (title === "" || title === start) && !staged.length && Object.entries(set).every(([k, v]) => k === "plain" || k === "into" || v === null);
  // Picked with nothing in the box, a folder was for that page, which has it kept too (add-to.ts): gone as the box is another's.
  const elsewhere = idle && set.into !== undefined && set.into.on !== here;
  const left = useEffectEvent(() => keepSet({ ...set, into: undefined }));
  useEffect(() => {
    if (elsewhere) left();
  }, [elsewhere]);
  /** Puts `text` in the box, `pasted` on several lines if so. */
  const edit = (text: string, pasted?: string[] | null) => {
    setStarted(text === start);
    keepDraft(me, PLACE, text === start ? "" : text);
    // Times left as words, and a due cleared, are about the text then: deleted and written again, a time is read
    // again, rather than the box going on ignoring it unseen.
    const cleared = text === "" || text === start;
    const plain = cleared ? [] : (set.plain ?? []).filter((w) => text.includes(w));
    const due = cleared && set.due === null && !set.due_after ? undefined : set.due;
    const today = set.today && !cleared;
    const lines = pasted ?? undefined;
    if (plain.length !== (set.plain?.length ?? 0) || due !== set.due || today !== set.today || lines !== set.lines) keepSet({ ...set, plain, due, today, lines });
  };
  const stage = (files: Staged[]) => keepStaged(me, PLACE, files);
  const addFiles = async (given: File[]) => {
    const files = notFolders(given);
    if (!files.length) return;
    const kept = await keepFiles(plan(files, staged.map((f) => f.name), snack));
    // As they are now: more may have come meanwhile. None once signed out, when the drafts are gone.
    if (kept.length) stage([...stagedFiles(me, PLACE), ...kept]);
  };
  return {
    title,
    edit,
    /** What is set for the task besides its title (docs/ui.md#其他). */
    set,
    keepSet,
    staged,
    /** Whether nothing is in it to add. */
    idle,
    /** The folder picked for what is in it, whichever page that was on; with nothing in it, only on that page. */
    picked: elsewhere ? undefined : set.into?.folder,
    /** Pasted, or written for AI organizing, on several lines, and nothing else set: each. */
    lines: !staged.length && Object.keys(set).every((k) => ["lines", "plain", "into"].includes(k)) ? (set.lines ?? linesIn(title)) : null,
    addFiles,
    unstage(f: Staged) {
      stage(staged.filter((s) => s.id !== f.id));
      void dropFiles(me, [f.id]);
    },
    /** What pasting files does in the box's text. */
    onPaste(e: ClipboardEvent) {
      const list = filesPasted(e.clipboardData);
      if (!list.length) return;
      e.preventDefault();
      void addFiles(list);
    },
    /** Takes what is dropped in: folders are linked in the description (docs/ui/attachments.md), as it is kept by then; not
     * for AI organizing (`ai`), which reads the text and the files. */
    drop({ files, folders }: Dropped, ai: boolean) {
      void addFiles(files);
      if (ai && folders.length) return snack(tr("文件夹不能作为附件"));
      linkDropped(folders, (links) => {
        const s = setting(me, PLACE);
        const c = appended(s.description ?? "", links);
        if (!c.ok) return snack(c.error);
        keepSet({ ...s, description: c.value });
        snack(tr("已在描述中添加链接"));
      });
    },
    /** Takes what another app shared, or the clipboard's text agreed to. */
    takeShared: (aiOn: boolean) => takeSharedInto(me, aiOn, keepFiles, snack),
    /** Whether the files staged can go; one the server turned down has to be taken out first. */
    canSend() {
      const refused = staged.find((f) => f.error);
      if (refused) snack(tr("“{{name}}”上传失败，请移除后再提交", { name: refused.name }));
      return !refused;
    },
    /** Gone with what was added. */
    clear() {
      edit(start);
      stage([]);
      keepSet({});
    },
  };
}
