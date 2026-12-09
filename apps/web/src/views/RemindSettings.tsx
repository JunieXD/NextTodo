// The settings of reminders every device has (docs/ui/settings.md): the reminders a task gets as it is given
// a due date, and in the apps, which remind, whether reminders hide what they are of, and the daily
// digest; the ways the server also sends them by, where it does.

import { useSetPrefs, useView } from "../session";
import { type ReactNode, useState } from "react";
import type { Remind } from "../api/types/Remind";
import { app } from "../api/http";
import { DAY_REMINDERS, MAX_REMINDERS, REMINDERS, inOrder, remindLabel, remindersLabel } from "../domain/dates";
import { AGAIN_MINUTES, setDailyDigest, setHideReminders, setRemindAgain, setRemindNotes, defaultReminders, useDailyDigest, useHideReminders, useRemindAgain, useRemindNotes } from "../remind-settings";
import { MultiSelect, Select, Switch } from "../ui/controls";
import { Modal, useFeedback } from "../ui/feedback";
import { ChannelRows } from "./Channels";
import { TimeRow } from "./due";
import { useRemindBefore, useRemindOn } from "./remind";
import { tr } from "../i18n";

/** The menu of `presets` and those of `value`, the reminders picked, ordered as for a task due at
 * `time`; “自定义…” opens a dialog of the rows of `custom`, which adds its reminder. */
function Pick<R extends Remind>(p: {
  label: string;
  presets: R[];
  value: R[];
  time: string | undefined;
  onChange(v: R[]): void;
  custom: [ReactNode, R];
}) {
  const [adding, setAdding] = useState(false);
  const { snack } = useFeedback();
  const key = (r: Remind) => JSON.stringify(r);
  // A task given a due date gets them all, and can't be saved with more.
  const set = (v: R[]) => (v.length > MAX_REMINDERS ? snack(tr("提醒最多 {{MAX_REMINDERS}} 个", { MAX_REMINDERS })) : p.onChange(v));
  const value = inOrder(p.value, p.time);
  // From the due time back.
  const listed = inOrder([...p.presets, ...value], p.time).reverse();
  return (
    <>
      <MultiSelect
        label={p.label}
        text={remindersLabel(value.map(remindLabel))}
        groups={[{ options: listed.map((r) => ({ value: key(r), text: remindLabel(r) })) }]}
        value={value.map(key)}
        onChange={(keys) => set(listed.filter((r) => keys.includes(key(r))))}
        none={tr("不提醒")}
        more={[tr("自定义…"), () => setAdding(true)]}
      />
      {adding && (
        <Modal
          title={tr("自定义提醒")}
          onClose={() => setAdding(false)}
          footer={
            <>
              <button className="text-btn" onClick={() => setAdding(false)}>
                {tr("取消")}
              </button>
              <button className="filled-btn" onClick={() => (set(inOrder([...value, p.custom[1]], p.time)), setAdding(false))}>
                {tr("添加")}
              </button>
            </>
          }
        >
          <div className="group settings">{p.custom[0]}</div>
        </Modal>
      )}
    </>
  );
}

export function RemindSettings() {
  const defaults = defaultReminders(useView().board);
  const setPrefs = useSetPrefs();
  const before = useRemindBefore();
  const on = useRemindOn();
  const hidden = useHideReminders();
  const notes = useRemindNotes();
  const digest = useDailyDigest();
  const again = useRemindAgain();
  return (
    <>
      <div className="group settings">
        {/* Only so far before the time: one by the day, 当天 09:00 say, would come after a task due
            earlier. Any time orders those alike. */}
        <Pick
          label={tr("有时间的事项")}
          presets={REMINDERS.map((before) => ({ before }))}
          value={defaults.timed}
          time="00:00"
          onChange={(timed) => setPrefs({ reminders: { ...defaults, timed } })}
          custom={before}
        />
        <Pick
          label={tr("仅有日期的事项")}
          presets={DAY_REMINDERS}
          value={defaults.dated}
          time={undefined}
          onChange={(dated) => setPrefs({ reminders: { ...defaults, dated } })}
          custom={on}
        />
      </div>
      {app && (
        <>
          <div className="group settings">
            <Switch label={tr("显示描述")} sub={tr("通知中显示事项描述的第一行")} on={notes && !hidden} disabled={hidden} onChange={setRemindNotes} />
            <Switch label={tr("隐藏通知内容")} sub={tr("通知中不显示事项的标题和文件夹")} on={hidden} onChange={setHideReminders} />
          </div>
          <div className="group settings">
            <Switch
              label={tr("每日汇总")}
              sub={tr("每天定时通知今天截止和已逾期的未完成事项")}
              on={digest.on}
              onChange={(on) => setDailyDigest({ ...digest, on })}
            />
            {digest.on && <TimeRow value={digest.time} onChange={(time) => setDailyDigest({ ...digest, time })} />}
          </div>
          {/* The system calendar's own on HarmonyOS. */}
          {app !== "harmony" && (
            <>
              <div className="group settings">
                <Select
                  look="row"
                  label={tr("未处理时再次提醒")}
                  items={[["off", tr("关")], ...AGAIN_MINUTES.map((m): [string, string] => [String(m), tr("每 {{count}} 分钟", { count: m })])]}
                  value={again === null ? "off" : String(again)}
                  onChange={(v) => setRemindAgain(v === "off" ? null : Number(v))}
                />
              </div>
              {again !== null && <p className="group-note">{tr("最多再提醒 5 次。打开通知、完成或稍后提醒后不再提醒。")}</p>}
            </>
          )}
        </>
      )}
      <ChannelRows />
    </>
  );
}
