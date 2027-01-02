// The sounds a task makes as it is marked done (docs/ui/settings.md#声音和触感), made as they play: the app carries
// no audio files. Struck notes of sine partials, each dying faster the higher it is. Or the sounds of the plugin's
// theme in use (docs/design/plugins/theme.md). And those plugins play by `nt.ui.sound` (docs/design/plugins/runtime.md#声音). Each as
// loud as the others, or as the user has it here (loudness.ts).

import { useSyncExternalStore } from "react";
import type { PluginId } from "../api/types/PluginId";
import { onKept } from "../kept";
import { haptic } from "./haptics";
import { type SoundSource, evening, levelOf } from "./loudness";
import { wayOut } from "./way-out";

export const DONE_SOUND = "nexttodo.doneSound";
/** Whether the theme's sounds play for a task done that unlocks others, and for the last of 接下来 done. */
export const THEME_SOUNDS = "nexttodo.themeSounds";

export const SOUNDS = ["ding", "crisp", "drop", "wood", "bubble", "chord"] as const;
export type Sound = (typeof SOUNDS)[number];

export type DoneSound = Sound | "theme";

export const isSound = (s: string | null): s is Sound => SOUNDS.includes(s as Sound);
export const isDoneSound = (s: string | null): s is DoneSound => s === "theme" || isSound(s);

/** What tasks done can do: be done, unlock tasks of the user's, leave nothing for today in 接下来 as it lists them. */
export type Tick = "done" | "unlock" | "clear";

/** A sound to play, and by how much to multiply it for it to be as loud as the others. */
interface Ready {
  sound: AudioBuffer;
  even: number;
}
const readied = async (sound: AudioBuffer): Promise<Ready> => ({ sound, even: await evening(sound) });

/** The sounds of the plugin's theme in use, as its package has them: each decoded as it first plays. */
type ThemeSound = { bytes: Uint8Array<ArrayBuffer>; ready?: Promise<Ready> };
let themeSounds: Partial<Record<Tick, ThemeSound>> = {};
const heard = new Set<() => void>();
const listen = (f: () => void) => (heard.add(f), () => void heard.delete(f));

export function setThemeSounds(sounds: Partial<Record<Tick, Uint8Array<ArrayBuffer>>>) {
  themeSounds = Object.fromEntries(Object.entries(sounds).map(([tick, bytes]) => [tick, { bytes }]));
  for (const f of heard) f();
}

/** The sounds the theme in use has. */
export const useThemeSounds = () => useSyncExternalStore(listen, () => themeSounds);

/** Rises in `attack` seconds, then falls by e every `decay` seconds. */
const envelope = (t: number, attack: number, decay: number) => (t < attack ? t / attack : Math.exp(-(t - attack) / decay));

type Partials = [ratio: number, gain: number][];

/** Adds a note at `start` seconds, of `pitch` Hz, or as it goes at `t` seconds in. */
function note(b: Float32Array, rate: number, start: number, pitch: number | ((t: number) => number), length: number, decay: number, partials: Partials = [[1, 1]], attack = 0.004) {
  const phase = partials.map(() => 0);
  const at = Math.floor(start * rate);
  for (let i = 0; i < Math.floor(length * rate) && at + i < b.length; i++) {
    const t = i / rate;
    const f = typeof pitch === "number" ? pitch : pitch(t);
    partials.forEach(([ratio, gain], k) => {
      phase[k] += (2 * Math.PI * f * ratio) / rate;
      b[at + i] += gain * Math.sin(phase[k]) * envelope(t, attack, decay / Math.sqrt(ratio));
    });
  }
}

/** A wood block: two short partials and a click of filtered noise. */
function knock(b: Float32Array, rate: number, pitch: number) {
  note(b, rate, 0, pitch, b.length / rate, 0.035, [[1, 1], [2.76, 0.35]], 0.001);
  const click = Math.floor(0.008 * rate);
  let low = 0;
  for (let i = 0; i < click; i++) {
    low += 0.08 * (Math.random() * 2 - 1 - low);
    b[i] += 1.2 * low * (1 - i / click);
  }
}

const SHAPES: Record<Sound, [seconds: number, draw: (b: Float32Array, rate: number) => void]> = {
  ding: [
    1.2,
    (b, r) => {
      // A short strike, then the octave above ringing on; near its double octave, a glassy flash and a
      // faint partial that rings as long as the note.
      note(b, r, 0, 1175, 0.3, 0.035, [[1, 1], [0.5, 0.13], [3.95, 0.08]], 0.002);
      note(b, r, 0.13, 2350, 1.07, 0.16, [[1, 1], [0.5, 0.1]], 0.0015);
      note(b, r, 0.13, 2350 * 3.96, 0.2, 0.02, [[1, 0.17]], 0.0015);
      note(b, r, 0.13, 2350 * 3.96, 1.07, 0.16, [[1, 0.045]], 0.0015);
    },
  ],
  crisp: [
    0.45,
    (b, r) => {
      note(b, r, 0, 1318.5, 0.35, 0.09, [[1, 1], [3.9, 0.25]]);
      note(b, r, 0.075, 1975.5, 0.37, 0.11, [[1, 1], [3.9, 0.25]]);
    },
  ],
  drop: [0.22, (b, r) => note(b, r, 0, (t) => 520 + 1100 * Math.min(1, t / 0.05) ** 0.6, 0.22, 0.045, [[1, 1]], 0.002)],
  wood: [0.18, (b, r) => knock(b, r, 820)],
  bubble: [0.16, (b, r) => note(b, r, 0, (t) => 260 + 260 * Math.exp(-t / 0.025), 0.16, 0.04, [[1, 1], [2, 0.15]], 0.003)],
  chord: [0.9, (b, r) => [1046.5, 1318.5, 1568].forEach((f, k) => note(b, r, k * 0.06, f, 0.9 - k * 0.06, 0.28, [[1, 1], [2, 0.12]]))],
};

/** The samples of `sound`: all as loud at their peak, fading out over the last 10 ms so none ends in a click. */
function samples(sound: Sound, rate: number) {
  const [seconds, draw] = SHAPES[sound];
  const b = new Float32Array(Math.floor(seconds * rate));
  draw(b, rate);
  const peak = b.reduce((m, s) => Math.max(m, Math.abs(s)), 0);
  const fade = 0.01 * rate;
  return b.map((s, i) => (s / peak) * 0.7 * Math.min(1, (b.length - i) / fade));
}

let audio: AudioContext | undefined;
const made = new Map<Sound, Promise<Ready>>();

/** Plays `sound`, of the theme's the one for `tick`, as loud as `whose` are to be. */
export function play(sound: DoneSound, tick: Tick = "done", whose: SoundSource = "done") {
  const context = sounding();
  // eslint-disable-next-line no-restricted-syntax -- done in the background, as docs/web.md#出错 has it: to the console
  (sound === "theme" ? themeSound(context, tick) : ownSound(context, sound, whose)).catch((e: unknown) => console.warn("the sound not played", e));
}

function sounding() {
  audio ??= new AudioContext();
  // Suspended while the app was away, on iOS.
  if (audio.state !== "running") void audio.resume();
  return audio;
}

/** Starts `ready` in `context`, one of `whose` sounds, as loud as those are to be, times `of` hundredths of it: for `seconds` at most,
 * or with `loop` over and over. */
async function start(context: AudioContext, { sound, even }: Ready, whose: SoundSource, { of = 100, loop = false, seconds = 60 } = {}) {
  const asked = performance.now();
  // A browser lets a page sound only once it has been touched: what was asked for well before then is not to sound with what comes next.
  await context.resume();
  const late = performance.now() - asked > 1000;
  const level = () => (levelOf(whose) * of) / 100;
  const source = new AudioBufferSourceNode(context, { buffer: sound, loop });
  const { way, set } = wayOut(context, level(), even);
  source.connect(way);
  source.start();
  if (!loop) source.stop(late ? 0 : context.currentTime + seconds);
  return { source, set: () => set(level()) };
}

async function ownSound(context: AudioContext, sound: Sound, whose: SoundSource) {
  const make = () => {
    const buffer = context.createBuffer(1, Math.floor(SHAPES[sound][0] * context.sampleRate), context.sampleRate);
    buffer.copyToChannel(samples(sound, context.sampleRate), 0);
    return readied(buffer);
  };
  if (!made.has(sound)) made.set(sound, make());
  await start(context, await made.get(sound)!, whose);
}

/** The theme's sound for `tick`, for 3 seconds at most; none with no such sound. */
async function themeSound(context: AudioContext, tick: Tick) {
  const t = themeSounds[tick];
  if (!t) return;
  // A copy, as decoding takes the bytes away.
  t.ready ??= context.decodeAudioData(t.bytes.slice().buffer).then(readied);
  const ready = await t.ready;
  // Not once the theme has gone meanwhile.
  if (themeSounds[tick] !== t) return;
  await start(context, ready, "done", { seconds: 3 });
}

/** Plugins' sounds decoded, by their packages and files in them: the short ones played lately, long ones taking much memory. */
const theirs = new Map<string, Promise<Ready>>();
const KEPT = 16;
const SHORT_SECONDS = 5;

/** Plays `plugin`'s sound at `key`, whose bytes `read` gives, `of` hundredths as loud as the others, once or over and over till `loop`
 * aborts, as loud as the user has it meanwhile too, `ended` called as it ends; how to stop it. */
export async function playTheirs(
  plugin: PluginId,
  key: string,
  read: () => Promise<Uint8Array<ArrayBuffer>>,
  { of = 100, loop, ended }: { of?: number; loop?: AbortSignal; ended?(): void },
): Promise<() => void> {
  const context = sounding();
  const ready = theirs.get(key) ?? read().then((bytes) => context.decodeAudioData(bytes.slice().buffer)).then(readied);
  // The latest last; one that can't be played is read again next time.
  theirs.delete(key);
  theirs.set(key, ready);
  if (theirs.size > KEPT) theirs.delete(theirs.keys().next().value!);
  ready.then(({ sound }) => sound.duration > SHORT_SECONDS && theirs.delete(key), () => theirs.delete(key));
  const { source, set } = await start(context, await ready, plugin, { of, loop: !!loop });
  const off = onKept(set);
  const stop = () => source.stop();
  // Nothing holds on to a sound that is over: a long one takes much memory.
  source.onended = () => {
    off();
    loop?.removeEventListener("abort", stop);
    ended?.();
  };
  if (loop?.aborted) stop();
  loop?.addEventListener("abort", stop);
  return stop;
}

/** Plays, with a light touch, the sound chosen for tasks marked done here, if any, or where those are turned on the theme's for what
 * else they did, leaving 接下来 empty before unlocking (docs/ui/settings.md). */
export function playDone(did: Partial<Record<Tick, boolean>>) {
  haptic("done");
  const sound = localStorage.getItem(DONE_SOUND);
  if (!isDoneSound(sound)) return;
  const other = localStorage.getItem(THEME_SOUNDS) === "on" ? (["clear", "unlock"] as const).find((tick) => did[tick] && themeSounds[tick]) : undefined;
  play(other ? "theme" : sound, other);
}
