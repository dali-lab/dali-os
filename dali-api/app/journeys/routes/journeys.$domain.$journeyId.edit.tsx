import { journeyTrail } from "~/journeys/lib/journey-trail";
import { SaveStatus } from "~/components/ui/SaveStatus";
import { PageTitle } from "~/components/PageTitle";
import { useEffect, useMemo, useState } from "react";
import { data, Link, redirect, useFetcher, useNavigate, useRevalidator, useSearchParams } from "react-router";
import { Check, Eye, History, MonitorPlay, Plus, Unlink2 } from "lucide-react";
import { z } from "zod";
import type { Route } from "./+types/journeys.$domain.$journeyId.edit";
import { buttonClasses } from "~/components/ui/Button";
import { Segmented } from "~/components/ui/Segmented";
import { useDialog } from "~/components/ui/dialog";
import { InlineEdit } from "~/components/ui/InlineEdit";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import { parseJson } from "~/lib/validate";
import { NoEditAccess } from "~/journeys/components/NoEditAccess";
import { EditorGraph, parseEdgeId } from "~/journeys/components/graph/EditorGraph";
import { EditorModuleList } from "~/journeys/components/editor/EditorModuleList";
import { HistoryDrawer } from "~/journeys/components/editor/HistoryDrawer";
import { ConflictResolution } from "~/journeys/components/editor/ConflictResolution";
import { JourneyOverviewPanel } from "~/journeys/components/editor/JourneyOverviewPanel";
import { ModuleEditorPanel } from "~/journeys/components/editor/ModuleEditorPanel";
import { useDraftAutosave, type SaveState } from "~/journeys/components/editor/useDraftAutosave";
import { journeyContentSchema, parseJourneyContent } from "~/journeys/lib/content-schema";
import {
  deleteJourney,
  discardDraft,
  findDomain,
  loadEditorJourney,
  publishJourney,
  requireJourneyViewer,
  restoreRevision,
  saveDraft,
  toDomain,
  unpublishJourney,
} from "~/journeys/lib/journeys.server";
import { journeyTitle, sameContent } from "~/journeys/lib/journey";
import { addDependency, createModule, removeDependency, updateModule } from "~/journeys/lib/journey-edit";
import { validateJourney } from "~/journeys/lib/journey-validation";
import { domainPath, journeyPath, JOURNEYS_HOME, previewPath } from "~/journeys/lib/paths";
import { AccessButton } from "~/journeys/components/AccessDialog";
import { BackLink } from "~/components/ui/BackLink";
import type { Journey } from "~/journeys/lib/types";

export const meta: Route.MetaFunction = () => [{ title: "Edit journey · DALI OS" }];

export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const { domain, editor } = data as Awaited<ReturnType<typeof loader>>;
    return journeyTrail({ domain, journey: editor.role ? editor.draft : editor }, "Edit");
  },
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const viewer = await requireJourneyViewer(request);
  const domain = await findDomain(params.domain);
  if (!domain) throw redirect(JOURNEYS_HOME);
  const editor = await loadEditorJourney(viewer, domain.id, params.journeyId);
  if (!editor) throw redirect(domainPath(toDomain(domain).slug));
  return { domain: toDomain(domain), editor };
}

// Journey JSON carries whole lesson documents, so it outgrows the 1 MB default.
const MAX_BODY_BYTES = 8 * 1024 * 1024;

const bodySchema = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("save"), draft: journeyContentSchema, version: z.string(), base: journeyContentSchema.optional() }),
  z.object({ intent: z.literal("publish"), draft: journeyContentSchema, version: z.string() }),
  z.object({ intent: z.literal("restore"), revisionId: z.string() }),
  z.object({ intent: z.literal("unpublish") }),
  z.object({ intent: z.literal("discard") }),
  z.object({ intent: z.literal("delete") }),
]);

export async function action({ request, params }: Route.ActionArgs) {
  const viewer = await requireJourneyViewer(request);
  const body = await parseJson(request, bodySchema, MAX_BODY_BYTES);
  if (body instanceof Response) return body;
  const result = await (async () => {
    switch (body.intent) {
      case "save":
      case "publish": {
        const draft = parseJourneyContent(body.draft);
        if (!draft) return { ok: false as const, status: 400, error: "That draft couldn't be read." };
        if (body.intent === "save") {
          const base = body.base ? parseJourneyContent(body.base) : undefined;
          return saveDraft(viewer, params.journeyId, draft, body.version, base ?? undefined);
        }
        return publishJourney(viewer, params.journeyId, draft, body.version, request);
      }
      case "restore":
        return restoreRevision(viewer, params.journeyId, body.revisionId);
      case "unpublish":
        return unpublishJourney(viewer, params.journeyId, request);
      case "discard":
        return discardDraft(viewer, params.journeyId, request);
      case "delete":
        return deleteJourney(viewer, params.journeyId, request);
    }
  })();
  if (!result.ok) return data(result, { status: result.status });
  if (body.intent === "delete" || ("deleted" in result && result.deleted)) {
    throw redirect(domainPath(params.domain));
  }
  return { ...result, intent: body.intent };
}

// Autosaves change nothing the page reads back, so skip reloading after them.
export function shouldRevalidate({
  actionResult,
  defaultShouldRevalidate,
}: {
  actionResult?: unknown;
  defaultShouldRevalidate: boolean;
}) {
  if ((actionResult as { intent?: string } | undefined)?.intent === "save") return false;
  return defaultShouldRevalidate;
}

export default function JourneyEditorRoute({ loaderData }: Route.ComponentProps) {
  const { domain, editor } = loaderData;
  // Bumped after a discard so the working copy restarts from the server's draft.
  const [generation, setGeneration] = useState(0);
  if (!editor.role) {
    return (
      <NoEditAccess
        journeyName={editor.title.trim() || "Untitled journey"}
        owners={editor.owners}
        backHref={domainPath(domain.slug)}
        viewHref={editor.isPublished ? journeyPath(domain.slug, editor.id) : undefined}
      />
    );
  }
  if (editor.published) {
    return <PublishedLockScreen domain={domain} journey={editor.published} />;
  }
  return (
    <JourneyEditor
      key={`${editor.draft.id}:${generation}`}
      onDiscarded={() => setGeneration((g) => g + 1)}
      domain={domain}
      draft={editor.draft}
      published={editor.published}
      version={editor.version}
      isOwner={editor.role === "owner"}
    />
  );
}

/** A live journey can't be edited: unpublishing pins started learners to the current version and unlocks the draft. */
function PublishedLockScreen({
  domain,
  journey,
}: {
  domain: { slug: string; name: string };
  journey: Journey;
}) {
  const dialog = useDialog();
  const lifecycle = useFetcher<{ ok: boolean; error?: string }>();
  const busy = lifecycle.state !== "idle";

  const handleUnpublish = async () => {
    const ok = await dialog.confirm({
      title: `Unpublish ${journeyTitle(journey)}?`,
      description:
        "New learners won't see it until you publish again. Learners who already started keep the version they're on, and can switch to the new one when it's out.",
      confirmLabel: "Unpublish",
    });
    if (ok) lifecycle.submit({ intent: "unpublish" }, { method: "post", encType: "application/json" });
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="shrink-0">
        <BackLink to={domainPath(domain.slug)}>{`${domain.name} journeys`}</BackLink>
        <PageTitle className="mt-2">{journeyTitle(journey)}</PageTitle>
      </header>
      <div className="border border-border bg-card max-w-xl rounded-os-card p-6">
        <p className="flex items-center gap-2 text-sm font-medium text-os-green">
          <span className="h-2 w-2 rounded-full bg-os-green" aria-hidden />
          Published
        </p>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          This journey is live, so it can't be edited. Unpublish it to make changes. Learners who already started keep
          the version they're on until they choose to update.
        </p>
        {lifecycle.data && !lifecycle.data.ok && <p className="mt-3 text-sm text-destructive">{lifecycle.data.error}</p>}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button type="button" onClick={handleUnpublish} disabled={busy} className={buttonClasses("primary")}>
            Unpublish to edit
          </button>
          <Link to={journeyPath(domain.slug, journey.id)} className={buttonClasses("secondary")}>
            <Eye className="size-icon" aria-hidden />
            View live
          </Link>
          <AccessButton journeyId={journey.id} variant="button" size="md" />
        </div>
      </div>
    </div>
  );
}

function JourneyStatus({ state, isLive, hasChanges, justPublished, overlap }: { state: SaveState; isLive: boolean; hasChanges: boolean; justPublished: boolean; overlap?: boolean }) {
  const dot = (cls: string) => <span className={cn("h-2 w-2 rounded-full", cls)} aria-hidden />;
  if (state === "error") return <SaveStatus state="error" />;
  if (state === "saving" || state === "unsaved") return <SaveStatus state="saving" />;
  let content;
  if (state === "conflict" && overlap) content = <>{dot("bg-os-amber")}Not saved: overlapping changes</>;
  else if (state === "conflict") content = <>{dot("bg-destructive")}Someone else changed this journey</>;
  else if (justPublished) content = <><Check className="size-icon text-os-green" aria-hidden />Published</>;
  else if (!isLive) content = <>{dot("bg-os-amber")}Draft</>;
  else if (hasChanges) content = <>{dot("bg-os-amber")}Unpublished changes</>;
  else content = <>{dot("bg-os-green")}Up to date with live</>;
  return (
    <p className="flex shrink-0 items-center gap-2 whitespace-nowrap text-sm text-muted-foreground" aria-live="polite">
      {content}
    </p>
  );
}

function LayoutSwitch({ layout, onChange }: { layout: "map" | "list"; onChange: (next: "map" | "list") => void }) {
  return (
    <Segmented
      ariaLabel="Module layout"
      value={layout}
      onChange={onChange}
      options={[
        { value: "map", label: "Map" },
        { value: "list", label: "List" },
      ]}
    />
  );
}

function JourneyEditor({
  domain,
  draft: initialDraft,
  published,
  version,
  isOwner,
  onDiscarded,
}: {
  domain: { slug: string; name: string };
  draft: Journey;
  published: Journey | null;
  version: string;
  isOwner: boolean;
  onDiscarded: () => void;
}) {
  const dialog = useDialog();
  const navigate = useNavigate();
  const { revalidate } = useRevalidator();
  const { draft, edit, state, error, publish, retry, publishing, published: publishCount, pending, resolve, mergedCount } = useDraftAutosave(initialDraft, version);
  const [historyOpen, setHistoryOpen] = useState(false);
  const toast = useToast();
  useEffect(() => {
    if (mergedCount > 0) toast.info("Merged in changes someone else saved.");
  }, [mergedCount, toast]);
  const lifecycle = useFetcher<{ ok: boolean; intent?: string; error?: string }>();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [justPublished, setJustPublished] = useState(false);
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

  useEffect(() => {
    if (!publishCount) return;
    setJustPublished(true);
    const timer = window.setTimeout(() => setJustPublished(false), 2000);
    return () => window.clearTimeout(timer);
  }, [publishCount]);

  const issues = useMemo(() => validateJourney(draft), [draft]);
  const issueCounts = useMemo(
    () =>
      issues.reduce<Record<string, number>>((acc, i) => {
        if (i.moduleId) acc[i.moduleId] = (acc[i.moduleId] ?? 0) + 1;
        return acc;
      }, {}),
    [issues],
  );

  const isLive = published !== null;
  const hasChanges = !published || !sameContent(draft, published);
  const selected = draft.modules.find((m) => m.id === selectedId) ?? null;

  const handleAddModule = () => {
    const mod = createModule(draft, selectedId);
    edit((j) => ({ ...j, modules: [...j.modules, mod] }));
    setSelectedEdgeId(null);
    setSelectedId(mod.id);
  };

  const handleRemoveSelectedEdge = () => {
    const parsed = selectedEdgeId ? parseEdgeId(selectedEdgeId) : null;
    if (parsed) edit((j) => removeDependency(j, parsed.moduleId, parsed.prereqId));
    setSelectedEdgeId(null);
  };

  const handleDiscard = async () => {
    const ok = await dialog.confirm(
      isLive
        ? { title: "Discard unpublished changes?", description: "The draft goes back to what learners see now.", confirmLabel: "Discard", tone: "destructive" }
        : { title: "Discard this journey?", description: "It has never been published, so it's deleted.", confirmLabel: "Discard", tone: "destructive" },
    );
    if (ok) lifecycle.submit({ intent: "discard" }, { method: "post", encType: "application/json" });
  };

  const handleDelete = async () => {
    const ok = await dialog.confirm({
      title: `Delete ${journeyTitle(draft)}?`,
      description: isLive ? "It disappears for learners right away, along with their progress." : undefined,
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (ok) lifecycle.submit({ intent: "delete" }, { method: "post", encType: "application/json" });
  };

  // The fetcher goes idle only after the loaders have reloaded, so the fresh
  // draft is already in hand when the editor remounts.
  useEffect(() => {
    if (lifecycle.state === "idle" && lifecycle.data?.ok && (lifecycle.data.intent === "discard" || lifecycle.data.intent === "restore")) onDiscarded();
  }, [lifecycle.state, lifecycle.data, onDiscarded]);

  return (
    <div className="flex flex-col gap-4">
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <BackLink to={domainPath(domain.slug)}>{`${domain.name} journeys`}</BackLink>
          <div className="mt-2 flex min-w-0 items-center gap-3">
            <PageTitle>
              <InlineEdit
                variant="quiet"
                ariaLabel="Journey title"
                placeholder="Untitled journey"
                value={draft.title}
                allowEmpty
                fit
                onSave={(title) => edit((j) => ({ ...j, title }))}
                className="max-w-full text-2xl font-semibold"
              />
            </PageTitle>
            <JourneyStatus state={state} isLive={isLive} hasChanges={hasChanges} justPublished={justPublished} overlap={!!pending} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <AccessButton journeyId={draft.id} variant="button" size="md" />
          {state === "conflict" && pending && <ConflictResolution conflicts={pending.conflicts} onResolve={resolve} />}
          {state === "conflict" && !pending && (
            <button type="button" onClick={() => revalidate()} className={buttonClasses("secondary")}>
              Reload
            </button>
          )}
          {state === "error" && (
            <button type="button" onClick={retry} className={buttonClasses("secondary")} title={error ?? undefined}>
              Try again
            </button>
          )}
          {hasChanges && (isLive || isOwner) && (
            <button type="button" onClick={handleDiscard} className={buttonClasses("secondary")}>
              Discard
            </button>
          )}
          <button type="button" onClick={() => setHistoryOpen(true)} className={buttonClasses("secondary")}>
            <History className="size-icon" aria-hidden />
            History
          </button>
          <button
            type="button"
            onClick={() => navigate(previewPath(domain.slug, draft.id))}
            disabled={state !== "saved"}
            title={state === "saved" ? "See the draft as a learner, with every module open" : "Wait for your changes to save"}
            className={buttonClasses("secondary")}
          >
            <MonitorPlay className="size-icon" aria-hidden />
            Preview
          </button>
          {isLive && (
            <Link to={journeyPath(domain.slug, draft.id)} className={buttonClasses("secondary")}>
              <Eye className="size-icon" aria-hidden />
              View live
            </Link>
          )}
          <button
            type="button"
            onClick={publish}
            disabled={!hasChanges || issues.length > 0 || publishing || state === "conflict"}
            title={issues.length > 0 ? "Fix the listed issues first" : undefined}
            className={buttonClasses("primary")}
          >
            Publish
          </button>
        </div>
      </header>

      <HistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        historyPath={`${journeyPath(domain.slug, draft.id)}/history`}
        canRestore
        onRestore={(revisionId) => {
          setHistoryOpen(false);
          lifecycle.submit({ intent: "restore", revisionId }, { method: "post", encType: "application/json" });
        }}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        {layout === "list" ? (
          <button type="button" onClick={handleAddModule} className={buttonClasses("secondary")}>
            <Plus className="size-icon-sm" aria-hidden />
            Add module
          </button>
        ) : (
          <span />
        )}
        <LayoutSwitch layout={layout} onChange={setLayout} />
      </div>

      {layout === "list" ? (
        <div className="flex flex-col gap-4">
          <EditorModuleList journey={draft} issues={issues} onChange={edit} />
        </div>
      ) : (
      <div className="flex flex-col gap-4">
        <div className="relative h-[60vh] min-h-[360px] border border-border bg-os-well shrink-0 overflow-hidden rounded-os-card">
              <EditorGraph
                journey={draft}
                selectedId={selectedId}
                selectedEdgeId={selectedEdgeId}
                issueCounts={issueCounts}
                onSelectModule={setSelectedId}
                onSelectEdge={setSelectedEdgeId}
                onMove={(id, position) => edit((j) => updateModule(j, id, (m) => ({ ...m, position })))}
                onConnect={(prereqId, moduleId) => edit((j) => addDependency(j, moduleId, prereqId))}
                onRemoveDependency={(moduleId, prereqId) => {
                  edit((j) => removeDependency(j, moduleId, prereqId));
                  setSelectedEdgeId(null);
                }}
              />
              <div className="absolute left-4 top-4 flex flex-wrap items-center gap-2" data-graph-controls>
            <button type="button" onClick={handleAddModule} className={buttonClasses("secondary")}>
              <Plus className="size-icon-sm" aria-hidden />
              {selected ? "Add module after this" : "Add module"}
            </button>
            {selectedEdgeId && (
              <button type="button" onClick={handleRemoveSelectedEdge} className={buttonClasses("secondary", "md", undefined, false, "danger")}>
                <Unlink2 className="size-icon-sm" aria-hidden />
                Remove dependency
              </button>
            )}
          </div>
        </div>

        <aside
          aria-label={selected ? "Module editor" : "Journey settings"}
          className="border border-border bg-card flex flex-col rounded-os-card"
        >
          {selected ? (
            <ModuleEditorPanel
              key={selected.id}
              journey={draft}
              module={selected}
              issues={issues.filter((i) => i.moduleId === selected.id)}
              onChange={edit}
              onClose={() => setSelectedId(null)}
            />
          ) : (
            <JourneyOverviewPanel
              journey={draft}
              issues={issues}
              isPublished={isLive}
              isOwner={isOwner}
              onChange={edit}
              onDelete={handleDelete}
              onSelectModule={(id) => {
                setSelectedEdgeId(null);
                setSelectedId(id);
              }}
            />
          )}
        </aside>
      </div>
      )}
    </div>
  );
}
