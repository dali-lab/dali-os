import { ChartGantt, LayoutList, ListTree, SquareKanban } from "lucide-react";
import { Segmented } from "~/components/ui/Segmented";
import { useProgressView } from "./hooks";
import { SIDE_LABELS, type ProgressSide, type ProgressView } from "./state";
import { VIEW_LABELS } from "./toolbar-options";

const LAYOUT_ICONS = { board: SquareKanban, list: LayoutList, timeline: ChartGantt, outline: ListTree } as const;

export function ViewSwitch() {
  const { view, views, unified, setView } = useProgressView();
  if (unified) return null;
  return (
    <Segmented
      ariaLabel="Progress view"
      value={view}
      onChange={setView}
      options={views.map((v) => ({ value: v, label: VIEW_LABELS[v] }))}
    />
  );
}

export function SideSwitch() {
  const { side, sides, unified, setSide } = useProgressView();
  if (!unified || sides.length < 2) return null;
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
  const { view, layouts, unified, setView } = useProgressView();
  if (!unified || layouts.length < 2) return null;
  return (
    <Segmented<ProgressView>
      ariaLabel="Layout"
      value={view}
      onChange={setView}
      options={layouts.map((v) => ({ value: v, label: VIEW_LABELS[v], icon: LAYOUT_ICONS[v] }))}
    />
  );
}
