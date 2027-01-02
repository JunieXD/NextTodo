// Which sound a task marked done makes, how loud each of the sounds here plays, plugins' too, and the light touches of the phone's
// motor (docs/ui/settings.md#声音和触感): this device's alone, as its speakers are.

import { type ReactNode, useEffect, useEffectEvent, useRef } from "react";
import type { Plugin } from "../api/types/Plugin";
import { keep, useKept } from "../kept";
import { usePluginsHere } from "../plugins/here";
import { packageFiles } from "../plugins/package";
import { useSession } from "../session";
import { Select, Switch } from "../ui/controls";
import { forUser, useFeedback } from "../ui/feedback";
import { HAPTICS, hasHaptics } from "../ui/haptics";
import { MOST_LEVEL, type SoundSource, setLevel, useLevel, useSounded } from "../ui/loudness";
import { DONE_SOUND, type DoneSound, type Sound, THEME_SOUNDS, isDoneSound, play, playTheirs, useThemeSounds } from "../ui/sounds";
import { PluginIcon } from "./PluginPages";
import { installedName } from "./plugin-switches";
import { tr } from "../i18n";

export const SOUND_NAMES: [Sound, string][] = [
  ["ding", tr("叮")],
  ["crisp", tr("清脆")],
  ["drop", tr("水滴")],
  ["wood", tr("木块")],
  ["bubble", tr("气泡")],
  ["chord", tr("和弦")],
];

export function SoundSettings() {
  const [sound] = useKept(DONE_SOUND);
  const [others, keepOthers] = useKept(THEME_SOUNDS);
  const themeSounds = useThemeSounds();
  const [haptics, keepHaptics] = useKept(HAPTICS);
  const sounded = useSounded();
  const plugins = usePluginsHere().filter((p) => tried(p) || sounded.includes(p.id));
  return (
    <>
      <h2 className="group-title">{tr("完成事项")}</h2>
      <div className="group settings">
        <Select<DoneSound | "off">
          look="row"
          label={tr("完成音效")}
          items={[
            ["off", tr("关")],
            // Chosen, it stays while the theme has none, playing none, for it to be changed.
            themeSounds.done || sound === "theme" ? ["theme", tr("主题音效")] : null,
            ...SOUND_NAMES,
          ]}
          value={isDoneSound(sound) ? sound : "off"}
          onChange={(s) => {
            keep(DONE_SOUND, s === "off" ? null : s);
            if (s !== "off") play(s);
          }}
        />
        {isDoneSound(sound) && <Loudness source="done" name={tr("响度")} label={tr("完成音效的响度")} onTry={() => play(sound)} />}
        {isDoneSound(sound) && (themeSounds.unlock || themeSounds.clear) && (
          <Switch label={tr("主题的其他音效")} sub={tr("解锁事项或完成“接下来”的全部事项时，改为播放主题的音效")} on={others === "on"} onChange={(on) => keepOthers(on ? "on" : "off")} />
        )}
      </div>
      {plugins.length > 0 && (
        <>
          <h2 className="group-title">{tr("插件")}</h2>
          <div className="group settings">
            {plugins.map((p) => (
              <PluginLoudness key={p.id} plugin={p} />
            ))}
          </div>
        </>
      )}
      {(isDoneSound(sound) || plugins.length > 0) && (
        <p className="group-note">
          {plugins.some((p) => !tried(p)) ? tr("100% 时各种声音一样响，“在插件中试听”的除外。松开滑块或点按名称可试听。仅对这台设备生效。") : tr("100% 时各种声音一样响。松开滑块或点按名称可试听。仅对这台设备生效。")}
        </p>
      )}
      {hasHaptics && (
        <>
          <h2 className="group-title">{tr("触感反馈")}</h2>
          <div className="group">
            <Switch label={tr("操作时轻微震动")} sub={tr("完成、拖动、滑动事项，或滚动选择时间时")} on={haptics !== "off"} onChange={(on) => keepHaptics(on ? "on" : "off")} />
          </div>
        </>
      )}
    </>
  );
}

/** The sound a plugin is tried by, the first of those it lists: none of one that makes them itself. */
const tried = (p: Plugin) => p.package!.manifest.sounds?.[0];

/** How loud `p`'s sounds play; one that makes them itself is heard in it alone. */
function PluginLoudness({ plugin: p }: { plugin: Plugin }) {
  const { files } = useSession();
  const { snack } = useFeedback();
  const k = p.package!;
  const first = tried(p);
  const heard = (s: NonNullable<typeof first>) =>
    void playTheirs(p.id, `${k.file} ${s.file}`, async () => (await packageFiles(files, k.file)).get(s.file)!, { of: s.loudness }).catch((e: unknown) => snack(forUser(tr("试听"), e)));
  const name = installedName(k.manifest);
  return <Loudness source={p.id} name={name} label={tr("{{name}}的响度", { name })} icon={<PluginIcon k={k} path={k.manifest.icon} />} sub={first ? undefined : tr("在插件中试听")} onTry={first && (() => heard(first))} />;
}

/** A row setting how loud `source` plays, which its middle has as loud as the others, its slider read out as `label`: heard by `onTry` as
 * it is let go of, or its name is tapped. */
export function Loudness({ source, name, label, icon, sub, onTry }: { source: SoundSource; name: string; label: string; icon?: ReactNode; sub?: string; onTry?: () => void }) {
  const level = useLevel(source);
  const slider = useRef<HTMLInputElement>(null);
  // Once it is let go of: React's `onChange` is called all along.
  const released = useEffectEvent(() => onTry?.());
  useEffect(() => {
    const it = slider.current!;
    it.addEventListener("change", released);
    return () => it.removeEventListener("change", released);
  }, []);
  const says = level ? `${level}%` : tr("静音");
  const said = (
    <>
      <span>{name}</span>
      {sub && <span className="folder-sub">{sub}</span>}
    </>
  );
  return (
    <div className="row">
      <div className={`row-inner loudness${icon ? " named" : ""}`}>
        {icon}
        {onTry ? (
          <button type="button" className="folder-main" onClick={onTry}>
            {said}
          </button>
        ) : (
          <span className="folder-main">{said}</span>
        )}
        <span className="loudness-range">
          <input ref={slider} className="range" type="range" min={0} max={MOST_LEVEL} step={10} value={level} aria-label={label} aria-valuetext={says} onChange={(e) => setLevel(source, Number(e.target.value))} />
        </span>
        <span className="row-value range-value">{says}</span>
      </div>
    </div>
  );
}
