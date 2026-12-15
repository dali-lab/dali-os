import type { DriveItem } from "~/drive/lib/drive.server";
import { resolveWorkspaceId } from "~/components/drive/scope-actions";
import type { ActiveSpace } from "./SpacesColumn";
import type { HeaderSpace } from "./SpaceHeader";

type ScopeLike = { id: string; label: string; iconEmoji: string | null; scopeAudience?: string | null; items: DriveItem[] };

/** The project or course whose space a folder in the Projects or Education drive belongs to. */
function workspaceOf(scope: ScopeLike, folderId: string | null) {
  const id = resolveWorkspaceId(scope.items, folderId);
  const node = id ? scope.items.find((i) => i.id === id) : null;
  return id && node ? { id, name: node.title, iconEmoji: node.iconEmoji } : null;
}

const GROUP_LABELS: Record<string, string> = { projects: "Your projects", "projects-all": "All projects", education: "All courses" };

/** What the space page header shows for the drive and folder in the URL. */
export function describeSpace(scope: ScopeLike | null, folderId: string | null): HeaderSpace | null {
  if (!scope) return null;
  if (scope.id === "mine" || scope.id === "lab" || scope.id === "core") {
    return { kind: scope.id, id: null, name: scope.label, iconEmoji: null };
  }
  if (scope.id === "projects" || scope.id === "projects-all" || scope.id === "education") {
    const ws = workspaceOf(scope, folderId);
    if (ws) return { kind: scope.id === "education" ? "course" : "project", ...ws };
    return { kind: "lab", id: null, name: scope.label, iconEmoji: null, title: GROUP_LABELS[scope.id], subtitle: scope.scopeAudience ?? "" };
  }
  return { kind: "lab", id: null, name: scope.label, iconEmoji: null, title: scope.label, subtitle: scope.scopeAudience ?? "" };
}

/** Which row of the spaces column is lit for the drive and folder in the URL. */
export function activeSpaceFor(scope: ScopeLike | null, folderId: string | null): ActiveSpace {
  if (!scope) return { kind: "home" };
  if (scope.id === "mine" || scope.id === "lab" || scope.id === "core") return { kind: scope.id };
  if (scope.id === "projects-all" && !workspaceOf(scope, folderId)) return { kind: "all-projects" };
  if (scope.id === "projects" || scope.id === "projects-all") {
    const ws = workspaceOf(scope, folderId);
    return ws ? { kind: "project", id: ws.id } : { kind: "other" };
  }
  if (scope.id === "education") {
    const ws = workspaceOf(scope, folderId);
    return ws ? { kind: "course", id: ws.id } : { kind: "all-courses" };
  }
  return { kind: "other" };
}
