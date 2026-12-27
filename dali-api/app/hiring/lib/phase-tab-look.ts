import { ClipboardList, ListOrdered, Mail, Mic, Scale, SlidersHorizontal, type LucideIcon } from "lucide-react";
import type { TabMark } from "~/components/ui/Tabs";
import type { FixedKey } from "./cycle-timeline";
import type { PhaseTab } from "./cycle-phase-tabs";

const PHASE_ICONS: Record<FixedKey, LucideIcon> = {
  setup: SlidersHorizontal,
  review: ClipboardList,
  interviews: Mic,
  decisions: Mail,
};

/** Each phase tab's icon, plus the mark that says how far along it is. */
export function phaseTabLook(tabs: PhaseTab[]): { icon: LucideIcon; mark?: TabMark }[] {
  const delibs = tabs.filter((t) => t.block.kind === "delib");
  const finalDelib = delibs.length > 1 ? delibs[delibs.length - 1] : null;
  return tabs.map((t) => ({
    icon: t.block.kind === "phase" ? PHASE_ICONS[t.block.key] : t === finalDelib ? Scale : ListOrdered,
    mark: t.status === "upcoming" ? undefined : t.status,
  }));
}
