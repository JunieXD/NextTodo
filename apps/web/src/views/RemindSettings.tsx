// The settings of reminders (docs/ui/settings.md): in a phone app, first what the system doesn't allow them; the reminders a task gets as
// it is given a due date; in the apps, which remind, how they are noticed and what they show; and the ways the server also sends them by,
// where it does.

import { digestTime } from "../builtins";
import { useBuiltIn, useSetPrefs, useView } from "../session";
import { app, phoneApp, portable, quitsClosed } from "../api/http";
import { DAY_REMINDERS, REMINDERS } from "../domain/dates";
import {
  AGAIN_MINUTES,
  badgesHere,
  cardHere,
  setBadgeCounts,
  setCardShown,
  setDailyDigest,
  setHideReminders,
  setRemindAgain,
  setRemindNotes,
  defaultReminders,
  useBadgeCounts,
  useCardShown,
  useDailyDigest,
  useHideReminders,
  useRemindAgain,
  useRemindNotes,
} from "../remind-settings";
import { type ReminderSound, ring, useReminderSound } from "../reminder-sound";
import { Select, Switch } from "../ui/controls";
import { isSound } from "../ui/sounds";
import { Fold, FoldTitle } from "../ui/fold";
import { Missing, SoundRow, usePhoneReminders } from "./Background";
import { ChannelRows, onesOn } from "./Channels";
import { useGroupOpen } from "./closed-groups";
import { TimeRow } from "./day-time";
import { RemindPick, useRemindBefore, useRemindOn } from "./remind";
import { Loudness, SOUND_NAMES } from "./SoundSettings";
import { tr } from "../i18n";
import type { Counts } from "../domain/badge";

export const RemindSettings = () => (phoneApp ? <OnPhone /> : <Page phone={null} />);

/** Whole once what the phone allows has been read, nothing coming in over the rest a moment later. */
function OnPhone() {
  const phone = usePhoneReminders();
  return phone && <Page phone={phone} />;
}

/** What the card sounds like: a notification has the system's sound. */
function CardSound() {
  const [sound, setSound] = useReminderSound();
  return (
    <>
      <Select<ReminderSound>
        look="row"
        label={tr("提醒声音")}
        sub={sound === "system" ? tr("音量和静音在系统的声音设置中调整") : undefined}
        items={[["off", tr("关")], ["system", tr("系统提示音")], ...SOUND_NAMES]}
        value={sound}
        onChange={(s) => {
          setSound(s);
          ring(s);
        }}
      />
      {isSound(sound) && <Loudness source="reminder" name={tr("响度")} label={tr("提醒声音的响度")} onTry={() => ring(sound)} />}
    </>
  );
}

function Page({ phone }: { phone: ReturnType<typeof usePhoneReminders> }) {
  const { board } = useView();
  const defaults = defaultReminders(board);
  const setPrefs = useSetPrefs();
  const before = useRemindBefore();
  const on = useRemindOn();
  const hidden = useHideReminders();
  const notes = useRemindNotes();
  const digest = useDailyDigest();
  const again = useRemindAgain();
  const card = useCardShown();
  const badge = useBadgeCounts();
  const pushed = useBuiltIn("push");
  const badges = badgesHere || !!phone?.badge;
  const android = app === "android" ? phone : null;
  return (
    <>
      {phone && <Missing of={phone.missing} />}
      <div className="group settings">
        {/* Only so far before the time: one by the day, 当天 09:00 say, would come after a task due
            earlier. Any time orders those alike. */}
        <RemindPick
          label={tr("有时间的事项")}
          presets={REMINDERS.map((before) => ({ before }))}
          have={{ due: defaults.timed, from: defaults.timed_from ?? [], start: defaults.timed_start ?? [] }}
          time="00:00"
          onChange={(to) => setPrefs({ reminders: { ...defaults, ...(to.due && { timed: to.due }), ...(to.from && { timed_from: to.from }), ...(to.start && { timed_start: to.start }) } })}
          custom={before}
        />
        <RemindPick
          label={tr("仅有日期的事项")}
          presets={DAY_REMINDERS}
          have={{ due: defaults.dated, from: defaults.dated_from ?? [], start: defaults.dated_start ?? [] }}
          time={undefined}
          onChange={(to) => setPrefs({ reminders: { ...defaults, ...(to.due && { dated: to.due }), ...(to.from && { dated_from: to.from }), ...(to.start && { dated_start: to.start }) } })}
          custom={on}
        />
      </div>
      {app && <h2 className="group-title">{tr("通知")}</h2>}
      {(app || badges) && (
        <div className="group settings">
          {android && (
            <>
              <SoundRow quiet={android.quiet} />
              <Switch label={tr("弹窗提醒")} sub={tr("到时在屏幕底部弹出卡片，直到手动关闭")} on={android.card} onChange={android.setCard} />
            </>
          )}
          {cardHere && (
            <Switch
              label={tr("弹窗提醒")}
              // Windows shows the notifications of installed apps only (docs/desktop.md#便携版).
              sub={portable ? tr("到时在屏幕角落弹出卡片。便携版无系统通知，关闭后不再提醒") : tr("到时在屏幕角落弹出卡片，直到手动关闭")}
              on={card}
              onChange={setCardShown}
            />
          )}
          {cardHere && card && <CardSound />}
          {app && (
            <Select
              look="row"
              label={tr("未处理时再次提醒")}
              items={[["off", tr("关")], ...AGAIN_MINUTES.map((m): [string, string] => [String(m), tr("每 {{count}} 分钟", { count: m })])]}
              value={again === null ? "off" : String(again)}
              onChange={(v) => setRemindAgain(v === "off" ? null : Number(v))}
            />
          )}
          {app && digestTime(board) && <TimeRow label={tr("每日汇总时间")} value={digest.time} onChange={(time) => setDailyDigest({ ...digest, time })} />}
          {badges && (
            <Select<Counts | "off">
              look="row"
              label={tr("图标上的数字")}
              items={[
                ["off", tr("不显示")],
                ["overdue", tr("已逾期")],
                ["today", tr("今天截止和已逾期")],
                ["next", tr("接下来的全部")],
              ]}
              value={badge ?? "off"}
              onChange={(v) => setBadgeCounts(v === "off" ? null : v)}
            />
          )}
        </div>
      )}
      {app === "harmony" && <p className="group-note">{tr("提醒写入系统日历，由日历弹出。")}</p>}
      {app && again !== null && (
        <p className="group-note">
          {/* The system calendar reminds on HarmonyOS, and doesn't tell the app the reminder was seen. */}
          {app === "harmony" ? tr("最多再提醒 3 次。完成后不再提醒。") : tr("最多再提醒 5 次。打开通知、完成或稍后提醒后不再提醒。")}
        </p>
      )}
      {quitsClosed && <p className="group-note">{tr("从 U 盘或移动硬盘运行时，关闭窗口即退出，不再提醒；最小化后照常提醒。")}</p>}
      {android && <Ways of={android.ways} />}
      {app && (
        <>
          <h2 className="group-title">{tr("通知内容")}</h2>
          <div className="group settings">
            <Switch label={tr("显示描述")} sub={tr("通知中显示事项描述的第一行")} on={notes && !hidden} disabled={hidden} onChange={setRemindNotes} />
            <Switch label={tr("隐藏通知内容")} sub={tr("通知中不显示事项的标题和文件夹")} on={hidden} onChange={setHideReminders} />
          </div>
        </>
      )}
      {pushed && <ChannelRows />}
    </>
  );
}

/** Android's ways to have reminders noticed that few need, folded away under a title saying which are on. */
function Ways({ of }: { of: NonNullable<ReturnType<typeof usePhoneReminders>>["ways"] }) {
  const { board } = useView();
  const [open, turn] = useGroupOpen(board.me, "remind-ways", false);
  return (
    <>
      <FoldTitle label={tr("更多通知方式")} open={open} folded={onesOn(of.filter((w) => w.on).map((w) => w.label))} onToggle={turn} />
      <Fold open={open}>
        <div className="group settings">
          {of.map((w) => (
            <Switch key={w.label} label={w.label} sub={w.sub} on={w.on} onChange={w.turn} />
          ))}
        </div>
      </Fold>
    </>
  );
}
