import { X } from "lucide-react";
import { IconButton } from "~/components/ui/IconButton";
import { AlumPanel } from "~/alumni/components/outreach/AlumPanel";
import { useProgress } from "./context";
import { useSidePanel } from "./hooks";
import { SIDE_PANELS, SIDE_PANEL_TITLES } from "./panels/registry";

export function SidePanelHost() {
  const { panel, close } = useSidePanel();
  const { boardKind } = useProgress();
  if (!panel) return null;
  const outreach = boardKind === "AlumniOutreach";
  if (outreach && panel.type !== "task") return null;
  const Body = outreach ? AlumPanel : SIDE_PANELS[panel.type];
  return (
    <aside
      aria-label={outreach ? "Alum" : SIDE_PANEL_TITLES[panel.type]}
      data-side-panel={panel.type}
      className="flex w-full min-w-0 shrink-0 flex-col gap-3 rounded-lg border border-border bg-card p-4 motion-safe:animate-detail-panel lg:w-[45%]"
    >
      <div className="flex items-center justify-between">
        <h2 className="font-heading text-sm font-semibold text-foreground">{outreach ? "Alum" : SIDE_PANEL_TITLES[panel.type]}</h2>
        <IconButton label="Close panel" icon={X} onClick={close} />
      </div>
      <Body key={`${panel.type}:${panel.id}`} id={panel.id} onClose={close} />
    </aside>
  );
}
