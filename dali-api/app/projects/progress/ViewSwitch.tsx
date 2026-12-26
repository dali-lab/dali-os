import { ChartGantt, LayoutList, ListTree, SquareKanban } from "lucide-react";
import { Segmented } from "~/components/ui/Segmented";
import { useProgressView } from "./hooks";
import { SIDE_LABELS, type ProgressSide, type ProgressView } from "./state";
import { VIEW_LABELS } from "./toolbar-options";

const LAYOUT_ICONS = { board: SquareKanban, list: LayoutList, timeline: ChartGantt, outline: ListTree } as const;

export function SideSwitch() {
  const { side, sides, setSide } = useProgressView();
  if (sides.length < 2) return null;
  return (
    <Segmented<ProgressSide>
      ariaLabel="Progress area"
      value={side}
      onChange={setSide}
      options={sides.map((s) => ({ value: s, label: SIDE_LABELS[s] }))}
    />
  );
}

export function LayoutSwitch() {
  const { view, layouts, setView } = useProgressView();
  if (layouts.length < 2) return null;
  return (
    <Segmented<ProgressView>
      ariaLabel="Layout"
      value={view}
      onChange={setView}
      options={layouts.map((v) => ({ value: v, label: VIEW_LABELS[v], icon: LAYOUT_ICONS[v] }))}
    />
  );
}
