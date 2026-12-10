import { useEffect, useMemo, useState } from "react";
import { Link, redirect, useFetcher, useSearchParams } from "react-router";
import { ArrowRight, Maximize2, Minimize2, Pencil, PartyPopper, RotateCcw } from "lucide-react";
import type { Route } from "./+types/journeys.$domain.$journeyId";
import { useOsChrome } from "~/components/os-chrome";
import { Avatar } from "~/components/ui/Avatar";
import { buttonClasses } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { Z } from "~/components/ui/z";
import { useDialog } from "~/components/ui/dialog";
import { cn } from "~/lib/cn";
import { JourneyGraph } from "~/journeys/components/graph/JourneyGraph";
import { ProgressBar } from "~/journeys/components/JourneyCards";
import { ModuleListView } from "~/journeys/components/ModuleListView";
import { ModulePreviewPanel } from "~/journeys/components/ModulePreviewPanel";
import { Segmented } from "~/components/ui/Segmented";
import {
  canDuplicateIn,
  findDomain,
  loadLearnerJourney,
  requireJourneyViewer,
  toDomain,
} from "~/journeys/lib/journeys.server";
import { DuplicateJourneyButton } from "~/journeys/components/DuplicateJourneyButton";
import { progressAction } from "~/journeys/lib/progress-action.server";
import { getJourneyProgress, journeyTitle, nextAvailableModule } from "~/journeys/lib/journey";
import { domainPath, editPath, journeyPath, JOURNEYS_HOME, previewPath } from "~/journeys/lib/paths";
import { AccessButton } from "~/journeys/components/AccessDialog";
import { BackLink } from "~/journeys/components/BackLink";
import { PreviewBanner } from "~/journeys/components/PreviewBanner";

export const meta: Route.MetaFunction = ({ data }) => [
  { title: `${data ? journeyTitle(data.journey) : "Journey"} · DALI OS` },
];

export const handle = { fitViewport: true, hideBreadcrumbs: true };

export async function loader({ request, params }: Route.LoaderArgs) {
  const viewer = await requireJourneyViewer(request);
  const domain = await findDomain(params.domain);
  if (!domain) throw redirect(JOURNEYS_HOME);
  const slug = toDomain(domain).slug;
  const found = await loadLearnerJourney(viewer, domain.id, params.journeyId);
  if (!found) throw redirect(domainPath(slug));
  const canDuplicate = !found.role && !found.preview && found.isLive && (await canDuplicateIn(viewer, domain.id));
  return { domain: toDomain(domain), ...found, canDuplicate };
}

export async function action({ request, params }: Route.ActionArgs) {
  const viewer = await requireJourneyViewer(request);
  return progressAction(request, viewer, params.journeyId);
}

const LEGEND = [
  { label: "Completed", dot: "bg-os-green" },
  { label: "Ready", dot: "bg-os-accent" },
  { label: "Locked", dot: "border border-os-muted" },
];

export default function JourneyMap({ loaderData }: Route.ComponentProps) {
  const { domain, journey, role, creator, completed: completedKeys, preview, updateAvailable, canDuplicate } = loaderData;
  const { pageTitle, bodyText } = useOsChrome();
  const dialog = useDialog();
  const reset = useFetcher();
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
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [fullscreen]);

  const completed = useMemo(() => new Set(completedKeys), [completedKeys]);
  const basePath = preview ? previewPath(domain.slug, journey.id) : journeyPath(domain.slug, journey.id);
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
  const handleAdopt = async () => {
    const ok = await dialog.confirm({
      title: "Switch to the newest version?",
      description: "You'll get the updated journey. Progress on parts that no longer exist is dropped.",
      confirmLabel: "Switch",
    });
    if (ok) adopt.submit({ intent: "adopt-version" }, { method: "post" });
  };

  return (
    <div className="flex min-h-[720px] flex-1 flex-col gap-6 md:min-h-0">
      {preview && <PreviewBanner editHref={editPath(domain.slug, journey.id)} />}
      {updateAvailable && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-os-card bg-os-card px-5 py-3">
          <p className="text-sm text-os-grey">
            <span className="font-medium text-foreground">This journey was updated.</span> You're still on the version
            you started.
          </p>
          <button type="button" onClick={handleAdopt} disabled={adopt.state !== "idle"} className={buttonClasses("primary", "sm")}>
            Switch to the newest version
          </button>
        </div>
      )}
      <header className="flex shrink-0 flex-col gap-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 max-w-2xl">
            <BackLink to={domainPath(domain.slug)}>{`${domain.name} journeys`}</BackLink>
            <h1 className={cn(pageTitle, "mt-2")}>{journeyTitle(journey)}</h1>
            {journey.description && <p className={cn(bodyText, "mt-2")}>{journey.description}</p>}
            {creator && (
              <p className="mt-2 flex items-center gap-1.5 text-sm text-os-muted">
                <Avatar photoUrl={creator.photoUrl} name={creator.name} size="xs" className="shrink-0" />
                Created by {creator.name}
              </p>
            )}
          </div>
          {role && !preview && (
            <div className="flex shrink-0 items-center gap-2">
              <Link to={editPath(domain.slug, journey.id)} className={buttonClasses("secondary", "sm")}>
                <Pencil className="h-3.5 w-3.5" aria-hidden />
                Edit journey
              </Link>
              <AccessButton journeyId={journey.id} variant="button" />
            </div>
          )}
          {canDuplicate && (
            <div className="flex shrink-0 items-center gap-2">
              <DuplicateJourneyButton domainSlug={domain.slug} journeyId={journey.id} size="sm" />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="w-60">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-os-grey">
                <span className="font-semibold tabular-nums text-foreground">{done}</span> of {total} complete
              </span>
              {done > 0 && !preview && (
                <button
                  type="button"
                  onClick={handleReset}
                  disabled={reset.state !== "idle"}
                  className="inline-flex items-center gap-1 text-xs text-os-muted transition-colors hover:text-foreground"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden />
                  Reset
                </button>
              )}
            </div>
            <ProgressBar done={done} total={total} label={`${journeyTitle(journey)} progress`} className="mt-2" />
          </div>
          {next ? (
            <Link to={`${basePath}/${next.id}`} className={buttonClasses("primary", "md", "max-w-xs")}>
              <span className="truncate">Continue: {next.title}</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
            </Link>
          ) : (
            <span className="inline-flex items-center gap-2 text-sm font-medium text-os-green">
              <PartyPopper className="h-4 w-4" aria-hidden />
              Journey complete
            </span>
          )}
          <div className="ml-auto">
            <Segmented
              ariaLabel="Module layout"
              size="sm"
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

      {layout === "list" ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ModuleListView journey={journey} basePath={basePath} completed={completed} openAll={preview} />
        </div>
      ) : (
      <div className={cn("flex min-h-0 flex-1 flex-col gap-4", fullscreen && `fixed inset-0 ${Z.takeover} bg-os-bg p-4 sm:p-6`)}>
        <div className={cn("relative min-h-0 flex-1 overflow-hidden rounded-os-card bg-os-well", !fullscreen && "min-h-[240px]")}>
          <JourneyGraph journey={journey} completed={completed} openAll={preview} selectedId={selectedId} onSelect={setSelectedId} />
          <div className="absolute right-4 top-4">
            <IconButton
              label={fullscreen ? "Exit full screen (Esc)" : "Full screen"}
              icon={fullscreen ? Minimize2 : Maximize2}
              onClick={() => setFullscreen((f) => !f)}
            />
          </div>
          <div className="pointer-events-none absolute left-4 top-4 flex flex-wrap items-center gap-4 rounded-full bg-os-bg/90 px-4 py-2 text-xs text-os-grey">
            {LEGEND.map((l) => (
              <span key={l.label} className="flex items-center gap-1.5">
                <span className={cn("h-2 w-2 rounded-full", l.dot)} aria-hidden />
                {l.label}
              </span>
            ))}
          </div>
        </div>
        <div
          className={cn(
            "flex min-h-0 flex-col overflow-hidden transition-[max-height] duration-300 ease-out",
            selected ? "max-h-[480px]" : "max-h-0",
          )}
        >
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
      </div>
      )}
    </div>
  );
}
