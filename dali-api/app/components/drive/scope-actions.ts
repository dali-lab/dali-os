import type { DriveTreeScope } from "~/drive/lib/drive-scopes.server";
import type { DriveItem } from "~/drive/lib/drive.server";
import { moveDriveItem, driveErrorFrom, didNotMove, movedFrom, isPageItem, type DestDrive, type MovedInfo } from "~/components/drive/move-item";
import { pageOpenHref } from "~/drive/lib/page-href";
import { type PendingHidden } from "~/components/drive/pending-hidden";
import { runTrash, type RehomedDrive } from "~/components/drive/trash-batch";
import { quoted } from "~/components/drive/action-toast";
import { type DriveHistory } from "~/components/drive/use-drive-history";
import { useToast } from "~/components/ui/toast";
import { isProcessRootSpace, isProjectsSpace } from "~/drive/lib/drive-spaces";
import type { DriveScope } from "~/routes/drive.hub";

export const ALREADY_THERE = "It's already there";

export type ScopeKind = "mine" | "lab" | "core" | "project" | "projects-group" | "education-group";

// The Core drive is the Core workspace: its rootFolderId (below) holds the top
// level. Mentorship is Lab pages nested under its root folder.
// "projects" and "education" are the new synthetic parent scopes (flag ON).
export function scopeKindOf(id: string): ScopeKind {
  if (id === "mine") return "mine";
  if (id === "core") return "core";
  if (id === "lab" || isProcessRootSpace(id)) return "lab";
  if (isProjectsSpace(id)) return "projects-group";
  if (id === "education") return "education-group";
  return "project";
}

export function isReadOnlyForAlumni(isAlumni: boolean, scopeId: string): boolean {
  return isAlumni && (scopeKindOf(scopeId) === "lab" || scopeKindOf(scopeId) === "core");
}

// A scope's workspace + drive-root parent for a cross-drive move.
// Lab and Core are both Lab-workspace pages; a project scope is its own
// Project workspace; My Drive is
// the viewer's own Member workspace. My Drive only ever appears here as a
// SOURCE — moveDestinationsFor filters it out of the picker, and the move
// endpoint refuses it as a destination — but naming it correctly is what makes a
// move OUT of it register as cross-workspace.
// The synthetic "projects"/"education" group scopes are not valid move destinations
// (dropping onto them is disabled in DriveBrowser), so they return a safe Lab
// default rather than throwing — the hub guards against them via moveDestinationsFor.
export function scopeDest(
  scope: DriveTreeScope,
  viewerId: string,
): {
  workspaceType: "Lab" | "Core" | "Project" | "Member";
  workspaceId: string | null;
  root: string | null;
} {
  const kind = scopeKindOf(scope.id);
  if (kind === "mine") return { workspaceType: "Member", workspaceId: viewerId, root: null };
  if (kind === "project") return { workspaceType: "Project", workspaceId: scope.id, root: scope.rootFolderId ?? null };
  // projects-group / education-group: safe no-op fallback (never a move target).
  if (kind === "projects-group" || kind === "education-group") return { workspaceType: "Lab", workspaceId: null, root: null };
  return { workspaceType: kind === "core" ? "Core" : "Lab", workspaceId: null, root: scope.rootFolderId ?? null };
}

// A folder's own id plus every descendant folder id — so "Move to…" never
// offers a folder as a destination for itself or its own subtree.
export function folderAndDescendants(items: DriveItem[], folderId: string): Set<string> {
  const childMap = new Map<string, string[]>();
  for (const it of items) {
    if (it.type !== "folder") continue;
    const p = it.parentFolderId ?? "_root_";
    const list = childMap.get(p);
    if (list) list.push(it.id);
    else childMap.set(p, [it.id]);
  }
  const out = new Set([folderId]);
  const queue = [folderId];
  while (queue.length > 0) {
    const cur = queue.pop()!;
    for (const c of childMap.get(cur) ?? []) {
      if (!out.has(c)) {
        out.add(c);
        queue.push(c);
      }
    }
  }
  return out;
}

export type ScopeActions = {
  createDoc: () => Promise<void>;
  createFolder: () => Promise<void>;
  createWhiteboard: () => Promise<void>;
  createSlides: (presetName?: string) => Promise<string | null>;
  /** Save a new name for an item. */
  rename: (item: DriveItem, title: string) => Promise<void>;
  remove: (item: DriveItem) => Promise<void>;
  /** Delete request without the confirm/toast — used by bulk delete. */
  deleteItem: (item: DriveItem) => Promise<Response>;
  /** Move within this scope. Reports nothing: the caller speaks for the whole batch. `onError` gets the reason a move was refused. */
  performMove: (
    item: DriveItem,
    destFolderId: string | null,
    opts?: { onError?: (message: string) => void; onMoved?: (item: DriveItem, moved: MovedInfo | null) => void },
  ) => Promise<boolean>;
};

// Given the "projects" or "education" synthetic group scope, walk up the item
// tree from folderId to find the synthetic top-level folder (parentFolderId ===
// null), whose id IS the project/offering id. Returns null if we're at the
// scope root (no folder selected) — create should be a no-op there.
export function resolveWorkspaceId(items: DriveItem[], folderId: string | null): string | null {
  if (!folderId) return null;
  const byId = new Map(items.map((it) => [it.id, it]));
  let cursor: string | null = folderId;
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const node = byId.get(cursor);
    if (!node) break;
    if (node.parentFolderId === null) return node.id; // synthetic top-level = workspace id
    cursor = node.parentFolderId;
  }
  return null;
}

// Education materials are a two-level tree (createMaterialPage): folders sit
// only at an offering's top level and hold documents, never other folders.
// Returns why the Education drive would refuse this create, or null if allowed.
export function educationCreateBlock(
  items: DriveItem[],
  folderId: string | null,
  pageKind: "FreeForm" | "Folder",
): string | null {
  if (!resolveWorkspaceId(items, folderId)) return "Open an offering first";
  if (pageKind === "Folder" && items.find((it) => it.id === folderId)?.parentFolderId !== null) {
    return "Folders can't go inside folders";
  }
  return null;
}

/** Why nothing can be created or uploaded here: the top of the Projects and Education groups belongs to no project or course. */
export function groupRootBlock(scope: Pick<DriveTreeScope, "id" | "items">, folderId: string | null): string | null {
  const kind = scopeKindOf(scope.id);
  if (kind !== "projects-group" && kind !== "education-group") return null;
  if (resolveWorkspaceId(scope.items, folderId)) return null;
  return kind === "projects-group" ? "Open a project first" : "Open a course first";
}

export type FormPlacement = {
  folderPageId: string | null;
  workspaceType?: "Lab" | "Core" | "Project" | "Member";
  workspaceId?: string;
};

/** Where a form created at this spot lands. A folder carries its drive; at a drive's top level the drive is named, never left to default to Lab. */
export function formPlacement(scope: DriveTreeScope, folderId: string | null): FormPlacement {
  const kind = scopeKindOf(scope.id);
  const folderPageId = folderId ?? scope.rootFolderId ?? null;
  if (kind === "mine") return { folderPageId, workspaceType: "Member" };
  if (kind === "project") return { folderPageId, workspaceType: "Project", workspaceId: scope.id };
  if (kind === "projects-group" || kind === "education-group") {
    const workspaceId = resolveWorkspaceId(scope.items, folderId);
    const node = folderId ? scope.items.find((it) => it.id === folderId) : null;
    const realFolder = node?.parentFolderId === null ? null : folderId;
    return kind === "projects-group" && workspaceId
      ? { folderPageId: realFolder, workspaceType: "Project", workspaceId }
      : { folderPageId: realFolder };
  }
  return { folderPageId, workspaceType: kind === "core" ? "Core" : "Lab" };
}

export type CreatedPage = { id: string; title?: string } | { error: string | undefined };

export async function createdPage(res: Response): Promise<CreatedPage> {
  if (res.ok) {
    const body = (await res.json()) as { id: string; title?: string };
    return { id: body.id, title: body.title };
  }
  return { error: await driveErrorFrom(res) };
}

function itemRef(item: DriveItem): { type: "page" | "file" | "form"; id: string } {
  return { type: isPageItem(item) ? "page" : item.type === "file" ? "file" : "form", id: item.id };
}

function postItemAction(body: object): Promise<Response> {
  return fetch("/api/drive/items", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function makeScopeActions({
  scope,
  currentFolderId,
  toast,
  driveNameOf,
  revalidate,
  onCreated,
  onOpen,
  hiding,
  history,
}: {
  scope: DriveScope;
  /** Folder the browser is currently in within this scope — new items land
   *  here. null = the scope's top level. */
  currentFolderId: string | null;
  toast: ReturnType<typeof useToast>;
  /** What a drive is called, for the toast that says where a restored item landed. */
  driveNameOf: (drive: RehomedDrive) => string;
  revalidate: () => void;
  /** Called with the id of an item just created in place, so the browser can reveal it (and start renaming it). */
  onCreated: (id: string, opts?: { rename?: boolean }) => void;
  /** Go to a page just created, by its address. */
  onOpen: (href: string) => void;
  hiding: Pick<PendingHidden, "hide">;
  history: DriveHistory;
}): ScopeActions {
  const kind = scopeKindOf(scope.id);
  // The DB parent that this scope's "top level" maps to — null for most drives,
  // the Core root folder for the Core drive (so items land inside the scope).
  const rootParent = scope.rootFolderId ?? null;
  // New items are created in the current folder, falling back to the scope's
  // top level (rootParent) when browsing at the scope root.
  const createParent = currentFolderId ?? rootParent;

  async function createPage(
    pageKind: "FreeForm" | "Folder" | "Whiteboard" | "Slides",
    title: string,
    parentPageId: string | null,
  ): Promise<CreatedPage> {
    if (kind === "mine") {
      const fd = new FormData();
      fd.set("intent", "create");
      fd.set("title", title);
      fd.set("isFolder", pageKind === "Folder" ? "true" : "false");
      fd.set("kind", pageKind);
      if (parentPageId) fd.set("parentPageId", parentPageId);
      const res = await fetch("/api/notes", { method: "POST", body: fd, credentials: "include" });
      return createdPage(res);
    }
    if (kind === "projects-group") {
      // Resolve the project from the current folder. When parentPageId is a
      // synthetic project folder id (top-level, parentFolderId=null in scope.items),
      // that id IS the projectId and we pass parentPageId=null to the project API.
      // When deeper inside a real sub-folder, walk up to find the synthetic root.
      const projectId = resolveWorkspaceId(scope.items, parentPageId);
      if (!projectId) return { error: groupRootBlock(scope, parentPageId) ?? undefined };
      // If parentPageId IS the synthetic project folder, the real parentPageId is null.
      const parentNode = parentPageId ? scope.items.find((it) => it.id === parentPageId) : null;
      const realParent = parentNode?.parentFolderId === null ? null : parentPageId;
      const res = await fetch(`/api/projects/${projectId}/documents`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, kind: pageKind, ...(realParent ? { parentPageId: realParent } : {}) }),
      });
      return createdPage(res);
    }
    if (kind === "education-group") {
      // Mirror the projects-group branch: resolve the offering, strip the
      // synthetic top-level node from parentPageId, then POST to the offering
      // documents endpoint. Instructors and Core only (server-enforced).
      const offeringId = resolveWorkspaceId(scope.items, parentPageId);
      if (!offeringId) return { error: groupRootBlock(scope, parentPageId) ?? undefined };
      const parentNode = parentPageId ? scope.items.find((it) => it.id === parentPageId) : null;
      const realParent = parentNode?.parentFolderId === null ? null : parentPageId;
      const res = await fetch(`/api/education/${offeringId}/documents`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, kind: pageKind, ...(realParent ? { parentPageId: realParent } : {}) }),
      });
      return createdPage(res);
    }
    const shared = kind === "lab" || kind === "core";
    const url = shared ? "/api/lab-documents" : `/api/projects/${scope.id}/documents`;
    const res = await fetch(url, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        kind: pageKind,
        ...(parentPageId ? { parentPageId } : {}),
        ...(kind === "core" ? { space: "Core" } : {}),
      }),
    });
    return createdPage(res);
  }

  async function createAndOpen(pageKind: "FreeForm" | "Whiteboard" | "Slides", title: string, failure: string): Promise<string | null> {
    const created = await createPage(pageKind, title, createParent);
    if ("id" in created) {
      onOpen(pageOpenHref(pageKind, created.id));
      return created.id;
    }
    toast.error(created.error ?? failure);
    return null;
  }

  async function createDoc() {
    await createAndOpen("FreeForm", "Untitled", "Couldn't create the document");
  }

  async function createFolder() {
    const created = await createPage("Folder", "New folder", createParent);
    if ("id" in created) onCreated(created.id, { rename: true });
    else toast.error(created.error ?? "Couldn't create the folder");
  }

  async function createWhiteboard() {
    await createAndOpen("Whiteboard", "Untitled whiteboard", "Couldn't create the whiteboard");
  }

  async function createSlides(presetName?: string): Promise<string | null> {
    if (presetName === undefined) return createAndOpen("Slides", "Untitled deck", "Couldn't create the slide deck");
    const created = await createPage("Slides", presetName.trim(), createParent);
    if ("id" in created) return created.id;
    toast.error(created.error ?? "Couldn't create the slide deck");
    return null;
  }

  async function rename(item: DriveItem, title: string) {
    const next = title.trim();
    if (!next || next === item.title) return;

    let res: Response;
    if (item.type === "agreement") {
      const fd = new FormData();
      fd.set("intent", "rename");
      fd.set("name", next);
      res = await fetch(`/documents/agreement/${item.id}`, {
        method: "POST",
        body: fd,
        credentials: "include",
      });
    } else {
      res = await postItemAction({ action: "rename", item: itemRef(item), title: next });
    }
    if (res.ok) {
      const saved = item.type === "agreement" ? null : ((await res.clone().json().catch(() => null)) as { title?: string } | null)?.title;
      toast.success(`Renamed to ${quoted(saved ?? next)}`);
      revalidate();
    } else {
      toast.error((await driveErrorFrom(res)) ?? "Couldn't rename");
    }
  }

  async function deleteItem(item: DriveItem): Promise<Response> {
    if (item.type === "rubric" || item.type === "agreement") {
      return Response.json({ error: "This can't be deleted from the Drive" }, { status: 400 });
    }
    return postItemAction({ action: "trash", item: itemRef(item) });
  }

  async function remove(item: DriveItem) {
    await runTrash({ items: [item], deleteOne: deleteItem, hiding, history, toast, revalidate, driveName: driveNameOf });
  }

  async function performMove(
    item: DriveItem,
    destFolderId: string | null,
    opts?: { onError?: (message: string) => void; onMoved?: (item: DriveItem, moved: MovedInfo | null) => void },
  ): Promise<boolean> {
    const target = destFolderId ?? rootParent;
    let destDrive: DestDrive | null = null;
    let parent = target;
    if (kind === "projects-group" || kind === "education-group") {
      const wsId = resolveWorkspaceId(scope.items, target);
      if (!wsId) {
        opts?.onError?.(groupRootBlock(scope, target) ?? "Open a project or course first");
        return false;
      }
      const destNode = target ? scope.items.find((it) => it.id === target) : null;
      parent = destNode?.parentFolderId === null ? null : (target ?? null);
      destDrive = { workspaceType: kind === "projects-group" ? "Project" : "EducationOffering", workspaceId: wsId };
    } else if (kind === "lab" || kind === "core") {
      destDrive = { workspaceType: kind === "core" ? "Core" : "Lab", workspaceId: null };
    } else if (kind === "project") {
      destDrive = { workspaceType: "Project", workspaceId: scope.id };
    }
    const res = await moveDriveItem(item, parent, parent === null ? destDrive : null);
    if (!res.ok) {
      const reason = await driveErrorFrom(res);
      if (reason) opts?.onError?.(reason);
      return false;
    }
    const moved = await movedFrom(res);
    if (didNotMove(moved)) {
      opts?.onError?.(ALREADY_THERE);
      return false;
    }
    opts?.onMoved?.(item, moved);
    return true;
  }

  return { createDoc, createFolder, createWhiteboard, createSlides, rename, remove, deleteItem, performMove };
}

// ── New menu (contextual to the current location) ────────────────────────────
