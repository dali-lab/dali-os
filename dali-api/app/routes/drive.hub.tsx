import { Button } from "~/components/ui/Button";
import { PageTitle } from "~/components/PageTitle";
import { useOsChrome } from "~/components/os-chrome";
import { HuntSpot } from "~/components/activities/HuntSpot";
import { FAVORITES_CHANGED_EVENT } from "~/components/favorites-live";
import { useQueuedSearchParams } from "~/hooks/useQueuedSearchParams";
import { useLoaderData, useNavigate, useLocation, redirect } from "react-router";
import type { ShouldRevalidateFunctionArgs } from "react-router";
import type { Route } from "./+types/drive.hub";
import { Plus, ChevronDown } from "lucide-react";
import { useState, useCallback, useEffect, useRef, useMemo } from "react";
import { requireLabViewer } from "~/lib/lab-viewer.server";
import { loadSpacesColumn } from "~/drive/lib/space-data.server";
import { getUserRoles } from "~/lib/roles";
import { resolveTermFilter } from "~/lib/terms";
import { useDriveScopes } from "~/components/drive/use-drive-scopes";
import { useDriveFavorites } from "~/components/drive/use-drive-favorites";
import { loadAllDocTags, loadItemTagIds } from "~/drive/lib/drive-hub.server";
import { buildDriveScopeArgs } from "~/drive/lib/drive-scope-args.server";
import { loadDriveScopeContents, loadDriveScopeList } from "~/drive/lib/drive-scopes.server";
import type { DriveItem } from "~/drive/lib/drive.server";
import { DriveBrowser } from "~/components/drive/DriveBrowser";
import type { DriveToolbar, FileDropOptions, RowActions } from "~/components/drive/DriveBrowser";
import { driveTypeIcon } from "~/components/drive/filter-icons";
import { DriveFilters } from "~/components/drive/DriveFilters";
import { FolderPicker } from "~/components/drive/FolderPicker";
import { driveShellTrail, publishDriveScopes } from "~/components/drive/drive-trail";
import type { LocatableScope } from "~/components/drive/location";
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
import { parseTypeFilter, type DriveTypeFilter } from "~/components/drive/type-filter";
import { listingAt } from "~/components/drive/browser-items";
import { cn } from "~/lib/cn";
import { findHiringFolder } from "~/drive/lib/drive-roots.server";
import { ALL_PROJECTS_SPACE_KEY, isProcessRootSpace, isProjectsSpace, isVirtualSpace, sharedSpaceItems, SHARED_SPACE_KEY } from "~/drive/lib/drive-spaces";
import { NewMenu } from "~/components/drive/NewMenu";
import { TemplatePicker, type TemplateTarget } from "~/components/drive/TemplatePicker";
import { TrashPage } from "~/components/drive/TrashPage";
import { SpacesLayoutContext } from "~/components/drive/spaces/spaces-layout";
import { SpacesFrame } from "~/components/drive/spaces/SpacesFrame";
import type { ActiveSpace } from "~/components/drive/spaces/SpacesColumn";
import { SpaceEnd, SpaceInfoCard, SpaceLine, spaceTitle, useSpaceFacts } from "~/components/drive/spaces/SpaceHeader";
import { HomeMenuProvider } from "~/components/drive/spaces/home-menu";
import { HomePanel } from "~/components/drive/spaces/HomePanel";
import { PastPanel } from "~/components/drive/spaces/PastPanel";
import { activeSpaceFor, describeSpace } from "~/components/drive/spaces/space-of-scope";
import { spaceHref } from "~/drive/lib/space-ui";
import { scopeKindOf, isReadOnlyForAlumni, resolveWorkspaceId, groupRootBlock, makeScopeActions, type ScopeActions } from "~/components/drive/scope-actions";

/** Pages of Drive that are not a drive of their own. */
const DRIVE_PLACES = new Set(["past", "trash"]);
/** Drives a term can leave empty, and what to say when it does. */
const NONE_THIS_TERM: Record<string, string> = {
  projects: "You have no projects in this term.",
  [ALL_PROJECTS_SPACE_KEY]: "There are no other projects in this term.",
  education: "There are no courses in this term.",
};

export const meta: Route.MetaFunction = () => [{ title: "Drive · DALI OS" }];

// Drive is a single route whose meaningful context is the active scope (?scope=),
// each with different access rules — so the guide is keyed per scope rather than
// per route. Every project scope collapses to one `drive.project` guide (the
// default branch) to avoid a near-identical guide per project.
export const handle = {
  flushPane: true,
  /** The open space and folder, for the page bar's trail. */
  shellTrail: (data: unknown, params: URLSearchParams) =>
    driveShellTrail((data as { driveScopes?: LocatableScope[] } | undefined)?.driveScopes, params),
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

  const inHiringLibrary = url.pathname.startsWith("/hiring/library");
  const termId = termFilter.isAll ? null : termFilter.termId;
  const [args, allTags, spaces] = await Promise.all([
    buildDriveScopeArgs({ auth, isCore: roles.isCore, termId, request, withOwners: true }),
    loadAllDocTags(),
    inHiringLibrary ? null : loadSpacesColumn({ userId, isCore: roles.isCore, termId }),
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
  const emptyInTerm = url.searchParams.has("term") && !!requestedScope && Object.hasOwn(NONE_THIS_TERM, requestedScope);
  if (requestedScope && url.pathname === "/drive" && !emptyInTerm && !DRIVE_PLACES.has(requestedScope) && !drives.some((d) => d.id === requestedScope)) throw redirect("/drive");

  return {
    driveScopes: drives.map((d) => (open && d.id === open.id ? open : d)),
    allTags,
    spaces,
    itemTagIds: open ? await loadItemTagIds([open]) : {},
    terms: termFilter.terms,
    selectedTerm: termFilter.selected,
    canManageAgreements: userCanManageAgreements,
    hasAlumniView: roles.hasAlumniView,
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
  { value: "doc", label: "Documents", icon: driveTypeIcon("doc") },
  { value: "notebook", label: "Notebooks", icon: driveTypeIcon("notebook") },
  { value: "whiteboard", label: "Whiteboards", icon: driveTypeIcon("whiteboard") },
  { value: "slides", label: "Slide decks", icon: driveTypeIcon("slides") },
  { value: "file", label: "Files", icon: driveTypeIcon("file") },
  { value: "form", label: "Forms", icon: driveTypeIcon("form") },
  { value: "agreement", label: "Agreements", icon: driveTypeIcon("agreement"), requiresCap: "canManageAgreements" },
  { value: "rubric", label: "Rubrics", icon: driveTypeIcon("rubric"), requiresCap: "canManageAgreements" },
];

// ── Template picker ────────────────────────────────────────────────────────────

export default function DriveHub() {
  const chrome = useOsChrome();
  const {
    driveScopes: listedScopes,
    allTags,
    spaces,
    itemTagIds: loaderTagIds,
    terms,
    selectedTerm,
    canManageAgreements,
    hasAlumniView,
    viewerId,
  } = useLoaderData<typeof loader>();
  const [searchParams, setSearchParams] = useQueuedSearchParams();
  const navigate = useNavigate();
  const dialog = useDialog();
  const toast = useToast();
  const { scopes: loadedScopes, itemTagIds, loading, ensure, refresh, patchItem, hasFailed, currentScopes } = useDriveScopes({
    loaderScopes: listedScopes,
    loaderTags: loaderTagIds,
    term: searchParams.get("term"),
    onError: (ids) => toast.error(ids.length === 1 ? "Couldn't load that drive" : "Couldn't load those drives"),
  });
  useEffect(() => {
    publishDriveScopes(loadedScopes);
  }, [loadedScopes]);
  useEffect(() => () => publishDriveScopes(null), []);
  const [trashVersion, setTrashVersion] = useState(0);
  const revalidate = useCallback(
    (scopeIds?: string[]) => {
      setTrashVersion((n) => n + 1);
      void refresh(scopeIds);
    },
    [refresh],
  );
  const [reveal, setReveal] = useState<{ id: string; rename: boolean; fromLink?: boolean } | null>(null);
  const onRevealed = useCallback(() => setReveal(null), []);
  const onCreated = useCallback(
    (id: string, opts?: { rename?: boolean }, scopeId?: string) => {
      setReveal({ id, rename: opts?.rename === true });
      revalidate(scopeId ? [scopeId] : undefined);
    },
    [revalidate],
  );
  const openCreated = useCallback((href: string) => void navigate(href), [navigate]);
  const history = useDriveHistory({ onChange: revalidate });
  useDriveHistoryKeys(history);
  const [homeRefreshing, setHomeRefreshing] = useState(false);
  const pendingHidden = usePendingHidden(loading || homeRefreshing ? "loading" : "idle", listedScopes);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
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

  const selectParam = searchParams.get("select");
  const noticeParam = searchParams.get("notice");
  useEffect(() => {
    if (selectParam === null && noticeParam === null) return;
    const notice = driveNoticeMessage(noticeParam);
    if (notice) toast.info(notice);
    if (selectParam) {
      setSearch("");
      setReveal({ id: selectParam, rename: false, fromLink: true });
    }
    patchParams((p) => {
      p.delete("select");
      p.delete("notice");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectParam, noticeParam]);

  const onNavigate = useCallback(
    (scopeId: string | null, folderId: string | null) => {
      // Clicking into the tree leaves search mode.
      setSearch("");
      setReveal((r) => (r?.fromLink ? null : r));
      // Tree navigation PUSHES a history entry (unlike filter/search churn,
      // which replaces) so the browser Back button steps up the folder tree
      // instead of exiting Drive entirely.
      patchParams(
        (p) => {
          if (scopeId) p.set("scope", scopeId);
          else p.delete("scope");
          if (folderId) p.set("folder", folderId);
          else p.delete("folder");
          p.delete("q");
          p.delete("drive");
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

  const onHome = !!spaces && !searchParams.get("scope");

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
          onCreated: (id, opts) => {
            if (onHome) onNavigate(scope.id, null);
            onCreated(id, opts, scope.id);
          },
          onOpen: openCreated,
          hiding: { hide: pendingHidden.hide },
          history,
        }),
      );
    }
    return map;
    // pendingHidden.hide is stable; the object changes with the hidden set, which the actions don't read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driveScopes, effectiveScopeId, currentFolderId, toast, revalidate, onCreated, openCreated, onHome, onNavigate, history, pendingHidden.hide]);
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

  const createScope = currentScope ?? (onHome ? (driveScopes.find((s) => s.id === "mine") ?? null) : null);

  function uploadTargetFor(folderId: string | null): UploadTarget | UploadBlocked {
    if (!currentScope) return onHome ? { scope: { kind: "Member" }, folderPageId: null } : { blocked: "Open a drive first" };
    if (currentScope.id === "mine") return { scope: { kind: "Member" }, folderPageId: folderId };
    if (currentScope.id === "lab" || isProcessRootSpace(currentScope.id))
      return {
        scope: { kind: currentScope.id === "core" ? "Core" : "Lab" },
        folderPageId: folderId ?? currentScope.rootFolderId ?? null,
      };
    if (isProjectsSpace(currentScope.id) || currentScope.id === "education") {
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
  const uploadTarget = useMemo(() => uploadTargetFor(currentFolderId), [currentScope, currentFolderId, onHome]);
  function uploadDestinationFor(folderId: string | null): UploadDestination | null {
    if (!createScope) return null;
    const scopeId = createScope.id;
    return {
      label: destinationLabel(createScope, folderId),
      onOpen: () => onNavigate(scopeId, folderId),
    };
  }
  const { inputRef, uploading, handleFileChange, uploadFiles } = useDriveFileUpload(
    uploadTarget,
    () => revalidate(createScope ? [createScope.id] : undefined),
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

  const currentActions = createScope ? scopeActionsMap.get(createScope.id) : undefined;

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
    if (kind === "projects-group" || kind === "education-group") {
      const workspaceId = resolveWorkspaceId(currentScope.items, currentFolderId);
      if (!workspaceId) return { targetWorkspaceType: "Lab" };
      const node = currentFolderId ? currentScope.items.find((it) => it.id === currentFolderId) : null;
      const realParent = node?.parentFolderId === null ? undefined : currentFolderId ?? undefined;
      return {
        targetWorkspaceType: kind === "projects-group" ? "Project" : "EducationOffering",
        targetWorkspaceId: workspaceId,
        targetParentPageId: realParent,
      };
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
    [setSearchParams],
  );

  const applyTag = useCallback(
    (id: string) => {
      if (!selectedTagIds.has(id)) toggleTag(id);
    },
    [selectedTagIds, toggleTag],
  );

  // Undefined when nothing is selected — DriveBrowser reads the absence of this
  // as "tag filter off" rather than taking a separate flag.
  const tagFilter = useMemo(() => {
    if (selectedTagIds.size === 0) return undefined;
    return (item: DriveItem) =>
      (itemTagIds[item.id] ?? []).some((id) => selectedTagIds.has(id));
  }, [selectedTagIds, itemTagIds]);

  const caps = { canManageAgreements };
  const visibleFilters = TYPE_FILTERS.filter((f) => !f.requiresCap || caps[f.requiresCap]);

  const folderItems = useMemo(
    () => (currentScope ? listingAt(currentScope.items, currentFolderId, "all", { key: "name", dir: "asc" }) : []),
    [currentScope, currentFolderId],
  );
  const setTagIds = useCallback(
    (next: string[]) => {
      patchParams((p) => {
        p.delete("tag");
        for (const id of next) p.append("tag", id);
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setSearchParams],
  );

  const filterControl = ({ search: searchField, end }: DriveToolbar) => (
      <DriveFilters
        search={searchField}
        end={end}
        showCount={currentScope !== null && !search.trim()}
        items={folderItems}
        typeOptions={visibleFilters.filter((f) => f.value !== "all").map((f) => ({ value: f.value as Exclude<DriveTypeFilter, "all">, label: f.label, icon: f.icon }))}
        typeValue={typeFilter}
        onTypeChange={setTypeFilter}
        tags={allTags}
        itemTagIds={itemTagIds}
        selectedTagIds={selectedTagIds}
        onTagsChange={setTagIds}
        terms={terms}
        selectedTerm={selectedTerm}
        onTermChange={(term) => patchParams((p) => p.set("term", term))}
      />
  );

  // New is a fixture of the toolbar: at the drive chooser, where there is no
  // scope to create into, it greys out in place rather than leaving a hole that
  // shifts every control beside it once a drive is opened.
  const labReadOnly = currentScope !== null && isReadOnlyForAlumni(hasAlumniView, currentScope.id);
  const toolbarActions = labReadOnly ? null : createScope && currentActions ? (
      <NewMenu
        scope={createScope}
        actions={currentActions}
        canManageAgreements={canManageAgreements}
        onUploadClick={() => inputRef.current?.click()}
        uploading={uploading}
        onTemplate={() => setTemplatePickerOpen(true)}
        currentFolderId={currentFolderId}
        onOpen={openCreated}
      />
    ) : (
      <Button
        data-testid="drive-new-menu-disabled"
        disabledReason={
          effectiveScopeId && isVirtualSpace(effectiveScopeId)
            ? `You can't create anything in ${driveScopes.find((s) => s.id === effectiveScopeId)?.label ?? "this space"}`
            : "Open a drive to create something"
        }
      >
        <Plus className="size-icon" aria-hidden /> New
        <ChevronDown className="size-icon-sm" aria-hidden />
      </Button>
    );

  const placeParam = searchParams.get("scope");
  const noneThisTerm = !currentScope && placeParam && Object.hasOwn(NONE_THIS_TERM, placeParam) ? NONE_THIS_TERM[placeParam] : null;
  const spaceView: "home" | "past" | "trash" | "space" =
    !isHiringLibrary && placeParam === "trash" ? "trash" : !spaces ? "space" : !placeParam ? "home" : placeParam === "past" ? "past" : "space";
  const headerSpace = spaces && spaceView === "space" ? describeSpace(currentScope, currentFolderId) : null;
  const spaceFacts = useSpaceFacts(headerSpace);
  const spaceNode = headerSpace?.id && currentScope ? currentScope.items.find((i) => i.id === headerSpace.id) : undefined;
  const spaceReadOnly = !!spaceNode && !canDo(spaceNode, "edit");
  const atSpaceTop = currentFolderId === null || currentFolderId === headerSpace?.id || currentFolderId === currentScope?.rootFolderId;
  const activeSpace: ActiveSpace = spaceView === "space" ? activeSpaceFor(currentScope, currentFolderId) : { kind: spaceView };

  const body = (
    <>
      {isHiringLibrary && <PageTitle hidden>Library</PageTitle>}
      {!isHiringLibrary && (
        <div className="flex justify-end empty:hidden">
          <HuntSpot spot="drive-star" recheckEvent={FAVORITES_CHANGED_EVENT} />
        </div>
      )}
      {spaces && spaceView === "home" && (
        <HomeMenuProvider
          scopeActions={(scopeId) => (isVirtualSpace(scopeId) ? undefined : (scopeActionsMap.get(scopeId) ?? scopeActionsMap.get("mine")))}
          ensure={ensure}
          requestMove={requestMoveCrossDrive}
          requestCopy={requestCopy}
          onToggleFavorite={(item) => void onToggleFavorite(item)}
          onChanged={() => revalidate()}
          dialog={dialog}
          toast={toast}
        >
          <HomePanel
            spaces={[...spaces.projects, ...spaces.courses]}
            onOpen={(href) => void navigate(href)}
            actions={toolbarActions}
            version={trashVersion}
            hidden={pendingHidden.ids}
            onRefreshing={setHomeRefreshing}
          />
        </HomeMenuProvider>
      )}
      {spaces && spaceView === "past" && (
        <PastPanel onOpenSpace={(space) => void navigate(spaceHref(space.scope, space.id, { term: "all" }))} />
      )}
      {spaceView === "trash" && <TrashPage scopes={driveScopes} onNavigate={onNavigate} onRevalidate={() => revalidate()} />}
      {headerSpace && (
        <PageTitle hidden>
          <span data-testid="space-title">{spaceTitle(headerSpace)}</span>
        </PageTitle>
      )}
      {spaceView === "space" && (
        <DriveBrowser
          scopes={visibleScopes}
          currentScopeId={effectiveScopeId}
          currentFolderId={currentFolderId}
          typeFilter={typeFilter}
          onClearType={() => setTypeFilter("all")}
          onClearFilters={() =>
            patchParams((p) => {
              p.delete("type");
              p.delete("tag");
            })
          }
          search={search}
          onSearchChange={onSearchChange}
          onNavigate={onNavigate}
          onHistory={(delta) => void navigate(delta)}
          revealId={reveal?.id}
          revealRename={reveal?.rename}
          onRevealed={onRevealed}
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
          newMenu={spaceReadOnly ? null : toolbarActions}
          placeLine={
            noneThisTerm ? (
              <p className="text-sm text-muted-foreground">{noneThisTerm}</p>
            ) : headerSpace && atSpaceTop ? (
              <SpaceLine space={headerSpace} facts={spaceFacts} />
            ) : undefined
          }
          placeEnd={headerSpace && <SpaceEnd facts={spaceFacts} readOnly={spaceReadOnly} />}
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

    </>
  );

  return (
    <DriveHistoryContext.Provider value={history}>
      <SpacesLayoutContext.Provider value>
        {spaces ? (
          <SpacesFrame data={spaces} active={activeSpace} space={headerSpace} facts={spaceFacts} trashVersion={trashVersion} onNavigate={onNavigate}>
            {body}
          </SpacesFrame>
        ) : (
          <div className={"w-full flex flex-col gap-4 os-enter-rise"}>{body}</div>
        )}
      </SpacesLayoutContext.Provider>
    </DriveHistoryContext.Provider>
  );
}
