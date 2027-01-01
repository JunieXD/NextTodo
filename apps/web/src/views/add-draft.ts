// What is in an add box and not added yet (sync/drafts.ts), as the box at `place` has it: its text, what is set for the
// task besides, and the files staged with it.

import { type ClipboardEvent, useCallback, useEffect, useState } from "react";
import { setAiMode, aiSetUp } from "../ai";
import { app, beside } from "../api/http";
import { inPanel } from "../desktop";
import { type Dropped, filesPasted, plan } from "../attach";
import { isFolderFile } from "../folder-file";
import { appended, linesIn, oneLine } from "../domain/text";
import { tr } from "../i18n";
import { takeShared } from "../mobile/shared";
import { offerFolder } from "../offered-folders";
import { useSession } from "../session";
import { type Setting, type Staged, draft, keepDraft, keepSetting, keepStaged, onDrafts, setting, stagedFiles } from "../sync/drafts";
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

/** Puts what another app shared (`takeShared`), or on the desktop what the user agreed to add from the
 * clipboard (docs/desktop.md#剪贴板里的事项), into the add box at `place`: the text after what it has, and
 * the files staged. Such text goes to AI organizing where it is on (`aiOn`) and set up, being a passage or
 * a screenshot more often than a title. */
export async function takeSharedInto(user: string, place: string, aiOn: boolean, keepFiles: ReturnType<typeof useKeepFiles>, snack: (text: string) => void) {
  const { text, files, errors } = app === "desktop" ? { text: takeAgreed(), files: [], errors: [] } : await takeShared();
  for (const e of errors) snack(e);
  const attached = notFolders(files);
  if (!text && !attached.length) return;
  const ai = aiOn && (await aiSetUp(user));
  await setAiMode(ai);
  if (text) keepDraft(user, place, [draft(user, place), ai ? text : oneLine(text)].filter(Boolean).join(ai ? "\n" : " "));
  const kept = await keepFiles(plan(attached, stagedFiles(user, place).map((f) => f.name), snack));
  if (kept.length) keepStaged(user, place, [...stagedFiles(user, place), ...kept]);
}

/** The box's draft; `start`, the text it starts from. */
export function useAddDraft(place: string, start: string) {
  const me = useSession().user.id;
  const { snack } = useFeedback();
  const [title, setTitle] = useState(() => draft(me, place));
  const [set, setSet] = useState(() => setting(me, place));
  const [staged, setStaged] = useState(() => stagedFiles(me, place));
  const keepFiles = useKeepFiles();
  const linkDropped = useLinkDropped();
  // An AI job turned down comes back here, also from another tab; the box of another tab is kept too.
  const reload = useCallback(() => {
    setTitle(draft(me, place));
    setStaged(stagedFiles(me, place));
    setSet(setting(me, place));
  }, [me, place]);
  useEffect(() => onDrafts(reload), [reload]);
  const keepSet = (s: Setting) => setSet(keepSetting(me, place, s));
  /** Puts `text` in the box, `pasted` on several lines if so. */
  const edit = (text: string, pasted?: string[] | null) => {
    setTitle(text);
    keepDraft(me, place, text);
    // Times left as words, and a due cleared, are about the text then: deleted and written again, a time is read
    // again, rather than the box going on ignoring it unseen.
    const cleared = text === "" || text === start;
    const plain = cleared ? [] : (set.plain ?? []).filter((w) => text.includes(w));
    const due = cleared && set.due === null && !set.due_after ? undefined : set.due;
    const today = set.today && !cleared;
    const lines = pasted ?? undefined;
    if (plain.length !== (set.plain?.length ?? 0) || due !== set.due || today !== set.today || lines !== set.lines) keepSet({ ...set, plain, due, today, lines });
  };
  const stage = (files: Staged[]) => {
    setStaged(files);
    keepStaged(me, place, files);
  };
  const addFiles = async (given: File[]) => {
    const files = notFolders(given);
    if (!files.length) return;
    const kept = await keepFiles(plan(files, staged.map((f) => f.name), snack));
    // As they are now: more may have come meanwhile. None once signed out, when the drafts are gone.
    if (kept.length) stage([...stagedFiles(me, place), ...kept]);
  };
  return {
    title,
    edit,
    /** What is set for the task besides its title (docs/ui.md#其他). */
    set,
    keepSet,
    staged,
    /** Whether nothing is in it to add. */
    idle: (title === "" || title === start) && !staged.length && Object.entries(set).every(([k, v]) => k === "plain" || v === null),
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
        const s = setting(me, place);
        const c = appended(s.description ?? "", links);
        if (!c.ok) return snack(c.error);
        keepSet({ ...s, description: c.value });
        snack(tr("已在描述中添加链接"));
      });
    },
    /** Takes what another app shared, or the clipboard's text agreed to. */
    takeShared: (aiOn: boolean) => takeSharedInto(me, place, aiOn, keepFiles, snack).then(reload),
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
