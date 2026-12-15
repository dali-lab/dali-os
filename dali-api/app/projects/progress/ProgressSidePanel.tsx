import { useMemo } from "react";
import { AlumPanel } from "~/alumni/components/outreach/AlumPanel";
import { SidePanelContent } from "~/components/side-panel/SidePanelContent";
import type { PanelCrumb as FrameCrumb, PanelNav } from "~/components/side-panel/PanelFrame";
import { useProgress } from "./context";
import { useSidePanel } from "./hooks";
import { SIDE_PANELS, SIDE_PANEL_TITLES } from "./panels/registry";
import { panelCrumbs } from "./panels/parent";
import { useTaskOrder } from "./task-order";

export const NOT_IN_LIST = "Not in this list";

export function stepNav(order: readonly string[] | null, id: string, open: (id: string) => void): PanelNav | undefined {
  if (!order) return undefined;
  const at = order.indexOf(id);
  if (at < 0) return { position: NOT_IN_LIST };
  return {
    position: `${at + 1} of ${order.length}`,
    prev: at > 0 ? () => open(order[at - 1]!) : undefined,
    next: at < order.length - 1 ? () => open(order[at + 1]!) : undefined,
  };
}

export function ProgressSidePanel() {
  const { panel, close, openTask, openStory, openEpic } = useSidePanel();
  const { boardKind, tasks, options } = useProgress();
  const order = useTaskOrder();
  const outreach = boardKind === "AlumniOutreach";
  const nav = useMemo(
    () => (panel?.type === "task" ? stepNav(order, panel.id, openTask) : undefined),
    [panel?.type, panel?.id, order, openTask],
  );
  if (!panel || (outreach && panel.type !== "task")) return null;
  const Body = outreach ? AlumPanel : SIDE_PANELS[panel.type];
  const title = outreach ? "Alum" : SIDE_PANEL_TITLES[panel.type];
  const crumbs: FrameCrumb[] = outreach
    ? []
    : panelCrumbs(panel, tasks, options).map((c) => ({
        id: c.id,
        label: c.title,
        color: `var(--os-${c.kind}-title)`,
        onSelect: c.current ? undefined : () => (c.kind === "story" ? openStory(c.id) : openEpic(c.id)),
      }));

  return (
    <SidePanelContent type={panel.type} id={panel.id} title={title} crumbs={crumbs} nav={nav} onClose={close}>
      <Body key={`${panel.type}:${panel.id}`} id={panel.id} onClose={close} />
    </SidePanelContent>
  );
}
