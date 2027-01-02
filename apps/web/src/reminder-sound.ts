// What the computer's reminder card sounds like as one comes (docs/desktop.md#弹窗提醒): the system's sound, unless one of NextTodo's, or
// none, is chosen, kept on this computer.

import { reminderCard } from "./desktop";
import { keep, useKept } from "./kept";
import { type Sound, isSound, play } from "./ui/sounds";

const KEY = "nexttodo.reminderSound";

export type ReminderSound = Sound | "system" | "off";

const chosen = (kept: string | null): ReminderSound => (kept === "off" || isSound(kept) ? kept : "system");

export function useReminderSound(): [ReminderSound, (to: ReminderSound) => void] {
  const [kept] = useKept(KEY);
  return [chosen(kept), (to) => keep(KEY, to === "system" ? null : to)];
}

export function ring(sound = chosen(localStorage.getItem(KEY))) {
  if (sound === "system") void reminderCard.ringSystem();
  else if (sound !== "off") play(sound, "done", "reminder");
}
