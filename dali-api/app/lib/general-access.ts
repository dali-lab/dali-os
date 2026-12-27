import type { LinkAccess, SharePermission } from "~/generated/prisma/client";

export type GeneralAccess = { linkAccess: Exclude<LinkAccess, "Inherit">; linkPermission: SharePermission };
export type ResolvedGeneralAccess = GeneralAccess & { index: number };

export function spaceDefaultAccess(workspaceType: string | null | undefined): GeneralAccess {
  return workspaceType === "Lab"
    ? { linkAccess: "LabMembers", linkPermission: "Edit" }
    : { linkAccess: "Restricted", linkPermission: "View" };
}

/** The general access in force for an item: its own explicit value, else the nearest ancestor's, else the space default. `layers` run nearest first; `index` is -1 for the space default. */
export function resolveGeneralAccess(
  layers: ReadonlyArray<{ linkAccess?: string | null; linkPermission?: string | null }>,
  workspaceType: string | null | undefined,
): ResolvedGeneralAccess {
  for (const [index, layer] of layers.entries()) {
    const linkAccess = (layer.linkAccess ?? "Restricted") as LinkAccess;
    if (linkAccess !== "Inherit") {
      return { linkAccess, linkPermission: (layer.linkPermission as SharePermission | null) ?? "View", index };
    }
  }
  return { ...spaceDefaultAccess(workspaceType), index: -1 };
}
