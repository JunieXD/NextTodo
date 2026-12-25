import { Check } from "lucide-react";
import { useMemo, useState } from "react";
import { holds } from "../domain/search";
import { language, tr } from "../i18n";
import { deviceZone } from "../time-zone";
import { Icon, Search } from "../ui/icons";
import { Modal } from "../ui/feedback";
import en from "../zones/en.json";
import zh from "../zones/zh.json";
import { zoneName, zoneText } from "./zone-name";

/** What each zone goes by in this language, a city mostly; those not here by the end of their name. */
const CITIES: Partial<Record<string, string>> = language === "zh" ? zh : en;

/** The zones there are, from the furthest behind UTC to the furthest ahead. */
function zones() {
  const now = Date.now();
  // Some browsers have hours from UTC among them, named the other way round: `Etc/GMT-8` is ahead of it.
  return ["UTC", ...Intl.supportedValuesOf("timeZone").filter((z) => z.includes("/") && !z.startsWith("Etc/"))]
    .map((id) => {
      const offset = zoneText(id, "shortOffset", now).replace("GMT", "UTC").replace("-", "−").replace("+0", "");
      const [, sign, hours, minutes = 0] = /([+−])(\d+)(?::(\d+))?/.exec(offset) ?? [];
      const city = CITIES[id] ?? id.slice(id.lastIndexOf("/") + 1).replaceAll("_", " ");
      const name = zoneName(id);
      // Found by the country's name too, where all of it is in the one zone, and by what the city is called now, which
      // `id` may not have.
      const said = [city, name, zoneText(id, "shortGeneric", now), id.replaceAll("_", " "), en[id as keyof typeof en], offset].join(" ");
      return { id, city, name, offset, said, ahead: sign ? (sign === "−" ? -1 : 1) * (+hours * 60 + +minutes) : 0 };
    })
    .sort((a, b) => a.ahead - b.ahead || a.city.localeCompare(b.city, language));
}

/** Picks the time zone everything goes by (docs/design/dates.md#时区): the device's, `null`, or one of all there are. */
export function TimeZonePicker({ value, onPick, onClose }: { value: string | null; onPick(zone: string | null): void; onClose(): void }) {
  const [query, setQuery] = useState("");
  const all = useMemo(() => zones(), []);
  const words = query.trim().split(/\s+/).filter(Boolean);
  const shown = all.filter((z) => words.every((w) => holds(z.said, w)));
  const picked = all.find((z) => z.id === value);
  const row = (id: string | null, title: string, sub: string, offset?: string) => (
    <button key={id} className="row" aria-pressed={id === value} onClick={() => (onPick(id), onClose())}>
      <div className="row-inner">
        <span className="folder-main">
          <span>{title}</span>
          <span className="folder-sub">{sub}</span>
        </span>
        {offset && <span className="row-value">{offset}</span>}
        {id === value && (
          <span className="text-primary">
            <Icon of={Check} />
          </span>
        )}
      </div>
    </button>
  );
  const zoneRow = (z: (typeof all)[number]) => row(z.id, z.city, z.name, z.offset);
  return (
    <Modal title={tr("时区")} onClose={onClose}>
      <label className="search">
        <Icon of={Search} size={18} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tr("搜索城市或时区")} autoComplete="off" />
      </label>
      {!words.length && (
        <div className="group settings">
          {row(null, tr("跟随设备"), zoneName(deviceZone()))}
          {picked && zoneRow(picked)}
        </div>
      )}
      {shown.length > 0 ? (
        <div className="group settings">{shown.map(zoneRow)}</div>
      ) : (
        <p className="empty">{tr("未找到名称包含“{{v1}}”的时区。", { v1: query.trim() })}</p>
      )}
    </Modal>
  );
}
