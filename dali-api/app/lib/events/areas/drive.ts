import { z } from "zod";
import type { EventDef } from "../types";

const principalType = z.enum(["User", "Group"]);
const permission = z.enum(["View", "Comment", "Edit", "FullAccess"]);
const linkAccess = z.enum(["Restricted", "LabMembers", "SignedIn", "Partners", "Public"]);

export const DRIVE_EVENTS = {
  "document.shared": {
    label: "Document shared",
    area: "drive",
    entity: "Page",
    data: z.object({ principalType, principalId: z.string(), permission }),
    visibility: "drive-page",
    audit: { action: "page.share" },
  },
  "document.unshared": {
    label: "Document unshared",
    area: "drive",
    entity: "Page",
    data: z.object({ principalType, principalId: z.string() }),
    visibility: "drive-page",
    audit: { action: "page.unshare" },
  },
  "document.access_changed": {
    label: "Document general access changed",
    area: "drive",
    entity: "Page",
    data: z.object({ linkAccess, linkPermission: permission }),
    visibility: "drive-page",
    audit: { action: "page.general-access" },
  },
  "document.folder_scope_changed": {
    label: "Folder access changed",
    area: "drive",
    entity: "Page",
    data: z.object({
      scopeKind: z.enum(["Private", "Lab", "Group"]).nullable(),
      scopeGroupId: z.string().nullable(),
      scopePermission: permission.nullable(),
      restrictedDescendants: z.number().int(),
    }),
    visibility: "drive-page",
    audit: { action: "page.folder-scope" },
  },
  "file.shared": {
    label: "File shared",
    area: "drive",
    entity: "ProjectFile",
    data: z.object({ principalType, principalId: z.string(), permission }),
    visibility: "drive-file",
    audit: { action: "projectFile.share" },
  },
  "file.unshared": {
    label: "File unshared",
    area: "drive",
    entity: "ProjectFile",
    data: z.object({ shareId: z.string() }),
    visibility: "drive-file",
    audit: { action: "projectFile.unshare" },
  },
  "file.access_changed": {
    label: "File general access changed",
    area: "drive",
    entity: "ProjectFile",
    data: z.object({ linkAccess, linkPermission: permission }),
    visibility: "drive-file",
    audit: { action: "projectFile.general-access" },
  },
} as const satisfies Record<string, EventDef>;
