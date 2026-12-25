// Whether “已完成” lists what was done or recaps it (docs/ui/recap.md); the recap (recap.tsx) is fetched later.

import { ScrollText } from "lucide-react";
import { useSearchParams } from "wouter";
import { tr } from "../i18n";
import { useKept } from "../kept";
import { useBuiltIn } from "../session";
import { Seg } from "../ui/controls";
import { List } from "../ui/icons";
import { later } from "../ui/later";

export const RecapBody = later(() => import("./recap").then((m) => m.RecapBody));

type DoneView = "list" | "recap";

/** Whether “已完成” lists what was done or recaps it, as picked on this device, or the link to a report on it opened:
 * a list with the plugin off. */
export function useDoneView(): [DoneView, (v: DoneView) => void] {
  const [kept, keep] = useKept("nexttodo.doneView");
  const linked = useSearchParams()[0].has("report");
  return [useBuiltIn("recap") && (linked || kept === "recap") ? "recap" : "list", keep];
}

export function DoneViewSeg() {
  const [view, setView] = useDoneView();
  if (!useBuiltIn("recap")) return null;
  return <Seg label={tr("视图")} items={[["list", tr("列表"), List], ["recap", tr("回顾"), ScrollText]]} value={view} onChange={setView} />;
}
