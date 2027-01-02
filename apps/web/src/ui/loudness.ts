// How loud each sound plays (docs/ui/settings.md#声音和触感): made as loud as the others by how loud it is heard to be, whatever
// level it was recorded at, and then as the user has it on this device.

import { useSyncExternalStore } from "react";
import type { PluginId } from "../api/types/PluginId";
import { keep, onKept, read, useKept } from "../kept";

/** Whose sounds they are: NextTodo's, as a task is done or a reminder comes, or a plugin's. */
export type SoundSource = "done" | "reminder" | PluginId;

const LEVELS = "nexttodo.soundLevels";
/** The loudest they go: twice as loud as the others, which are 100. */
export const MOST_LEVEL = 200;

const levels = () => read<Partial<Record<SoundSource, number>>>(LEVELS) ?? {};

/** How loud `source` is to play on this device, 100 being as loud as the others. */
export const levelOf = (source: SoundSource) => levels()[source] ?? 100;
export const useLevel = (source: SoundSource) => useSyncExternalStore(onKept, () => levelOf(source));
export const setLevel = (source: SoundSource, level: number) => keep(LEVELS, JSON.stringify({ ...levels(), [source]: level === 100 ? undefined : level }));

const decibels = (gain: number) => 20 * Math.log10(gain);

/** The plugins that have made sounds themselves on this device (plugins/own-sounds.ts), for the settings to list. */
const SOUNDED = "nexttodo.soundedPlugins";
const sounded = () => read<PluginId[]>(SOUNDED) ?? [];
export const useSounded = (): PluginId[] => (useKept(SOUNDED), sounded());
export const noteSounded = (plugin: PluginId) => {
  const had = sounded();
  if (!had.includes(plugin)) keep(SOUNDED, JSON.stringify([...had, plugin]));
};

/** What all are brought to, in LUFS, and how high their peaks may be, in dB: short of full, where they would crackle. */
const EVEN = -16;
const PEAK = -1;

/** By how much to multiply `sound` for it to be as loud as the others: by its loudest 0.4 s, each pitch counting as the ear has it
 * (ITU-R BS.1770, two of the browser's own filters coming within 0.3 dB of it). */
export async function evening(sound: AudioBuffer): Promise<number> {
  const tenth = Math.round(sound.sampleRate / 10);
  const context = new OfflineAudioContext(sound.numberOfChannels, sound.length + 4 * tenth, sound.sampleRate);
  const source = new AudioBufferSourceNode(context, { buffer: sound });
  source
    .connect(new BiquadFilterNode(context, { type: "highshelf", frequency: 1500, gain: 4 }))
    .connect(new BiquadFilterNode(context, { type: "highpass", frequency: 38, Q: -6 }))
    .connect(context.destination);
  source.start();
  const heard = await context.startRendering();
  const channels = (b: AudioBuffer) => Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));
  const power = new Float64Array(Math.ceil(heard.length / tenth) + 3);
  for (const c of channels(heard)) for (let i = 0; i < c.length; i++) power[Math.floor(i / tenth)] += c[i] ** 2;
  let most = 0;
  for (let i = 0; i + 3 < power.length; i++) most = Math.max(most, power[i] + power[i + 1] + power[i + 2] + power[i + 3]);
  let peak = 0;
  for (const c of channels(sound)) for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]));
  // Silent all through.
  if (!peak) return 1;
  const loudness = -0.691 + 10 * Math.log10(most / (4 * tenth));
  return 10 ** (Math.min(EVEN - loudness, PEAK - decibels(peak)) / 20);
}
