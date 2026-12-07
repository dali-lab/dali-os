import { useLoaderData, useSearchParams, useNavigate, useLocation, redirect } from "react-router";
import type { ShouldRevalidateFunctionArgs } from "react-router";
import type { Route } from "./+types/drive.hub";
import { FileText, ClipboardList, FileSignature, Paperclip, Plus, ChevronDown, LayoutTemplate, Tag as TagIcon, Trash2, MoreHorizontal, X, Shapes, Presentation, NotebookPen } from "lucide-react";
import { useState, useCallback, useEffect, useRef, useMemo } from "react";
import { requireLabViewer } from "~/lib/lab-viewer.server";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { loadSpacesColumn } from "~/drive/lib/space-data.server";
import { getUserRoles } from "~/lib/roles";
import { resolveTermFilter } from "~/lib/terms";
import { useDriveScopes } from "~/components/drive/use-drive-scopes";
import { useDriveFavorites } from "~/components/drive/use-drive-favorites";
import { TermFilter } from "~/components/TermFilter";
import { loadAllDocTags, loadItemTagIds } from "~/drive/lib/drive-hub.server";
import { buildDriveScopeArgs } from "~/drive/lib/drive-scope-args.server";
import { loadDriveScopeContents, loadDriveScopeList } from "~/drive/lib/drive-scopes.server";
import type { DriveItem } from "~/drive/lib/drive.server";
import { DriveBrowser } from "~/components/drive/DriveBrowser";
import type { FileDropOptions, RowActions } from "~/components/drive/DriveBrowser";
import { DriveTagFilter } from "~/components/drive/DriveTagFilter";
import { DRIVE_TOOLBAR_BTN, DRIVE_TOOLBAR_ICON_BTN } from "~/components/drive/toolbar";
import { FolderPicker } from "~/components/drive/FolderPicker";
import { locateFolder, locationOf, type LocatableScope } from "~/components/drive/location";
import { itemTrail } from "~/components/notebooks/note-trail";
import { destinationLabel, driveName } from "~/components/drive/action-toast";
import { canDo, cannotDeleteReason } from "~/drive/lib/item-can";
import { itemCount } from "~/components/drive/move-batch";
import { withoutHidden, usePendingHidden } from "~/components/drive/pending-hidden";
import { runTrash } from "~/components/drive/trash-batch";
import { useDriveHubMoves } from "~/components/drive/use-drive-hub-moves";
import { DriveHistoryContext, useDriveHistory, useDriveHistoryKeys } from "~/components/drive/use-drive-history";
import { useDriveFileUpload } from "~/components/drive/useDriveFileUpload";
import { DriveUploadInput } from "~/components/drive/DriveUploadInput";
import type { UploadBlocked, UploadDestination, UploadTarget } from "~/components/drive/useDriveFileUpload";
import { useDialog } from "~/components/ui/dialog";
import { useOpenBeside } from "~/components/side-panel/use-side-panel";
import { useToast } from "~/components/ui/toast";
import { driveNoticeMessage } from "~/drive/lib/drive-notices";
import { Menu, Select } from "~/components/ui/floating";
import { parseTypeFilter, type DriveTypeFilter } from "~/components/drive/type-filter";
import { cn } from "~/lib/cn";
import { findHiringFolder } from "~/drive/lib/drive-roots.server";
import { ALL_PROJECTS_SPACE_KEY, isProcessRootSpace, isVirtualSpace, sharedSpaceItems, SHARED_SPACE_KEY } from "~/drive/lib/drive-spaces";
import { filterPillClass } from "~/components/ui/floating/styles";
import { NewMenu } from "~/components/drive/NewMenu";
import { TemplatePicker, type TemplateTarget } from "~/components/drive/TemplatePicker";
import { TrashPanel } from "~/components/drive/TrashPanel";
import { SpacesLayoutContext } from "~/components/drive/spaces/spaces-layout";
import { SpacesColumn, type ActiveSpace } from "~/components/drive/spaces/SpacesColumn";
import { SpaceHeader, SpaceInfoCard } from "~/components/drive/spaces/SpaceHeader";
import { HomePanel } from "~/components/drive/spaces/HomePanel";
import { PastPanel } from "~/components/drive/spaces/PastPanel";
import { activeSpaceFor, describeSpace } from "~/components/drive/spaces/space-of-scope";
import { spaceHref } from "~/drive/lib/space-ui";
import { scopeKindOf, isReadOnlyForAlumni, resolveWorkspaceId, groupRootBlock, makeScopeActions, type ScopeActions } from "~/components/drive/scope-actions";

export const meta: Route.MetaFunction = () => [{ title: "Drive · DALI OS" }];

// Drive is a single route whose meaningful context is the active scope (?scope=),
// each with different access rules — so the guide is keyed per scope rather than
// per route. Every project scope collapses to one `drive.project` guide (the
// default branch) to avoid a near-identical guide per project.
export const handle = {
  /** The open space and folder, for the page bar's trail. */
  shellTrail: (data: unknown, params: URLSearchParams) => {
    const scopes = (data as { driveScopes?: LocatableScope[] } | undefined)?.driveScopes;
    const scopeId = params.get("scope");
    if (!scopes || !scopeId) return null;
    const folderId = params.get("folder");
    const scope = scopes.find((s) => s.id === scopeId);
    const location = (folderId ? locateFolder(scopes, folderId) : null) ?? (scope ? locationOf(scope, null) : null);
    return location ? [{ label: "Drive", to: "/drive" }, ...itemTrail(location, "").slice(0, -1)] : null;
  },
};

// The loader returns the drive list and the open drive's contents; other drives
// load through /api/drive/scope and writes refetch only the drives they touch.
// So a query-only change stays client-side, except `?term=`, which changes
// which project drives exist and has to reach the loader.
export function shouldRevalidate({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (formMethod && formMethod.toUpperCase() !== "GET") return defaultShouldRevalidate;
  if (currentUrl.pathname === nextUrl.pathname && currentUrl.search !== nextUrl.search) {
    if (currentUrl.searchParams.get("term") !== nextUrl.searchParams.get("term")) {
      return defaultShouldRevalidate;
    }
    return false;
  }
  return defaultShouldRevalidate;
}

// The unified Drive hub — the app's only document/forms browsing surface.
// Browse is the only main view. Type filter chips (All · Documents · Files ·
// Forms) filter the tree. The New ▾ menu includes real upload and from-template
// flows. Signed agreements stay in Settings → Agreements. Templates are a
// creation aid in the New menu, plus a browseable gallery at /drive/templates
// (surfaced by the Templates toolbar link when the `templates` flag is on).
// A tag chip as the Drive hands it to the client.
export type DocTagOut = { id: string; label: string; slug: string; color: string | null };

export async function loader({ request }: Route.LoaderArgs) {
  const { auth } = await requireLabViewer(request);

  const userId = auth.user.sub;
  const [roles, termFilter] = await Promise.all([
    getUserRoles(userId, request),
    resolveTermFilter(request),
  ]);
  // isCore is the gate for agreement authoring. Passed down as canManageAgreements
  // so drive.server.ts doesn't re-derive it.
  const userCanManageAgreements = roles.isCore;

  const url = new URL(request.url);
  const requestedScope = url.searchParams.get("scope") ?? (url.pathname.startsWith("/hiring/library") ? "hiring" : null);
  const requestedFolder = url.searchParams.get("folder");
  if (requestedScope === "hiring") {
    const hiringFolderId = await findHiringFolder();
    const next = new URLSearchParams(url.search);
    next.set("scope", "core");
    if (hiringFolderId) next.set("folder", hiringFolderId);
    throw redirect(`${url.pathname}?${next}`);
  }

  const spacesOn = !url.pathname.startsWith("/hiring/library") && (await isFeatureEnabled("drive-spaces", userId, roles, request));
  const termId = termFilter.isAll ? null : termFilter.termId;
  const [args, allTags, spaces] = await Promise.all([
    buildDriveScopeArgs({ auth, isCore: roles.isCore, termId, request, withOwners: spacesOn }),
    loadAllDocTags(),
    spacesOn ? loadSpacesColumn({ userId, isCore: roles.isCore, termId }) : null,
  ]);
  const drives = await loadDriveScopeList(args);

  let open = requestedScope && drives.some((d) => d.id === requestedScope) ? ((await loadDriveScopeContents(args, [requestedScope]))[0] ?? null) : null;
  if (requestedScope === "projects" && requestedFolder && !open?.items.some((i) => i.id === requestedFolder)) {
    const [elsewhere] = await loadDriveScopeContents(args, [ALL_PROJECTS_SPACE_KEY]);
    if (elsewhere?.items.some((i) => i.id === requestedFolder)) {
      const next = new URLSearchParams(url.search);
      next.set("scope", ALL_PROJECTS_SPACE_KEY);
      throw redirect(`${url.pathname}?${next}`);
    }
  }

  return {
    driveScopes: drives.map((d) => (open && d.id === open.id ? open : d)),
    allTags,
    spaces,
    itemTagIds: open ? await loadItemTagIds([open]) : {},
    terms: termFilter.terms,
    selectedTerm: termFilter.selected,
    canManageAgreements: userCanManageAgreements,
    isAlumni: roles.isAlumni,
    // My Drive is the Member workspace keyed by the viewer's own id — the
    // cross-drive move needs it to name the source workspace it's leaving.
    viewerId: userId,
  };
}

export type DriveHubData = Exclude<Awaited<ReturnType<typeof loader>>, Response>;
type LoaderData = DriveHubData;

export type DriveScope = LoaderData["driveScopes"][number];

// ── Type filter ────────────────────────────────────────────────────────────────

const TYPE_FILTERS: {
  value: DriveTypeFilter;
  label: string;
  icon: React.ReactNode;
  /** When set, chip is only visible if the viewer holds this capability. */
  requiresCap?: "canManageAgreements";
}[] = [
  { value: "all", label: "All", icon: null },
  { value: "doc", label: "Documents", icon: <FileText className="w-3.5 h-3.5" /> },
  { value: "notebook", label: "Notebooks", icon: <NotebookPen className="w-3.5 h-3.5" /> },
  { value: "whiteboard", label: "Whiteboards", icon: <Shapes className="w-3.5 h-3.5" /> },
  { value: "slides", label: "Slide decks", icon: <Presentation className="w-3.5 h-3.5" /> },
  { value: "file", label: "Files", icon: <Paperclip className="w-3.5 h-3.5" /> },
  { value: "form", label: "Forms", icon: <ClipboardList className="w-3.5 h-3.5" /> },
  { value: "agreement", label: "Agreements", icon: <FileSignature className="w-3.5 h-3.5" />, requiresCap: "canManageAgreements" },
  { value: "rubric", label: "Rubrics", icon: <ClipboardList className="w-3.5 h-3.5" />, requiresCap: "canManageAgreements" },
];

// ── Template picker ────────────────────────────────────────────────────────────

export default function DriveHub() {
  const {
    driveScopes: listedScopes,
    allTags,
    spaces,
    itemTagIds: loaderTagIds,
    terms,
    selectedTerm,
    canManageAgreements,
    isAlumni,
    viewerId,
  } = useLoaderData<typeof loader>();
  const [searchParams, setSearchParams] = useSearchParams();
  const hubToast = useToast();
  // Reveal in Drive arrives with ?select=<id>, and a redirect into Drive can
  // carry ?notice=<key>: the browser takes each once, and they leave the URL so
  // a refresh or a shared link does not replay them.
  const [initialSelectedId] = useState(() => searchParams.get("select") ?? undefined);
  const [initialNotice] = useState(() => driveNoticeMessage(searchParams.get("notice")));
  useEffect(() => {
    if (initialNotice) hubToast.info(initialNotice);
    if (!initialSelectedId && !searchParams.has("notice")) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("select");
        next.delete("notice");
        return next;
      },
      { replace: true },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const navigate = useNavigate();
  const dialog = useDialog();
  const toast = useToast();
  const { scopes: loadedScopes, itemTagIds, loading, ensure, refresh, patchItem, hasFailed, currentScopes } = useDriveScopes({
    loaderScopes: listedScopes,
    loaderTags: loaderTagIds,
    term: searchParams.get("term"),
    onError: (ids) => toast.error(ids.length === 1 ? "Couldn't load that drive" : "Couldn't load those drives"),
  });
  const revalidate = useCallback((scopeIds?: string[]) => void refresh(scopeIds), [refresh]);
  const [revealId, setRevealId] = useState<string>();
  const [revealRename, setRevealRename] = useState(false);
  const onCreated = useCallback(
    (id: string, opts?: { rename?: boolean }, scopeId?: string) => {
      setRevealRename(opts?.rename === true);
      setRevealId(id);
      revalidate(scopeId ? [scopeId] : undefined);
    },
    [revalidate],
  );
  const openCreated = useCallback((href: string) => void navigate(href), [navigate]);
  const history = useDriveHistory({ onChange: revalidate });
  useDriveHistoryKeys(history);
  const pendingHidden = usePendingHidden(loading ? "loading" : "idle", listedScopes);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  // Search is a client-side filter over already-loaded items, so it lives in
  // local state — keeping it out of the URL avoids a loader revalidation on
  // every keystroke. Scope/folder/type stay in the URL (linkable, back/forward).
  const [search, setSearch] = useState("");

  // Location + view state from the URL. No scope/folder = Drive root — except
  // when this same hub is embedded at /hiring/library, where it opens on the
  // Hiring folder in Core.
  const location = useLocation();
  const isHiringLibrary = location.pathname.startsWith("/hiring/library");
  const currentScopeId = searchParams.get("scope") ?? (isHiringLibrary ? "core" : null);
  const currentFolderId = searchParams.get("folder");
  const driveScopes = useMemo(
    () => loadedScopes.map((s) => (s.id === SHARED_SPACE_KEY ? { ...s, items: sharedSpaceItems(s.items) } : s)),
    [loadedScopes],
  );
  // In the URL like ?type= and ?term=, so "everything tagged onboarding" is a
  // link someone can send.
  const selectedTagIds = useMemo(
    () => new Set(searchParams.getAll("tag").filter(Boolean)),
    [searchParams],
  );
  const typeFilter = parseTypeFilter(searchParams.get("type"));

  const currentScope = useMemo(
    () => driveScopes.find((s) => s.id === currentScopeId) ?? null,
    [driveScopes, currentScopeId],
  );
  useEffect(() => {
    if (currentScope?.loaded === false && !hasFailed(currentScope.id)) void ensure([currentScope.id]);
  }, [currentScope, ensure, hasFailed]);
  const onNeedScopes = useCallback((ids: string[]) => void ensure(ids.filter((id) => !hasFailed(id))), [ensure, hasFailed]);
  // What the browser shows: rows being moved or trashed are already gone.
  const visibleScopes = useMemo(
    () => withoutHidden(driveScopes, pendingHidden.ids),
    [driveScopes, pendingHidden.ids],
  );
  // A scope id in the URL that no longer resolves (e.g. left the project) →
  // treat as root rather than a blank screen.
  const effectiveScopeId = currentScope ? currentScope.id : null;

  function patchParams(mutate: (p: URLSearchParams) => void, opts?: { replace?: boolean }) {
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        mutate(p);
        return p;
      },
      { replace: opts?.replace ?? true, preventScrollReset: true },
    );
  }

  const onNavigate = useCallback(
    (scopeId: string | null, folderId: string | null) => {
      // Clicking into the tree leaves search mode.
      setSearch("");
      // Tree navigation PUSHES a history entry (unlike filter/search churn,
      // which replaces) so the browser Back button steps up the folder tree
      // instead of exiting Drive entirely.
      patchParams(
        (p) => {
          if (scopeId) p.set("scope", scopeId);
          else p.delete("scope");
          if (folderId) p.set("folder", folderId);
          else p.delete("folder");
        },
        { replace: false },
      );
    },
    [setSearchParams],
  );

  const onSearchChange = useCallback((q: string) => setSearch(q), []);

  function setTypeFilter(f: DriveTypeFilter) {
    patchParams((p) => {
      if (f === "all") p.delete("type");
      else p.set("type", f);
    });
  }

  // Per-scope action factory map. Creates land in the current folder for the
  // scope being browsed; other scopes (search-result rows) only rename/move/
  // delete, so their create-folder target doesn't matter.
  const scopeActionsMap = useMemo(() => {
    const map = new Map<string, ScopeActions>();
    for (const scope of driveScopes) {
      if (isVirtualSpace(scope.id)) continue;
      map.set(
        scope.id,
        makeScopeActions({
          scope,
          currentFolderId: scope.id === effectiveScopeId ? currentFolderId : null,
          toast,
          driveNameOf: (drive) => driveName(driveScopes, drive),
          revalidate: () => revalidate([scope.id]),
          onCreated: (id, opts) => onCreated(id, opts, scope.id),
          onOpen: openCreated,
          hiding: { hide: pendingHidden.hide },
          history,
        }),
      );
    }
    return map;
    // pendingHidden.hide is stable; the object changes with the hidden set, which the actions don't read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driveScopes, effectiveScopeId, currentFolderId, toast, revalidate, onCreated, openCreated, history, pendingHidden.hide]);
  const scopeActionsRef = useRef(scopeActionsMap);
  scopeActionsRef.current = scopeActionsMap;

  const { toggle: onToggleFavorite, addAll: addFavorites } = useDriveFavorites({ patchItem, refresh: revalidate, toast });

  const { movePicker, resolveMovePicker, onMove, onBulkMove, onMoveToScope, requestMoveCrossDrive, requestCopy } = useDriveHubMoves({
    driveScopes, viewerId, effectiveScopeId, scopeActionsMap, scopeActionsRef, dialog, toast, history, revalidate, pendingHidden, addFavorites,
    ensureScopes: ensure, getScopes: currentScopes, onOpenDestination: onNavigate,
  });

  const getScopeActions = useCallback(
    (scopeId: string): RowActions => {
      const a = scopeActionsMap.get(scopeId);
      if (!a) {
        return {
          onRename: () => {},
          onRequestMove: () => {},
          onDelete: () => {},
          readOnly: isVirtualSpace(scopeId),
          ...(spaces ? { onRequestCopy: (item: DriveItem) => void requestCopy(scopeId, item) } : {}),
        };
      }
      return {
        onRename: () => {},
        onRenameTo: a.rename,
        onRequestMove: (item: DriveItem) => void requestMoveCrossDrive(scopeId, item),
        ...(spaces ? { onRequestCopy: (item: DriveItem) => void requestCopy(scopeId, item) } : {}),
        onDelete: a.remove,
      };
    },
    [scopeActionsMap, requestMoveCrossDrive, requestCopy, spaces],
  );

  const onOpenItem = useCallback(
    (item: DriveItem) => {
      // Opening a folder drills into it within the Drive. Folders still carry a
      // `/documents/<id>` href (for move/share plumbing), so following it here
      // would render the folder Page as a document — the "managed folder opens
      // as a document" bug. Resolve the folder's owning scope and navigate the
      // Drive instead; the columns/breadcrumb state re-syncs from the URL.
      if (item.type === "folder") {
        const owner = driveScopes.find((s) => s.items.some((it) => it.id === item.id));
        onNavigate(owner?.id ?? effectiveScopeId, item.id);
        return;
      }
      navigate(item.href);
    },
    [navigate, driveScopes, onNavigate, effectiveScopeId],
  );

  const onOpenBeside = useOpenBeside();

  // Bulk delete the selected items. Selection is always within the current
  // scope, so we route through its action factory. Trash is undoable, so
  // there is no confirm; items the viewer can't delete stay where they are.
  const onBulkDelete = useCallback(
    async (items: DriveItem[]) => {
      if (items.length === 0 || !effectiveScopeId) return;
      const actions = scopeActionsMap.get(effectiveScopeId);
      if (!actions) {
        if (isVirtualSpace(effectiveScopeId)) toast.error("Open the document to delete it");
        return;
      }
      const deletable = items.filter((i) => canDo(i, "delete"));
      if (deletable.length === 0) {
        toast.error(cannotDeleteReason(items[0]) ?? "You can't delete that");
        return;
      }
      if (deletable.length < items.length) {
        toast.info(`${itemCount(items.length - deletable.length)} left where they are: you can view them but not delete them`);
      }
      await runTrash({
        items: deletable,
        deleteOne: actions.deleteItem,
        hiding: pendingHidden,
        history,
        toast,
        revalidate: () => revalidate([effectiveScopeId]),
        driveName: (drive) => driveName(driveScopes, drive),
      });
    },
    [effectiveScopeId, scopeActionsMap, driveScopes, toast, history, revalidate, pendingHidden],
  );

  function uploadTargetFor(folderId: string | null): UploadTarget | UploadBlocked {
    if (!currentScope) return { blocked: "Open a drive first" };
    if (currentScope.id === "mine") return { scope: { kind: "Member" }, folderPageId: folderId };
    if (currentScope.id === "lab" || isProcessRootSpace(currentScope.id))
      return {
        scope: { kind: currentScope.id === "core" ? "Core" : "Lab" },
        folderPageId: folderId ?? currentScope.rootFolderId ?? null,
      };
    if (currentScope.id === "projects" || currentScope.id === "education") {
      const blocked = groupRootBlock(currentScope, folderId);
      if (blocked) return { blocked };
      const workspaceId = resolveWorkspaceId(currentScope.items, folderId)!;
      const node = folderId ? currentScope.items.find((it) => it.id === folderId) : null;
      const realFolder = node?.parentFolderId === null ? null : folderId;
      return currentScope.id === "education"
        ? { scope: { kind: "EducationOffering", offeringId: workspaceId }, folderPageId: realFolder }
        : { scope: { kind: "Project", projectId: workspaceId }, folderPageId: realFolder };
    }
    if (isVirtualSpace(currentScope.id)) return { blocked: "Open a drive to upload files" };
    return { scope: { kind: "Project", projectId: currentScope.id }, folderPageId: folderId };
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const uploadTarget = useMemo(() => uploadTargetFor(currentFolderId), [currentScope, currentFolderId]);
  function uploadDestinationFor(folderId: string | null): UploadDestination | null {
    if (!currentScope) return null;
    const scopeId = currentScope.id;
    return {
      label: destinationLabel(currentScope, folderId),
      onOpen: () => onNavigate(scopeId, folderId),
    };
  }
  const { inputRef, uploading, handleFileChange, uploadFiles } = useDriveFileUpload(
    uploadTarget,
    () => revalidate(currentScope ? [currentScope.id] : undefined),
    uploadDestinationFor(currentFolderId),
  );
  function onDropFiles(files: File[], opts?: FileDropOptions) {
    const dropped = opts?.folderId ? uploadTargetFor(opts.folderId) : null;
    if (dropped && "blocked" in dropped) {
      toast.error(dropped.blocked);
      return;
    }
    void uploadFiles(files, {
      ...(dropped
        ? {
            scope: dropped.scope,
            folderPageId: dropped.folderPageId ?? null,
            destination: uploadDestinationFor(opts!.folderId!),
          }
        : {}),
      skippedFolders: opts?.skippedFolders,
    });
  }

  const currentActions = effectiveScopeId ? scopeActionsMap.get(effectiveScopeId) : undefined;

  // Deep link from the desktop tray's "New document" quick action:
  // /drive?create=doc opens the New document flow in the current scope, then
  // strips the param so a refresh or Back doesn't reopen it. Waits for
  // currentActions (requires a resolved scope) rather than firing mount-only,
  // since a tray link with no scope yet selected has nothing to create into.
  const createDocHandledRef = useRef(false);
  useEffect(() => {
    if (createDocHandledRef.current) return;
    if (searchParams.get("create") !== "doc" || !currentActions) return;
    createDocHandledRef.current = true;
    void currentActions.createDoc();
    patchParams((p) => {
      p.delete("create");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, currentActions]);

  // "From template" lands in the scope currently being browsed (project → that
  // project; Core → the Core workspace; else the Lab workspace).
  // For the synthetic group scopes, resolve to the project being browsed.
  const templateTarget: TemplateTarget = useMemo(() => {
    if (!currentScope) return { targetWorkspaceType: "Lab" };
    const kind = scopeKindOf(currentScope.id);
    if (kind === "projects-group") {
      const projectId = resolveWorkspaceId(currentScope.items, currentFolderId);
      if (!projectId) return { targetWorkspaceType: "Lab" };
      const node = currentFolderId ? currentScope.items.find((it) => it.id === currentFolderId) : null;
      const realParent = node?.parentFolderId === null ? undefined : currentFolderId ?? undefined;
      return { targetWorkspaceType: "Project", targetWorkspaceId: projectId, targetParentPageId: realParent };
    }
    if (kind !== "project") {
      const parent = currentFolderId ?? currentScope.rootFolderId ?? undefined;
      return { targetWorkspaceType: kind === "core" ? "Core" : "Lab", targetParentPageId: parent };
    }
    return {
      targetWorkspaceType: "Project",
      targetWorkspaceId: currentScope.id,
      targetParentPageId: currentFolderId ?? undefined,
    };
  }, [currentScope, currentFolderId]);

  const toggleTag = useCallback(
    (id: string) => {
      patchParams((p) => {
        const next = p.getAll("tag").filter((t) => t !== id);
        if (!p.getAll("tag").includes(id)) next.push(id);
        p.delete("tag");
        for (const t of next) p.append("tag", t);
      });
    },
    // patchParams is redefined each render but only closes over setSearchParams.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const applyTag = useCallback(
    (id: string) => {
      if (!selectedTagIds.has(id)) toggleTag(id);
    },
    [selectedTagIds, toggleTag],
  );

  const clearTags = useCallback(() => {
    patchParams((p) => p.delete("tag"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Undefined when nothing is selected — DriveBrowser reads the absence of this
  // as "tag filter off" rather than taking a separate flag.
  const tagFilter = useMemo(() => {
    if (selectedTagIds.size === 0) return undefined;
    return (item: DriveItem) =>
      (itemTagIds[item.id] ?? []).some((id) => selectedTagIds.has(id));
  }, [selectedTagIds, itemTagIds]);

  // The active tags as removable chips. The picker itself is the compact
  // DriveTagFilter dropdown in the toolbar (below); this strip only shows what's
  // currently filtering, so it stays empty — and takes no vertical space — until
  // a tag is selected.
  const selectedTags = allTags.filter((t) => selectedTagIds.has(t.id));
  const tagChips =
    selectedTags.length > 0 ? (
      <div className="flex items-center gap-2 flex-wrap pb-1">
        <TagIcon className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
        {selectedTags.map((tag) => (
          <button
            key={tag.id}
            type="button"
            onClick={() => toggleTag(tag.id)}
            aria-label={`Remove ${tag.label} filter`}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border font-medium transition-colors",
              "px-3.5 py-1.5 text-sm",
              "border-os-accent bg-os-accent/15 text-os-accent hover:bg-os-accent/25",
            )}
          >
            {tag.label}
            <X className="w-3 h-3" />
          </button>
        ))}
        <button
          type="button"
          onClick={clearTags}
          className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground text-sm"
        >
          Clear
        </button>
      </div>
    ) : null;

  const caps = { canManageAgreements };
  const visibleFilters = TYPE_FILTERS.filter((f) => !f.requiresCap || caps[f.requiresCap]);

  // Type filter as the site's Select dropdown (matches members/forms filters),
  // collapsing the old chip row into one compact control.
  const filterControl = (
    <>
      <div data-testid="drive-filter">
        <Select<DriveTypeFilter>
          value={typeFilter}
          onChange={setTypeFilter}
          ariaLabel="Filter by type"
          align="right"
          options={visibleFilters.map((f) => ({ value: f.value, label: f.label, icon: f.icon }))}
          buttonClassName={cn(filterPillClass(), "w-full sm:w-40")}
        />
      </div>
      {/* Scopes the term-aware spaces — Projects and Education. My Drive /
          General / Core are never term-bound. */}
      {terms.length > 0 && (
        <div data-testid="drive-term-filter">
          <TermFilter terms={terms} selected={selectedTerm} searchable />
        </div>
      )}
      {/* Multi-select tag filter. Shown only when the lab has tags — otherwise
          the pill would open onto an empty list. Selection lives in the URL
          (?tag=), shared with the removable chips under the toolbar. */}
      {allTags.length > 0 && (
        <div data-testid="drive-tag-filter">
          <DriveTagFilter
            tags={allTags}
            selectedIds={selectedTagIds}
            onToggle={toggleTag}
            onClear={clearTags}
          />
        </div>
      )}
    </>
  );

  // New is a fixture of the toolbar: at the drive chooser, where there is no
  // scope to create into, it greys out in place rather than leaving a hole that
  // shifts every control beside it once a drive is opened.
  const labReadOnly = currentScope !== null && isReadOnlyForAlumni(isAlumni, currentScope.id);
  const toolbarActions = labReadOnly ? null : currentScope && currentActions ? (
      <NewMenu
        scope={currentScope}
        actions={currentActions}
        canManageAgreements={canManageAgreements}
        onUploadClick={() => inputRef.current?.click()}
        uploading={uploading}
        onTemplate={() => setTemplatePickerOpen(true)}
        currentFolderId={currentFolderId}
        onCreated={onCreated}
      />
    ) : (
      <button
        type="button"
        disabled
        data-testid="drive-new-menu-disabled"
        title={
          effectiveScopeId && isVirtualSpace(effectiveScopeId)
            ? `Nothing can be created in ${driveScopes.find((s) => s.id === effectiveScopeId)?.label ?? "this space"}`
            : "Open a drive to create something"
        }
        className={cn(DRIVE_TOOLBAR_BTN, "cursor-not-allowed opacity-40")}
      >
        <Plus className="h-[18px] w-[18px]" strokeWidth={1.5} /> New
        <ChevronDown className="w-3.5 h-3.5 opacity-80" />
      </button>
    );

  // Templates and Trash are places you visit occasionally, not per-file
  // actions — they sit behind the toolbar's overflow menu rather than spending
  // two full-width pills on the row Drive's actual controls need.
  const overflowMenu = (
    <Menu
      align="right"
      ariaLabel="More Drive actions"
      trigger={
        <button
          type="button"
          data-testid="drive-more-menu"
          aria-label="More Drive actions"
          className={DRIVE_TOOLBAR_ICON_BTN}
        >
          <MoreHorizontal className="h-[18px] w-[18px]" strokeWidth={1.5} />
        </button>
      }
    >
      <Menu.Item
        icon={<LayoutTemplate className="w-3.5 h-3.5" />}
        onSelect={() => navigate("/drive/templates")}
      >
        <span data-testid="drive-templates-link">Templates</span>
      </Menu.Item>
      <Menu.Item
        icon={<Trash2 className="w-3.5 h-3.5" />}
        onSelect={() => setTrashOpen(true)}
      >
        <span data-testid="drive-trash-button">Trash</span>
      </Menu.Item>
    </Menu>
  );

  const spaceView: "home" | "past" | "space" = !spaces ? "space" : !searchParams.get("scope") ? "home" : searchParams.get("scope") === "past" ? "past" : "space";
  const headerSpace = spaces && spaceView === "space" ? describeSpace(currentScope, currentFolderId) : null;
  const spaceNode = headerSpace?.id && currentScope ? currentScope.items.find((i) => i.id === headerSpace.id) : undefined;
  const spaceReadOnly = !!spaceNode && !canDo(spaceNode, "edit");
  const activeSpace: ActiveSpace = spaceView === "home" ? { kind: "home" } : spaceView === "past" ? { kind: "past" } : activeSpaceFor(currentScope, currentFolderId);

  const body = (
    <>
      {!spaces && (
        <header className="flex items-start justify-between gap-3 flex-wrap">
          {/* Inside a drive the title doubles as the way back out to the drive
              chooser — the Finder move of clicking the window's own title to step
              out of the volume. The breadcrumb starts at the drive itself, so
              without this a top-level folder listing had no click path back. */}
          <h1 className="font-heading text-4xl font-medium text-foreground">
            {effectiveScopeId && !isHiringLibrary ? (
              <button
                type="button"
                data-testid="drive-title-root"
                title="All drives"
                onClick={() => onNavigate(null, null)}
                className="transition-colors hover:text-os-accent"
              >
                Drive
              </button>
            ) : (
              (isHiringLibrary ? "Library" : "Drive")
            )}
          </h1>
        </header>
      )}
      {spaces && spaceView === "home" && <HomePanel spaces={[...spaces.projects, ...spaces.courses]} onOpen={(href) => void navigate(href)} />}
      {spaces && spaceView === "past" && (
        <PastPanel onOpenSpace={(space) => void navigate(spaceHref(space.scope, space.id, { term: "all" }))} />
      )}
      {headerSpace && <SpaceHeader space={headerSpace} readOnly={spaceReadOnly} actions={toolbarActions} />}
      {spaceView === "space" && (
        <DriveBrowser
          scopes={visibleScopes}
          currentScopeId={effectiveScopeId}
          currentFolderId={currentFolderId}
          typeFilter={typeFilter}
          search={search}
          onSearchChange={onSearchChange}
          onNavigate={onNavigate}
          onHistory={(delta) => void navigate(delta)}
          initialSelectedId={initialSelectedId}
          revealId={revealId}
          revealRename={revealRename}
          onOpenItem={onOpenItem}
          onOpenBeside={onOpenBeside}
          onMove={onMove}
          getScopeActions={getScopeActions}
          onToggleFavorite={onToggleFavorite}
          onBulkDelete={onBulkDelete}
          onBulkMove={(items) => void onBulkMove(items)}
          onMoveToScope={onMoveToScope}
          onSharingChanged={() => revalidate(effectiveScopeId ? [effectiveScopeId] : undefined)}
          onChanged={revalidate}
          onNeedScopes={onNeedScopes}
          onUploadFiles={currentScope && !isVirtualSpace(currentScope.id) && !spaceReadOnly ? onDropFiles : undefined}
          filterControl={filterControl}
          newMenu={spaces ? null : toolbarActions}
          overflowMenu={overflowMenu}
          tagChips={
            <>
              {tagChips}
            </>
          }
          tagFilter={tagFilter}
          onTagClick={applyTag}
          receiverViewer={{ isCore: canManageAgreements, isProjectMember: true }}
        />

      )}
      {headerSpace && <SpaceInfoCard kind={headerSpace.kind} name={headerSpace.name} />}

      {/* Hidden upload input (driven by the New menu) + template picker modal */}
      <DriveUploadInput inputRef={inputRef} onChange={handleFileChange} />
      <TemplatePicker
        open={templatePickerOpen}
        onClose={() => setTemplatePickerOpen(false)}
        target={templateTarget}
      />

      {movePicker && (
        <FolderPicker
          open
          heading={movePicker.heading}
          drives={movePicker.drives}
          folders={movePicker.folders}
          disabledFolderIds={movePicker.disabledFolderIds}
          disabledDest={movePicker.disabledDest}
          initial={movePicker.initial}
          onClose={() => resolveMovePicker(null)}
          onConfirm={(dest) => resolveMovePicker(dest)}
        />
      )}

      {trashOpen && (
        <TrashPanel
          scopes={driveScopes}
          onNavigate={(scopeId, folderId) => {
            setTrashOpen(false);
            onNavigate(scopeId, folderId);
          }}
          onClose={() => setTrashOpen(false)}
          onRevalidate={() => revalidate()}
          dialog={dialog}
          toast={toast}
        />
      )}
    </>
  );

  return (
    <DriveHistoryContext.Provider value={history}>
      <SpacesLayoutContext.Provider value={!!spaces}>
        {spaces ? (
          <div className="flex w-full gap-6">
            <SpacesColumn
              data={spaces}
              active={activeSpace}
              onHome={() => onNavigate(null, null)}
              onPast={() => onNavigate("past", null)}
              onTrash={() => setTrashOpen(true)}
              onSpace={(target) => {
                if (target.kind === "project") onNavigate("projects", target.id);
                else if (target.kind === "course") onNavigate("education", target.id);
                else onNavigate(target.kind === "all-projects" ? ALL_PROJECTS_SPACE_KEY : target.kind, null);
              }}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-4">{body}</div>
          </div>
        ) : (
          <div className="w-full flex flex-col gap-4">{body}</div>
        )}
      </SpacesLayoutContext.Provider>
    </DriveHistoryContext.Provider>
  );
}

// ── Trash panel ────────────────────────────────────────────────────────────────
