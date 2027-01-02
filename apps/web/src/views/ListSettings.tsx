// How lists behave (docs/ui/settings.md): done tasks kept, where quick add puts tasks and where new ones go
// in a list, whether changes come with a snackbar to undo them, what swiping a task does, and the keys
// that send.

import { useState } from "react";
import { harmonyComputer, phoneApp } from "../api/http";
import type { FolderId } from "../api/types/FolderId";
import type { NewTasks } from "../api/types/NewTasks";
import { keep, useKept } from "../kept";
import { type BarFolded, useBarFolded, useBlankCloses } from "../prefs";
import { useBuiltIn, usePrefs, useSetPrefs, useView } from "../session";
import { Action, Seg, Select, Stepper, Switch } from "../ui/controls";
import { UNDO_SNACKS } from "../ui/feedback";
import { useEditTwice } from "../ui/edit-tap";
import { useMedia, useThreeColumns, useWide } from "../ui/hooks";
import { useEnterSends } from "../ui/keys";
import { fixedAddTo, pickAddTo, unpickAddTo, useAddTo } from "./add-to";
import { CLIPBOARD_OFFERS, offersClipboard } from "./clipboard-offers";
import { OwnButtonsRow } from "./detail-buttons";
import { FolderPicker } from "./pickers";
import type { SwipeAction } from "../plugins/api";
import { SWIPE_ACTIONS, useSwipeAction } from "../ui/swipe";
import { SWIPES } from "./rows";
import { tr } from "../i18n";

/** How the lists keep what is done, where quick add puts a task and where new tasks go in a list, whether
 * changes come with a snackbar to undo them, what swiping a task does where there is touch, and which keys
 * send AI organizing's text. */
export function Lists() {
  const prefs = usePrefs();
  const keepDone = prefs.keep_done ?? 0;
  const [undoSnacks, keepUndoSnacks] = useKept(UNDO_SNACKS);
  const [blankCloses, keepBlankCloses] = useBlankCloses();
  const [three, wide] = [useThreeColumns(), useWide()];
  const setPrefs = useSetPrefs();
  const touch = useMedia("(any-pointer: coarse)");
  const ai = useBuiltIn("ai");
  return (
    <>
      <h2 className="group-title">{tr("已完成的事项")}</h2>
      <div className="group settings">
        <div className="row">
          <div className="row-inner">
            <span className="folder-main">
              <span>{tr("保留最近完成的")}</span>
              <span className="folder-sub full">{tr("在文件夹中完成后保留在原处，更早的移入“已完成”")}</span>
            </span>
            <Stepper label={tr("保留最近完成的事项数")} value={keepDone} min={0} max={20} onChange={(n) => setPrefs({ keep_done: n })} />
          </div>
        </div>
        <Select<"none" | "folders" | "all">
          look="row"
          label={tr("一串结束前保留在原处")}
          sub={tr("有先后关系的一串事项全部结束前，已完成的不收起")}
          items={[
            ["none", tr("不保留", { context: "chains" })],
            ["folders", tr("文件夹中")],
            ["all", tr("文件夹和“接下来”中")],
          ]}
          value={prefs.keep_chains === undefined ? "folders" : prefs.keep_chains ? "all" : "none"}
          onChange={(v) => setPrefs({ keep_chains: v === "folders" ? null : v === "all" })}
        />
        <Switch
          label={tr("重复事项做完后立即列出下一次")}
          sub={tr("关闭后，下一次从第二天起再出现在“接下来”中")}
          on={prefs.rest_repeats !== true}
          onChange={(on) => setPrefs({ rest_repeats: on ? null : true })}
        />
      </div>
      <h2 className="group-title">{tr("快速添加")}</h2>
      <AddTo />
      <FoldBar />
      {offersClipboard && <ClipboardSwitch />}
      <h2 className="group-title">{tr("新事项")}</h2>
      <div className="group">
        <div className="row">
          <div className="row-inner controls">
            {tr("位置")}
            <span className="row-value">
              <Seg<NewTasks>
                small
                label={tr("新事项的位置")}
                items={[
                  ["top", tr("最前")],
                  ["bottom", tr("最后")],
                ]}
                value={prefs.new_tasks ?? "top"}
                onChange={(to) => setPrefs({ new_tasks: to })}
              />
            </span>
          </div>
        </div>
      </div>
      <h2 className="group-title">{tr("撤销")}</h2>
      <div className="group">
        <Switch label={tr("提示条")} sub={tr("关闭后，可在“改动记录”中撤销")} on={undoSnacks !== "off"} onChange={(on) => keepUndoSnacks(on ? "on" : "off")} />
      </div>
      <EditTaps />
      <h2 className="group-title">{tr("详情")}</h2>
      <div className="group settings">
        <OwnButtonsRow />
        {three && wide && <Switch label={tr("点空白处收起")} sub={tr("点中栏的空白处时收起右边的详情")} on={blankCloses} onChange={keepBlankCloses} />}
      </div>
      {touch && <Swipes />}
      {(!phoneApp || harmonyComputer) && ai && <SendKeys />}
    </>
  );
}

/** How what is edited in place starts editing, on this device (ui/edit-tap.ts). */
function EditTaps() {
  const [twice, setTwice] = useEditTwice();
  return (
    <>
      <h2 className="group-title">{tr("编辑", { context: "group" })}</h2>
      <div className="group">
        <div className="row">
          <div className="row-inner controls">
            {tr("编辑标题和描述")}
            <span className="row-value">
              <Seg<"once" | "twice">
                small
                label={tr("编辑标题和描述")}
                items={[
                  ["once", tr("单击")],
                  ["twice", tr("双击")],
                ]}
                value={twice ? "twice" : "once"}
                onChange={(to) => setTwice(to === "twice")}
              />
            </span>
          </div>
        </div>
      </div>
      <p className="group-note">{tr("也用于文件夹的描述。选“双击”可避免勾选清单时误入编辑。")}</p>
    </>
  );
}

/** What swiping a task row to the left and to the right does, on this device (docs/ui.md#交互细节). */
function Swipes() {
  return (
    <>
      <h2 className="group-title">{tr("滑动事项")}</h2>
      <div className="group">
        <SwipeRow side="left" name={tr("左滑")} />
        <SwipeRow side="right" name={tr("右滑")} />
      </div>
    </>
  );
}

function SwipeRow({ side, name }: { side: "left" | "right"; name: string }) {
  const [action, setAction] = useSwipeAction(side);
  return (
    <Select<SwipeAction | "none">
      look="row"
      label={name}
      items={[["none", tr("无")], ...SWIPE_ACTIONS.map((a): [SwipeAction, string] => [a, SWIPES[a][1]])]}
      value={action ?? "none"}
      onChange={(to) => setAction(to === "none" ? null : to)}
    />
  );
}

/** Which keys send AI organizing's text, of many lines (docs/ui/settings.md). */
function SendKeys() {
  const [enterSends, setEnterSends] = useEnterSends();
  const mod = /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘ + Enter" : "Ctrl + Enter";
  return (
    <>
      <h2 className="group-title">{tr("AI 整理")}</h2>
      <div className="group">
        <div className="row">
          <div className="row-inner controls">
            {tr("发送键")}
            <span className="row-value">
              <Seg<"mod" | "enter">
                small
                label={tr("AI 整理的发送键")}
                items={[
                  ["mod", mod],
                  ["enter", "Enter"],
                ]}
                value={enterSends ? "enter" : "mod"}
                onChange={(to) => setEnterSends(to === "enter")}
              />
            </span>
          </div>
        </div>
      </div>
      <p className="group-note">{enterSends ? tr("Enter 发送，Shift + Enter 换行") : tr("Enter 换行，{{mod}} 发送", { mod })}</p>
    </>
  );
}

/** Which folder quick add puts a task in, outside a folder (docs/ui.md#其他). Fixing one picks it
 * first: without a pick, it stays as it was. */
function AddTo() {
  const { board } = useView();
  const fixed = fixedAddTo(board);
  const shown = { next: useAddTo(board, "next"), calendar: useAddTo(board, "calendar") };
  const [picking, setPicking] = useState(false);
  const gone = fixed !== undefined && !board.inTree(fixed);
  const setPrefs = useSetPrefs();
  const fix = (f: FolderId | null) => {
    unpickAddTo(board);
    setPrefs({ add_to: { folder: f } });
  };
  // The bars go on from the folder last picked as if it were the one they show now, so that they stay
  // as they are; unless that is their own default.
  const unfix = () => {
    for (const page of ["next", "calendar"] as const) {
      const f = shown[page];
      if (f !== undefined) pickAddTo(board.me, page, f);
    }
    setPrefs({ add_to: null });
  };
  return (
    <>
      <div className="group">
        <div className="row">
          <div className="row-inner controls">
            {tr("添加到")}
            <span className="row-value">
              <Seg<"last" | "fixed">
                small
                label={tr("快速添加到")}
                items={[
                  ["last", tr("上次选的")],
                  ["fixed", tr("固定的")],
                ]}
                value={fixed === undefined ? "last" : "fixed"}
                onChange={(to) => (to === "last" ? unfix() : setPicking(true))}
              />
            </span>
          </div>
        </div>
        {fixed !== undefined && <Action label={tr("文件夹", { context: "single" })} value={gone ? (board.archived(fixed) ? tr("已归档") : tr("已不在")) : board.folderName(fixed)} onClick={() => setPicking(true)} />}
      </div>
      <p className="group-note">
        {fixed === undefined
          ? tr("“接下来”和日历的快速添加栏各自使用上次选择的文件夹，文件夹页使用上次选择的子文件夹。")
          : gone
            ? tr("该文件夹已删除、归档或不再共享，恢复前改用默认位置，也可另选其他文件夹。")
            : tr("“接下来”和日历的快速添加栏始终使用该文件夹，在栏中临时选择的仅生效一次；文件夹页仍使用上次选择的子文件夹。")}
      </p>
      {picking && <FolderPicker mode="add" current={fixed} onPick={fix} onClose={() => setPicking(false)} />}
    </>
  );
}

/** Where the quick add bar is folded into a +, on this device (docs/ui.md#收起快速添加栏). */
function FoldBar() {
  const [folded, setFolded] = useBarFolded();
  return (
    <>
      <div className="group">
        <Select<BarFolded>
          look="row"
          label={tr("快速添加栏")}
          items={[
            ["nowhere", tr("始终显示")],
            ["calendar", tr("日历中收起")],
            ["everywhere", tr("所有页面收起")],
          ]}
          value={folded}
          onChange={setFolded}
        />
      </div>
      {folded !== "nowhere" && <p className="group-note">{tr("收起后点按 + 添加事项，点按别处再次收起。")}</p>}
    </>
  );
}

/** Whether the main window offers what was copied elsewhere with a date or time in it (docs/desktop.md#剪贴板里的事项). */
function ClipboardSwitch() {
  const [off] = useKept(CLIPBOARD_OFFERS);
  return (
    <div className="group settings">
      <Switch
        label={tr("识别剪贴板")}
        sub={tr("回到 NextTodo 时，剪贴板里有带日期或时间的文字，询问是否添加")}
        on={off !== "off"}
        onChange={(on) => keep(CLIPBOARD_OFFERS, on ? null : "off")}
      />
    </div>
  );
}
