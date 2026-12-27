import type { AccessSource } from "~/lib/pageAccess.server";

export type ItemCapabilities = {
  view: boolean;
  edit: boolean;
  organize: boolean;
  delete: boolean;
  share: boolean;
};

export const NO_CAPABILITIES: ItemCapabilities = {
  view: false,
  edit: false,
  organize: false,
  delete: false,
  share: false,
};

type CapabilityInput = {
  access: { canView: boolean; canEdit: boolean; sources?: AccessSource[] };
  workspaceType: string | null | undefined;
  hasAlumniView: boolean;
  canManageSharing: boolean;
  /** The item sits in an ended project or course: nothing can change, whoever the viewer is. */
  readOnlySpace?: boolean;
};

const namesViewerWithEdit = (sources: AccessSource[] | undefined) =>
  (sources ?? []).some(
    (s) =>
      (s.principal.type === "user" || s.principal.type === "group") &&
      (s.permission === "Edit" || s.permission === "FullAccess"),
  );

/** What a viewer may do to a page or file, from its access result, workspace and role. Alumni are read-only in the Lab and Core drives unless a share names them. */
export function itemCapabilities({ access, workspaceType, hasAlumniView, canManageSharing, readOnlySpace = false }: CapabilityInput): ItemCapabilities {
  const readOnlyAlumnus = hasAlumniView && (workspaceType === "Lab" || workspaceType === "Core") && !namesViewerWithEdit(access.sources);
  const edit = access.canEdit && !readOnlyAlumnus && !readOnlySpace;
  return {
    view: access.canView,
    edit,
    organize: edit,
    delete: edit,
    share: access.canView && canManageSharing && !readOnlySpace,
  };
}
