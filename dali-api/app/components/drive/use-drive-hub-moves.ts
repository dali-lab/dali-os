import { useCallback, useRef, useState } from "react";
import type { DriveItem } from "~/drive/lib/drive.server";
import type { DriveTreeScope } from "~/drive/lib/drive-scopes.server";
import type { PickerDrive, PickerFolder, Destination } from "~/components/drive/FolderPicker";
import { buildPickerRows, onlyEditable } from "~/components/drive/picker-rows";
import { canDo, cannotMoveReason } from "~/drive/lib/item-can";
import { copyDriveItem, didNotMove, driveErrorFrom, moveDriveItem, movedFrom, previewMove, type CopyDrive, type DestDrive, type MovedInfo } from "~/components/drive/move-item";
import { confirmAccessChange } from "~/components/drive/move-access";
import { ACTION_TOAST_MS, copiedToast, destinationLabel } from "~/components/drive/action-toast";
import { reportMoveBatch, runHiddenMoveBatch, itemCount, type Landed } from "~/components/drive/move-batch";
import type { PendingHidden } from "~/components/drive/pending-hidden";
import type { DriveHistory } from "~/components/drive/use-drive-history";
import { ALREADY_THERE, scopeKindOf, scopeDest, resolveWorkspaceId, type ScopeActions } from "~/components/drive/scope-actions";
import { folderDescendants } from "~/components/drive/browser-items";
import { ALL_PROJECTS_SPACE_KEY, FAVORITES_SPACE_KEY, isVirtualSpace } from "~/drive/lib/drive-spaces";
import type { useDialog } from "~/components/ui/dialog";
import type { useToast } from "~/components/ui/toast";

function moveDrive(drive: CopyDrive | null): DestDrive | null {
  return drive && drive.workspaceType !== "Member" ? { workspaceType: drive.workspaceType, workspaceId: drive.workspaceId } : null;
}

type MoveHooks = {
  onError: (message: string) => void;
  onMoved: (item: DriveItem, moved: MovedInfo | null) => void;
};

export type DriveHubMovesOptions = {
  driveScopes: DriveTreeScope[];
  viewerId: string;
  effectiveScopeId: string | null;
  scopeActionsMap: Map<string, ScopeActions>;
  scopeActionsRef: { current: Map<string, ScopeActions> };
  dialog: ReturnType<typeof useDialog>;
  toast: ReturnType<typeof useToast>;
  history: DriveHistory;
  revalidate: (scopeIds?: string[]) => void;
  pendingHidden: PendingHidden;
  addFavorites: (items: DriveItem[]) => void;
  /** Loads the named drives if they are not yet, resolving with them filled. */
  ensureScopes?: (ids: string[]) => Promise<Map<string, DriveTreeScope>>;
  /** The drives as they are right now, for a flow that waits on a load. */
  getScopes?: () => DriveTreeScope[];
  /** Where the toast's Open goes after a copy. */
  onOpenDestination?: (scopeId: string, folderId: string | null) => void;
};

export function useDriveHubMoves({
  driveScopes,
  viewerId,
  effectiveScopeId,
  scopeActionsMap,
  scopeActionsRef,
  dialog,
  toast,
  history,
  revalidate,
  pendingHidden,
  addFavorites,
  ensureScopes,
  getScopes,
  onOpenDestination,
}: DriveHubMovesOptions) {
  const scopesRef = useRef(driveScopes);
  scopesRef.current = driveScopes;
  const scopesNow = useCallback(() => getScopes?.() ?? scopesRef.current, [getScopes]);
  // "Move to…" destination picker. Opened imperatively by pickMoveDestination,
  // which returns a promise the bulk/single move flows await; the resolver is
  // called on confirm (with the chosen destination) or cancel (with null).
  const [movePicker, setMovePicker] = useState<null | {
    heading: string;
    drives: PickerDrive[];
    folders: PickerFolder[];
    disabledFolderIds?: Set<string>;
    disabledDest?: Destination | null;
    initial?: Destination;
  }>(null);
  const movePickerResolve = useRef<((d: Destination | null) => void) | null>(null);
  const resolveMovePicker = useCallback((dest: Destination | null) => {
    setMovePicker(null);
    const resolve = movePickerResolve.current;
    movePickerResolve.current = null;
    resolve?.(dest);
  }, []);

  // Where a pick lands in the database: the folder to file under and, at a drive's top level, which drive.
  const resolveDest = useCallback(
    (
      destScopeId: string,
      destFolderPageId: string | null,
    ): { ok: true; parent: string | null; destDrive: CopyDrive | null } | { ok: false; error: string } => {
      const destScope = scopesNow().find((s) => s.id === destScopeId);
      if (!destScope) return { ok: false, error: "That drive isn't available" };
      const destKind = scopeKindOf(destScopeId);
      if (destKind === "projects-group" || destKind === "education-group") {
        const wsId = destFolderPageId ? resolveWorkspaceId(destScope.items, destFolderPageId) : null;
        if (!destFolderPageId || !wsId) return { ok: false, error: "Select a project or offering to move into" };
        const destNode = destScope.items.find((it) => it.id === destFolderPageId);
        const parent = destNode?.parentFolderId === null ? null : destFolderPageId;
        const workspaceType = destKind === "projects-group" ? "Project" : "EducationOffering";
        return { ok: true, parent, destDrive: parent === null ? { workspaceType, workspaceId: wsId } : null };
      }
      const d = scopeDest(destScope, viewerId);
      const parent = destFolderPageId ?? d.root;
      return { ok: true, parent, destDrive: parent === null ? { workspaceType: d.workspaceType, workspaceId: d.workspaceId } : null };
    },
    [scopesNow, viewerId],
  );

  // The items that may move there, after the one confirm a move earns: only a move that changes who can see
  // the items asks, and it says who gains, loses and keeps access. Null means nothing should move.
  const approveMove = useCallback(
    async (items: DriveItem[], sourceScopeId: string, destScopeId: string, destFolderId: string | null): Promise<DriveItem[] | null> => {
      const movable = items.filter((i) => canDo(i, "organize"));
      if (movable.length === 0) {
        toast.error(cannotMoveReason(items[0]) ?? "You can't move that");
        return null;
      }
      if (movable.length < items.length) {
        toast.info(`${itemCount(items.length - movable.length)} left where they are: you can view them but not move them`);
      }
      const dest = resolveDest(destScopeId, destFolderId);
      if (!dest.ok) {
        toast.error(dest.error);
        return null;
      }
      const destScope = scopesNow().find((s) => s.id === destScopeId)!;
      const pending = movable.filter(
        (i) => !(destScopeId === sourceScopeId && (dest.parent ?? null) === (i.parentFolderId ?? null)),
      );
      if (pending.length === 0) {
        toast.info(ALREADY_THERE);
        return null;
      }
      const change = await previewMove(pending, dest.parent, moveDrive(dest.destDrive)).catch(() => null);
      if (change && !change.changes) return pending;
      const ok = await confirmAccessChange(dialog, {
        names: pending.map((i) => i.title),
        destination: destinationLabel(destScope, destFolderId),
        change,
      });
      return ok ? pending : null;
    },
    [scopesNow, resolveDest, dialog, toast],
  );

  // Moves run one by one, then one toast reports what the server did: the names it had to number, and an Undo.
  const runMoves = useCallback(
    async ({
      items,
      sourceScopeId,
      destScope,
      destFolderId,
      move,
      back,
      forward,
    }: {
      items: DriveItem[];
      sourceScopeId: string;
      destScope: DriveTreeScope;
      destFolderId: string | null;
      move: (item: DriveItem, hooks: MoveHooks) => Promise<boolean>;
      forward: (l: Landed<DriveItem>) => Promise<boolean>;
      back: ((l: Landed<DriveItem>) => Promise<boolean>) | null;
    }) => {
      let failure: string | undefined;
      const renamed = new Map<string, string>();
      const hooks: MoveHooks = {
        onError: (message) => {
          failure ??= message;
        },
        onMoved: (item, moved) => {
          if (moved?.renamedTo) renamed.set(item.id, moved.renamedTo);
        },
      };
      const landed = await runHiddenMoveBatch(items, (item) => move(item, hooks), pendingHidden);
      reportMoveBatch(
        { toast, history, revalidate: () => revalidate([sourceScopeId, destScope.id]) },
        {
          landed,
          total: items.length,
          destination: destinationLabel(destScope, destFolderId),
          forward,
          back,
          failure: items.length === 1 ? failure : undefined,
          renamed,
        },
      );
    },
    [toast, history, revalidate, pendingHidden],
  );

  // Dropping a selection onto a folder within the same drive.
  const onMove = useCallback(
    (scopeId: string, items: DriveItem[], destFolderId: string | null) => {
      const scope = driveScopes.find((s) => s.id === scopeId);
      const actions = scopeActionsMap.get(scopeId);
      if (!scope || !actions || items.length === 0) return;
      void (async () => {
        const approved = await approveMove(items, scopeId, scopeId, destFolderId);
        if (!approved) return;
        await runMoves({
          items: approved,
          sourceScopeId: scopeId,
          destScope: scope,
          destFolderId,
          move: (item, hooks) => actions.performMove(item, destFolderId, hooks),
          forward: (l) => scopeActionsRef.current.get(scopeId)?.performMove(l.item, destFolderId) ?? Promise.resolve(false),
          back: (l) =>
            scopeActionsRef.current.get(scopeId)?.performMove({ ...l.item, parentFolderId: destFolderId }, l.folderId) ??
            Promise.resolve(false),
        });
      })();
    },
    [scopeActionsMap, driveScopes, approveMove, runMoves],
  );

  const moveDestinationsFor = useCallback(
    (item: DriveItem): DriveTreeScope[] => {
      const scopes = scopesNow();
      const home = scopes.find((s) => !isVirtualSpace(s.id) && s.items.some((i) => i.id === item.id));
      return scopes.filter((s) => {
        if (isVirtualSpace(s.id)) return false;
        if (s.id === "mine" && home?.id !== "mine") return false;
        if (s.id === ALL_PROJECTS_SPACE_KEY && s.loaded === false) return false;
        // Items under a typed root stay in that root's drive.
        if (home?.rootFolderId && s.id !== home.id) return false;
        const kind = scopeKindOf(s.id);
        // A system folder keeps its workspace, so project and offering drives are out.
        if (
          item.type === "folder" &&
          (item as { folderType?: string | null }).folderType &&
          (kind === "project" || kind === "projects-group" || kind === "education-group")
        ) {
          return false;
        }
        return true;
      });
    },
    [scopesNow],
  );

  // One item to a drive and folder, with no confirm and no reporting: the
  // batch below owns both. `onError` gets the reason a move was refused.
  const moveItemToScope = useCallback(
    async (
      item: DriveItem,
      sourceScopeId: string,
      destScopeId: string,
      destFolderPageId: string | null,
      hooks?: Partial<MoveHooks>,
    ): Promise<boolean> => {
      const dest = resolveDest(destScopeId, destFolderPageId);
      if (!dest.ok) {
        hooks?.onError?.(dest.error);
        return false;
      }
      if (destScopeId === sourceScopeId && (dest.parent ?? null) === (item.parentFolderId ?? null)) {
        hooks?.onError?.(ALREADY_THERE);
        return false;
      }
      const res = await moveDriveItem(item, dest.parent, moveDrive(dest.destDrive));
      if (!res.ok) {
        const reason = await driveErrorFrom(res);
        if (reason) hooks?.onError?.(reason);
        return false;
      }
      const moved = await movedFrom(res);
      if (didNotMove(moved)) {
        hooks?.onError?.(ALREADY_THERE);
        return false;
      }
      hooks?.onMoved?.(item, moved);
      return true;
    },
    [resolveDest],
  );
  const moveItemToScopeRef = useRef(moveItemToScope);
  moveItemToScopeRef.current = moveItemToScope;

  // Move a selection to another drive (or another folder of one): confirm only
  // when who can see the items changes, hide the rows, move them one by one,
  // then report once. Toasting per item stacked a notification (and fired a
  // full tree revalidate) for every file in the selection.
  const moveBatchToScope = useCallback(
    async (items: DriveItem[], sourceScopeId: string, destScopeId: string, destFolderId: string | null) => {
      if (isVirtualSpace(sourceScopeId) || isVirtualSpace(destScopeId)) {
        toast.error("Open the document to change where it lives");
        return;
      }
      const destScope = scopesNow().find((s) => s.id === destScopeId);
      if (!destScope) return;
      const approved = await approveMove(items, sourceScopeId, destScopeId, destFolderId);
      if (!approved) return;
      await runMoves({
        items: approved,
        sourceScopeId,
        destScope,
        destFolderId,
        move: (item, hooks) => moveItemToScope(item, sourceScopeId, destScopeId, destFolderId, hooks),
        forward: (l: Landed<DriveItem>) => moveItemToScopeRef.current(l.item, sourceScopeId, destScopeId, destFolderId),
        // A move out of My Drive is one-way: the endpoint refuses a Member destination from another drive.
        back:
          scopeKindOf(sourceScopeId) === "mine" && destScopeId !== sourceScopeId
            ? null
            : (l: Landed<DriveItem>) =>
                moveItemToScopeRef.current({ ...l.item, parentFolderId: destFolderId }, destScopeId, sourceScopeId, l.folderId),
      });
    },
    [scopesNow, moveItemToScope, approveMove, runMoves, toast],
  );

  // Open the hybrid destination picker over every drive the item(s) may move to
  // and resolve with the chosen destination (or null on cancel). The scope id is
  // the picker's driveId, so we return it verbatim.
  const pickMoveDestination = useCallback(
    async (item: DriveItem, sourceScopeId: string, heading: string, copy = false): Promise<{ scopeId: string; folderId: string | null } | null> => {
      const now = scopesNow();
      const candidates = copy ? now.filter((s) => !isVirtualSpace(s.id)) : moveDestinationsFor(item);
      if (candidates.length === 0) {
        toast.error(copy ? "There's nowhere to copy this" : "There's nowhere else to move this");
        return null;
      }
      const unloaded = candidates.filter((s) => s.loaded === false).map((s) => s.id);
      const filled = unloaded.length > 0 && ensureScopes ? await ensureScopes(unloaded) : new Map<string, DriveTreeScope>();
      const scopes = candidates.map((s) => filled.get(s.id) ?? s);
      const banned =
        item.type === "folder" && !copy
          ? folderDescendants(now.find((s) => s.id === sourceScopeId)?.items ?? [], item.id)
          : undefined;
      const { drives, folders } = onlyEditable(buildPickerRows(scopes), scopes);
      const sourceRoot = now.find((s) => s.id === sourceScopeId)?.rootFolderId ?? null;
      const currentFolder = (item.parentFolderId ?? null) === sourceRoot ? null : (item.parentFolderId ?? null);
      const currentDest: Destination = { driveId: sourceScopeId, folderId: currentFolder };
      return new Promise((resolve) => {
        movePickerResolve.current = resolve as (d: Destination | null) => void;
        setMovePicker({
          heading,
          drives,
          folders,
          disabledFolderIds: banned,
          disabledDest: copy ? null : currentDest,
          initial: currentDest,
        });
      }).then((dest) =>
        dest ? { scopeId: (dest as Destination).driveId, folderId: (dest as Destination).folderId } : null,
      );
    },
    [scopesNow, moveDestinationsFor, ensureScopes, toast],
  );

  const requestMoveCrossDrive = useCallback(
    async (sourceScopeId: string, item: DriveItem) => {
      const dest = await pickMoveDestination(item, sourceScopeId, `Move "${item.title || "Untitled"}"`);
      if (dest) await moveBatchToScope([item], sourceScopeId, dest.scopeId, dest.folderId);
    },
    [pickMoveDestination, moveBatchToScope],
  );

  // Copy to…: the same picker, only where the viewer can add. A copy never changes who can see the original.
  const requestCopy = useCallback(
    async (sourceScopeId: string, item: DriveItem) => {
      const title = item.title || "Untitled";
      const dest = await pickMoveDestination(item, sourceScopeId, `Copy “${title}” to…`, true);
      if (!dest) return;
      const resolved = resolveDest(dest.scopeId, dest.folderId);
      if (!resolved.ok) {
        toast.error(resolved.error);
        return;
      }
      const res = await copyDriveItem(item, resolved.parent, resolved.destDrive);
      if (!res.ok) {
        toast.error((await driveErrorFrom(res)) ?? "Couldn't copy that");
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { id?: string; pages?: number; files?: number };
      const destScope = scopesNow().find((s) => s.id === dest.scopeId);
      const inside = Math.max(0, (body.pages ?? 1) - 1) + (item.type === "file" ? 0 : (body.files ?? 0));
      toast.success(copiedToast({ title, destination: destScope ? destinationLabel(destScope, dest.folderId) : null, inside }), {
        duration: ACTION_TOAST_MS,
        actions: onOpenDestination ? [{ label: "Open", onClick: () => onOpenDestination(dest.scopeId, dest.folderId) }] : undefined,
      });
      revalidate([dest.scopeId]);
    },
    [pickMoveDestination, resolveDest, scopesNow, toast, revalidate, onOpenDestination],
  );

  // Bulk move: pick a destination once, move everything there, report once.
  const onBulkMove = useCallback(
    async (items: DriveItem[]) => {
      if (items.length === 0 || !effectiveScopeId) return;
      if (isVirtualSpace(effectiveScopeId)) {
        toast.error("Open the document to change where it lives");
        return;
      }
      const dest = await pickMoveDestination(items[0], effectiveScopeId, `Move ${itemCount(items.length)}`);
      if (dest) await moveBatchToScope(items, effectiveScopeId, dest.scopeId, dest.folderId);
    },
    [pickMoveDestination, moveBatchToScope, effectiveScopeId, toast],
  );

  // Cross-drive drag-and-drop: a drive row takes the item to that drive's top level, a folder to that
  // folder; dropping on Favorites stars the items.
  const onMoveToScope = useCallback(
    (sourceScopeId: string, destScopeId: string, items: DriveItem[], destFolderId: string | null = null) => {
      if (items.length === 0) return;
      if (destScopeId === FAVORITES_SPACE_KEY) {
        addFavorites(items);
        return;
      }
      void moveBatchToScope(items, sourceScopeId, destScopeId, destFolderId);
    },
    [moveBatchToScope, addFavorites],
  );

  return { movePicker, resolveMovePicker, onMove, onBulkMove, onMoveToScope, requestMoveCrossDrive, requestCopy };
}
