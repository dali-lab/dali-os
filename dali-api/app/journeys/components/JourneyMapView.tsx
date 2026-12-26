import { PageTitle } from "~/components/PageTitle";
import { useEffect, useMemo, useState } from "react";
import { Link, useFetcher, useSearchParams } from "react-router";
import { ArrowRight, Maximize2, Minimize2, Pencil, PartyPopper, RotateCcw, ShieldCheck } from "lucide-react";
import { lockPageScroll } from "~/lib/page-scroll-lock";
import { useOsChrome } from "~/components/os-chrome";
import { Avatar } from "~/components/ui/Avatar";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { Button, buttonClasses } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { Notice } from "~/components/ui/Notice";
import { IconButton } from "~/components/ui/IconButton";
import { Z } from "~/components/ui/z";
import { useDialog } from "~/components/ui/dialog";
import { Segmented } from "~/components/ui/Segmented";
import { useFetcherErrorToast } from "~/calendar/lib/fetcher-pending";
import { cn } from "~/lib/cn";
import { JourneyGraph } from "~/journeys/components/graph/JourneyGraph";
import { JourneyProgressBar } from "~/journeys/components/JourneyCards";
import { ModuleListView } from "~/journeys/components/ModuleListView";
import { ModulePreviewPanel } from "~/journeys/components/ModulePreviewPanel";
import { AccessDialog } from "~/journeys/components/AccessDialog";
import { PreviewBanner } from "~/journeys/components/PreviewBanner";
import { getJourneyProgress, journeyTitle, nextAvailableModule } from "~/journeys/lib/journey";
import type { JourneyCreator } from "~/journeys/lib/journeys.server";
import type { Journey, JourneyRole } from "~/journeys/lib/types";

const LEGEND = [
  { label: "Done", dot: "bg-os-green" },
  { label: "Ready", dot: "bg-os-accent" },
  { label: "Locked", dot: "border border-os-muted" },
];

export interface LearnerJourneyLinks {
  base: string;
  edit: string | null;
}

export interface JourneyMapData {
  journey: Journey;
  role: JourneyRole | null;
  creator: JourneyCreator | null;
  completed: string[];
  preview: boolean;
  updateAvailable: boolean;
}

export function JourneyMapView({ data, links }: { data: JourneyMapData; links: LearnerJourneyLinks }) {
  const { journey, role, creator, completed: completedKeys, preview, updateAvailable } = data;
  const { bodyText } = useOsChrome();
  const dialog = useDialog();
  const reset = useFetcher();
  useFetcherErrorToast(reset);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  useEffect(() => setSelectedId(null), [journey.id]);

  const [params, setParams] = useSearchParams();
  const layout: "map" | "list" = params.get("layout") === "list" ? "list" : "map";
  const setLayout = (next: "map" | "list") =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next === "list") p.set("layout", "list");
        else p.delete("layout");
        return p;
      },
      { replace: true },
    );

  const [accessOpen, setAccessOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullscreen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [fullscreen]);
  useEffect(() => {
    if (!fullscreen) return;
    return lockPageScroll();
  }, [fullscreen]);

  const completed = useMemo(() => new Set(completedKeys), [completedKeys]);
  const basePath = links.base;
  const { done, total } = getJourneyProgress(journey, completed);
  const next = nextAvailableModule(journey, completed, preview);
  const selected = journey.modules.find((m) => m.id === selectedId) ?? null;

  const handleReset = async () => {
    const ok = await dialog.confirm({
      title: "Reset your progress?",
      description: `Every module in ${journeyTitle(journey)} goes back to not started.`,
      confirmLabel: "Reset",
      tone: "destructive",
    });
    if (ok) reset.submit({ intent: "reset" }, { method: "post" });
  };

  const adopt = useFetcher();
  useFetcherErrorToast(adopt);
  const handleAdopt = async () => {
    const ok = await dialog.confirm({
      title: "Switch to the newest version?",
      description: "You'll get the updated journey. Progress on parts that no longer exist is dropped.",
      confirmLabel: "Switch",
    });
    if (ok) adopt.submit({ intent: "adopt-version" }, { method: "post" });
  };

  return (
    <div className="flex flex-col gap-6">
      {preview && links.edit && <PreviewBanner editHref={links.edit} />}
      {updateAvailable && (
        <Notice
          action={
            <Button variant="secondary" onClick={handleAdopt} pending={adopt.state !== "idle"}>
              Switch to the newest version
            </Button>
          }
        >
          <span className="font-semibold">This journey was updated.</span> You're still on the version you started.
        </Notice>
      )}
      <header className="flex shrink-0 flex-col gap-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 max-w-2xl">
            <PageTitle>{journeyTitle(journey)}</PageTitle>
            {journey.description && <p className={cn(bodyText, "mt-2")}>{journey.description}</p>}
            {creator && (
              <div className="mt-2 flex items-center gap-1.5 text-sm text-os-muted">
                <Avatar photoUrl={creator.photoUrl} name={creator.name} size="xs" className="shrink-0" />
                Created by {creator.name}
              </div>
            )}
          </div>
          {role && !preview && links.edit && (
            <>
              <Link to={links.edit} className={buttonClasses("secondary", "md", "shrink-0")}>
                <Pencil className="size-icon" aria-hidden />
                Edit journey
              </Link>
              <PageBarMenuItems items={[{ group: "place", key: "access", label: "Access", icon: ShieldCheck, onSelect: () => setAccessOpen(true) }]} />
              {accessOpen && <AccessDialog journeyId={journey.id} onClose={() => setAccessOpen(false)} />}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="w-60">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-muted-foreground">
                <span className="font-semibold tabular-nums text-foreground">{done}</span> of {total} complete
              </span>
              {done > 0 && !preview && (
                <button
                  type="button"
                  onClick={handleReset}
                  disabled={reset.state !== "idle"}
                  className="inline-flex items-center gap-1 text-xs text-os-muted transition-colors hover:text-foreground"
                >
                  <RotateCcw className="size-icon-sm" aria-hidden />
                  Reset
                </button>
              )}
            </div>
            <JourneyProgressBar journey={journey} completed={completed} className="mt-2" />
          </div>
          {next ? (
            <Link to={`${basePath}/${next.id}`} className={buttonClasses("primary", "md", "max-w-xs")}>
              <span className="truncate">Continue: {next.title}</span>
              <ArrowRight className="size-icon shrink-0" aria-hidden />
            </Link>
          ) : total > 0 && (
            <span className="inline-flex items-center gap-2 text-sm font-medium text-os-green">
              <PartyPopper className="size-icon" aria-hidden />
              Journey complete
            </span>
          )}
          <div className="ml-auto">
            <Segmented
              ariaLabel="Module layout"
              value={layout}
              onChange={setLayout}
              options={[
                { value: "map", label: "Map" },
                { value: "list", label: "List" },
              ]}
            />
          </div>
        </div>
      </header>

      {total === 0 ? (
        <EmptyState art="path-flag" title="No modules yet">
          Modules show up here once they're added in the editor.
        </EmptyState>
      ) : layout === "list" ? (
        <div>
          <ModuleListView journey={journey} basePath={basePath} completed={completed} openAll={preview} />
        </div>
      ) : (
      <div className={cn("flex flex-col gap-4", fullscreen && `fixed inset-0 ${Z.takeover} overflow-y-auto bg-background p-4 sm:p-6`)}>
        <div
          className={cn(
            "border border-border bg-os-well relative overflow-hidden rounded-os-card",
            fullscreen ? "min-h-[60vh] flex-1" : "h-[60vh] min-h-[360px]",
          )}
        >
          <JourneyGraph journey={journey} completed={completed} openAll={preview} selectedId={selectedId} onSelect={setSelectedId} />
          <div className="absolute right-4 top-4">
            <IconButton
              label={fullscreen ? "Exit full screen (Esc)" : "Full screen"}
              icon={fullscreen ? Minimize2 : Maximize2}
              onClick={() => setFullscreen((f) => !f)}
            />
          </div>
          <div className="pointer-events-none absolute left-4 top-4 flex flex-wrap items-center gap-4 rounded-full bg-popover/90 px-4 py-2 text-xs text-muted-foreground">
            {LEGEND.map((l) => (
              <span key={l.label} className="flex items-center gap-1.5">
                <span className={cn("h-2 w-2 rounded-full", l.dot)} aria-hidden />
                {l.label}
              </span>
            ))}
          </div>
        </div>
        {selected && (
          <ModulePreviewPanel
            key={selected.id}
            basePath={basePath}
            journey={journey}
            module={selected}
            completed={completed}
            openAll={preview}
            onSelect={setSelectedId}
          />
        )}
      </div>
      )}
    </div>
  );
}
