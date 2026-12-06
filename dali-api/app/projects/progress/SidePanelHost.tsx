import { ChevronRight, Link2, X } from "lucide-react";
import { IconButton } from "~/components/ui/IconButton";
import { useToast } from "~/components/ui/toast";
import { AlumPanel } from "~/alumni/components/outreach/AlumPanel";
import { copyText } from "~/lib/clipboard";
import { useProgress } from "./context";
import { useSidePanel } from "./hooks";
import { SIDE_PANELS, SIDE_PANEL_TITLES } from "./panels/registry";
import { panelCrumbs, type PanelCrumb } from "./panels/parent";

export function SidePanelHost() {
  const { panel, close, openStory, openEpic } = useSidePanel();
  const { boardKind, tasks, options } = useProgress();
  const toast = useToast();
  if (!panel) return null;
  const outreach = boardKind === "AlumniOutreach";
  if (outreach && panel.type !== "task") return null;
  const Body = outreach ? AlumPanel : SIDE_PANELS[panel.type];
  const title = outreach ? "Alum" : SIDE_PANEL_TITLES[panel.type];
  const crumbs = outreach ? [] : panelCrumbs(panel, tasks, options);
  const openCrumb = (c: PanelCrumb) => (c.kind === "story" ? openStory(c.id) : openEpic(c.id));

  return (
    <aside
      aria-label={title}
      data-side-panel={panel.type}
      className="flex w-full min-w-0 shrink-0 flex-col overflow-hidden rounded-lg border border-os-container bg-os-bg motion-safe:animate-detail-panel max-lg:fixed max-lg:inset-0 max-lg:z-50 max-lg:h-dvh max-lg:rounded-none max-lg:border-0 lg:sticky lg:top-3 lg:max-h-[calc(100vh-1.5rem)] lg:w-[30rem] lg:rounded-none lg:rounded-l-lg lg:border-y-0 lg:border-r-0 lg:shadow-[-12px_0_32px_var(--color-os-shadow)]"
    >
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-os-well px-5">
        <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center gap-2 text-[13px] font-semibold">
          {crumbs.length === 0 && <span className="text-foreground">{title}</span>}
          {crumbs.map((c, i) => (
            <span key={c.id} className="flex min-w-0 items-center gap-2">
              {i > 0 && <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden />}
              {c.current ? (
                <span className="truncate" style={{ color: `var(--os-${c.kind}-title)` }}>
                  {c.title}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => openCrumb(c)}
                  className="truncate hover:underline"
                  style={{ color: `var(--os-${c.kind}-title)` }}
                >
                  {c.title}
                </button>
              )}
            </span>
          ))}
        </nav>
        <IconButton
          label="Copy link"
          icon={Link2}
          onClick={async () => {
            if (await copyText(window.location.href)) toast.success("Link copied");
            else toast.error("Could not copy the link.");
          }}
        />
        <IconButton label="Close panel" icon={X} onClick={close} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto max-lg:overscroll-contain px-6 pb-6 pt-4">
        <Body key={`${panel.type}:${panel.id}`} id={panel.id} onClose={close} />
      </div>
    </aside>
  );
}
