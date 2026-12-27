import { journeyTrail } from "~/journeys/lib/journey-trail";
import { PageTitle } from "~/components/PageTitle";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { data, redirect, useFetcher, useNavigate, useRevalidator, useSearchParams } from "react-router";
import { ArrowRight, History, Lock, Plus, Settings, ShieldCheck, Trash2, Undo2, Unlink2 } from "lucide-react";
import { z } from "zod";
import type { Route } from "./+types/journeys.$domain.$journeyId.edit";
import { EditorBar } from "~/components/shell/EditorBar";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { Button, buttonClasses } from "~/components/ui/Button";
import { Notice } from "~/components/ui/Notice";
import { useIsMobile } from "~/hooks/useIsMobile";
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
import { JourneySettingsDrawer } from "~/journeys/components/editor/JourneySettingsDrawer";
import { ModuleEditorPanel } from "~/journeys/components/editor/ModuleEditorPanel";
import { PublishDialog } from "~/journeys/components/editor/PublishDialog";
import { useDraftAutosave } from "~/journeys/components/editor/useDraftAutosave";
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
import { hasLab, journeyTitle } from "~/journeys/lib/journey";
import { countChanges, draftChanges, sayChanges } from "~/journeys/lib/journey-diff";
import { addDependency, createModule, removeDependency, updateModule } from "~/journeys/lib/journey-edit";
import { validateJourney } from "~/journeys/lib/journey-validation";
import { domainPath, journeyPath, JOURNEYS_HOME, previewPath } from "~/journeys/lib/paths";
import { AccessDialog } from "~/journeys/components/AccessDialog";
import type { Journey } from "~/journeys/lib/types";

export const meta: Route.MetaFunction = () => [{ title: "Edit journey · DALI OS" }];

export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const { domain, editor } = data as Awaited<ReturnType<typeof loader>>;
    return journeyTrail({ domain, journey: editor.role ? editor.draft : editor });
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

export async function clientAction({ serverAction }: Pick<Route.ClientActionArgs, "serverAction">) {
  try {
    const result = await serverAction();
    return result instanceof Response || result.ok ? result : data(result, { status: result.status });
  } catch (err) {
    if (err instanceof Response) throw err;
    return data({ ok: false as const, status: 0, error: "Your changes didn't save. Check your connection and try again." }, { status: 500 });
  }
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
  const onReplaced = useCallback(() => setGeneration((g) => g + 1), []);
  // Loader data commits in a transition, so the editor restarts only once the reloaded draft is here.
  const reloadedFrom = useRef<typeof editor | null>(null);
  useEffect(() => {
    if (!reloadedFrom.current || reloadedFrom.current === editor) return;
    reloadedFrom.current = null;
    onReplaced();
  }, [editor, onReplaced]);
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
  return (
    <JourneyEditor
      key={`${editor.draft.id}:${generation}`}
      learners={editor.learners}
      staleDecks={editor.staleDecks}
      onReplaced={onReplaced}
      onReload={() => {
        reloadedFrom.current = editor;
      }}
      domain={domain}
      draft={editor.draft}
      published={editor.published}
      version={editor.version}
      everPublished={editor.everPublished}
      isOwner={editor.role === "owner"}
    />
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

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function JourneyEditor({
  domain,
  draft: initialDraft,
  published,
  version,
  isOwner,
  learners,
  staleDecks,
  everPublished,
  onReplaced,
  onReload,
}: {
  domain: { slug: string; name: string };
  draft: Journey;
  published: Journey | null;
  version: string;
  isOwner: boolean;
  /** People who started it. */
  learners: number;
  staleDecks: string[];
  everPublished: boolean;
  /** The server's draft replaced the one being edited, so start again from it. */
  onReplaced: () => void;
  onReload: () => void;
}) {
  const dialog = useDialog();
  const navigate = useNavigate();
  const phone = useIsMobile();
  const { revalidate } = useRevalidator();
  const { draft, edit, state, error, publish, retry, publishing, publishedTo, pending, resolve, mergedCount } = useDraftAutosave(initialDraft, version);
  const [open, setOpen] = useState<"history" | "settings" | "access" | "publish" | null>(null);
  const [reloading, setReloading] = useState(false);
  const [moduleToShow, setModuleToShow] = useState<{ id: string } | null>(null);
  const toast = useToast();
  // A kept tab runs its effects again each time it is shown.
  const handled = useRef<{ mergedCount: number; published: unknown; lifecycle: unknown }>({ mergedCount: 0, published: null, lifecycle: undefined });
  useEffect(() => {
    if (mergedCount === handled.current.mergedCount) return;
    handled.current.mergedCount = mergedCount;
    toast.info("Merged in changes someone else saved.");
  }, [mergedCount, toast]);
  const lifecycle = useFetcher<{ ok: boolean; intent?: string; error?: string }>();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const asked = params.get("layout");
  const layout: "map" | "list" = asked === "list" || asked === "map" ? asked : phone ? "list" : "map";
  const setLayout = (next: "map" | "list") => {
    setModuleToShow(null);
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        p.set("layout", next);
        return p;
      },
      { replace: true },
    );
  };

  useEffect(() => {
    if (!publishedTo || handled.current.published === publishedTo) return;
    handled.current.published = publishedTo;
    setOpen(null);
    const { offered } = publishedTo;
    toast.success(offered > 0 ? `Published. ${offered === 1 ? "1 person" : `${offered} people`} will be offered the update.` : "Published");
  }, [publishedTo, toast]);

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
  const changes = useMemo(() => (published ? draftChanges(published, draft, staleDecks) : null), [published, draft, staleDecks]);
  const draftDiffers = !published || countChanges(draftChanges(published, draft)) > 0;
  const hasChanges = draftDiffers || staleDecks.length > 0;
  const changeTags = useMemo(() => {
    const tags: Record<string, "Added" | "Edited"> = {};
    for (const m of changes?.added ?? []) tags[m.id] = "Added";
    for (const m of changes?.edited ?? []) tags[m.id] = "Edited";
    return tags;
  }, [changes]);
  const selected = draft.modules.find((m) => m.id === selectedId) ?? null;
  const labs = draft.modules.filter(hasLab).length;
  const starts = draft.modules.filter((m) => m.dependsOn.length === 0).length;
  const settled = state === "saved" && lifecycle.state === "idle";

  // The reason a publish failed shows on the page, which the dialog would cover.
  useEffect(() => {
    if (state === "conflict" || state === "error") setOpen((o) => (o === "publish" ? null : o));
  }, [state]);

  const handleAddModule = () => {
    const mod = createModule(draft, layout === "map" ? selectedId : null);
    edit((j) => ({ ...j, modules: [...j.modules, mod] }));
    if (layout === "list") return;
    setSelectedEdgeId(null);
    setSelectedId(mod.id);
  };

  const handleRemoveSelectedEdge = () => {
    const parsed = selectedEdgeId ? parseEdgeId(selectedEdgeId) : null;
    if (parsed) edit((j) => removeDependency(j, parsed.moduleId, parsed.prereqId));
    setSelectedEdgeId(null);
  };

  const send = (body: { intent: "discard" | "delete" | "unpublish" } | { intent: "restore"; revisionId: string }) =>
    lifecycle.submit(body, { method: "post", encType: "application/json" });

  const handleDiscard = async () => {
    const changes = published && draftChanges(published, draft);
    const lost = changes && countChanges(changes);
    const ok = await dialog.confirm(
      isLive
        ? {
            title: "Discard changes?",
            description: `${lost && changes ? `You lose ${plural(lost, "edit")}: ${sayChanges(changes)}.` : "Your edits are dropped."} The live version stays as it is.`,
            confirmLabel: "Discard",
            tone: "destructive",
          }
        : everPublished
          ? { title: "Discard changes?", description: "The draft goes back to the last published version.", confirmLabel: "Discard", tone: "destructive" }
          : { title: "Discard this journey?", description: "It has never been published, so it's deleted.", confirmLabel: "Discard", tone: "destructive" },
    );
    if (ok) send({ intent: "discard" });
  };

  const handleUnpublish = async () => {
    const ok = await dialog.confirm({
      title: `Unpublish ${journeyTitle(draft)}?`,
      description:
        "New learners won't see it until you publish again. Learners who already started keep the version they're on, and can switch to the new one when it's out.",
      confirmLabel: "Unpublish",
    });
    if (ok) send({ intent: "unpublish" });
  };

  const handleDelete = async () => {
    const ok = await dialog.confirm({
      title: `Delete ${journeyTitle(draft)}?`,
      description: isLive || learners > 0 ? "It disappears for learners right away, along with their progress." : undefined,
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (ok) send({ intent: "delete" });
  };

  // The fetcher goes idle only after the loaders have reloaded, so the fresh
  // draft is already in hand when the editor remounts.
  useEffect(() => {
    if (lifecycle.state !== "idle" || !lifecycle.data || handled.current.lifecycle === lifecycle.data) return;
    handled.current.lifecycle = lifecycle.data;
    if (!lifecycle.data.ok) toast.error(lifecycle.data.error ?? "That didn't work. Try again.");
    else if (lifecycle.data.intent !== "delete") onReplaced();
  }, [lifecycle.state, lifecycle.data, onReplaced, toast]);

  const openModule = (id: string) => {
    setOpen(null);
    setSelectedEdgeId(null);
    if (layout === "map") setSelectedId(id);
    else setModuleToShow({ id });
  };

  return (
    <div className="flex flex-col gap-4">
      <EditorBar
        status={isLive ? "Live" : "Draft"}
        hasChanges={isLive && hasChanges}
        save={state === "conflict" ? undefined : state === "unsaved" ? "saving" : state}
        onRetrySave={retry}
        preview={{
          pending: state === "saving" || state === "unsaved",
          onClick: () => (state === "saved" ? navigate(previewPath(domain.slug, draft.id)) : toast.info("Wait for your changes to save")),
        }}
        publish={{
          label: isLive ? "Publish changes" : "Publish",
          pending: publishing,
          onClick: () => setOpen("publish"),
          disabledReason:
            (!hasChanges && "There are no changes to publish") || (state === "conflict" && "Someone else changed this journey"),
        }}
      />
      <PageBarMenuItems
        items={[
          isLive && { group: "overflow", key: "view-live", label: "View live", icon: ArrowRight, to: journeyPath(domain.slug, draft.id) },
          { group: "place", key: "access", label: "Access", icon: ShieldCheck, onSelect: () => setOpen("access") },
          { group: "contents", key: "history", label: "Version history", icon: History, onSelect: () => setOpen("history") },
          { group: "contents", key: "settings", label: "Settings", icon: Settings, onSelect: () => setOpen("settings") },
          draftDiffers &&
            (isLive || isOwner) && { group: "end", key: "discard", label: "Discard changes", icon: Undo2, safety: "asks", disabled: !settled, onSelect: () => void handleDiscard() },
          isLive && { group: "end", key: "unpublish", label: "Unpublish", icon: Lock, safety: "asks", disabled: !settled, onSelect: () => void handleUnpublish() },
          isOwner && { group: "end", key: "delete", label: "Delete journey", icon: Trash2, destructive: true, safety: "asks", onSelect: () => void handleDelete() },
        ]}
      />

      <header className="flex shrink-0 flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <PageTitle>
            <InlineEdit
              variant="quiet"
              ariaLabel="Journey title"
              placeholder="Untitled journey"
              value={draft.title}
              allowEmpty
              fit
              onSave={(title) => edit((j) => ({ ...j, title }))}
              className="max-w-full text-2xl font-bold"
            />
          </PageTitle>
          <p className="text-sm text-muted-foreground">
            {[plural(draft.modules.length, "module"), labs > 0 && plural(labs, "lab"), draft.modules.length > 0 && plural(starts, "starting point")].filter(Boolean).join(", ")}
          </p>
        </div>
        <LayoutSwitch layout={layout} onChange={setLayout} />
      </header>

      {state === "conflict" && (
        <Notice
          tone="warning"
          action={
            pending ? (
              <ConflictResolution conflicts={pending.conflicts} onResolve={resolve} />
            ) : (
              <Button
                variant="secondary"
                pending={reloading}
                onClick={() => {
                  setReloading(true);
                  onReload();
                  void revalidate();
                }}
              >
                Reload
              </Button>
            )
          }
        >
          {pending
            ? "Someone else changed the same parts. Your changes aren't saved until you choose which to keep."
            : "Someone else changed this journey. Reload to get their version. Your last edits here aren't saved."}
        </Notice>
      )}
      {state === "error" && error && (
        <Notice
          tone="danger"
          action={
            <Button variant="secondary" onClick={retry}>
              Try again
            </Button>
          }
        >
          {error}
        </Notice>
      )}

      {open === "access" && <AccessDialog journeyId={draft.id} onClose={() => setOpen(null)} />}
      {open === "settings" && <JourneySettingsDrawer journey={draft} isLive={isLive} onChange={edit} onClose={() => setOpen(null)} />}
      {open === "publish" && (
        <PublishDialog
          journey={draft}
          changes={changes}
          learners={learners}
          issues={issues}
          publishing={publishing}
          onPublish={publish}
          onOpenModule={openModule}
          onClose={() => setOpen(null)}
        />
      )}
      <HistoryDrawer
        open={open === "history"}
        onClose={() => setOpen(null)}
        historyPath={`${journeyPath(domain.slug, draft.id)}/history`}
        canRestore
        onRestore={(revisionId) => {
          setOpen(null);
          send({ intent: "restore", revisionId });
        }}
      />

      {layout === "list" ? (
        <div className="flex flex-col gap-4">
          <EditorModuleList journey={draft} issues={issues} changes={changeTags} moduleToShow={moduleToShow} onChange={edit} />
          <button type="button" onClick={handleAddModule} className={buttonClasses("secondary", "md", "self-start max-md:w-full")}>
            <Plus className="size-icon-sm" aria-hidden />
            Add module
          </button>
        </div>
      ) : (
        <>
          <div
            className={cn(
              "relative min-h-[360px] shrink-0 overflow-hidden rounded-os-card border border-border bg-os-well",
              selected ? "h-[50vh]" : "h-[calc(100dvh-13rem)]",
            )}
          >
            <EditorGraph
              journey={draft}
              selectedId={selectedId}
              selectedEdgeId={selectedEdgeId}
              issueCounts={issueCounts}
              changes={changeTags}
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
          {selected && (
            <aside aria-label="Module editor" className="flex flex-col rounded-os-card border border-border bg-card">
              <ModuleEditorPanel
                key={selected.id}
                journey={draft}
                module={selected}
                issues={issues.filter((i) => i.moduleId === selected.id)}
                onChange={edit}
                onClose={() => setSelectedId(null)}
              />
            </aside>
          )}
        </>
      )}
    </div>
  );
}
