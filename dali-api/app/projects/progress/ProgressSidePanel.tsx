import { useMemo } from "react";
import { AlumPanel } from "~/alumni/components/outreach/AlumPanel";
import { SidePanelContent } from "~/components/side-panel/SidePanelContent";
import { panelNav, type PanelCrumb as FrameCrumb, type PanelNav } from "~/components/side-panel/PanelFrame";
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
  const { boardKind, tasks, options, data } = useProgress();
  const order = useTaskOrder();
  const outreach = boardKind === "AlumniOutreach";
  const nav = useMemo(() => {
    if (panel?.type === "task") return stepNav(order, panel.id, openTask);
    if (panel?.type === "epic") {
      return panelNav(options.epics.filter((e) => !e.archived).map((e) => e.id), panel.id, openEpic);
    }
    if (panel?.type !== "story") return undefined;
    const epicId = options.stories.find((s) => s.id === panel.id)?.epicId;
    return panelNav(options.stories.filter((s) => s.epicId === epicId && !s.archived).map((s) => s.id), panel.id, openStory);
  }, [panel?.type, panel?.id, order, options, openTask, openEpic, openStory]);
  if (!panel || (outreach && panel.type !== "task")) return null;
  const Body = outreach ? AlumPanel : SIDE_PANELS[panel.type];
  const title = outreach ? "Alum" : SIDE_PANEL_TITLES[panel.type];
  const crumbs: FrameCrumb[] = outreach
    ? []
    : panel.type === "epic"
      ? [{ id: data.projectId, label: data.projectName }]
      : panelCrumbs(panel, tasks, options)
          .filter((c) => !c.current)
          .map((c) => ({ id: c.id, label: c.title, onSelect: () => (c.kind === "story" ? openStory(c.id) : openEpic(c.id)) }));

  return (
    <SidePanelContent type={panel.type} id={panel.id} title={title} crumbs={crumbs} nav={nav} onClose={close}>
      <Body key={`${panel.type}:${panel.id}`} id={panel.id} onClose={close} />
    </SidePanelContent>
  );
}
