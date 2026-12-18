import { z } from "zod";
import type { EventDef } from "../types";

export const RESOURCES_EVENTS = {
  "resources_page.created": {
    label: "Resources hub created",
    area: "resources",
    entity: "ResourcesPage",
    data: z.object({ domainId: z.string().nullable() }),
    visibility: "resources-view",
    audit: false,
  },
  "resources_page.updated": {
    label: "Resources hub updated",
    area: "resources",
    entity: "ResourcesPage",
    data: z.object({ fields: z.array(z.string()) }),
    visibility: "resources-view",
    audit: false,
  },
  "resources_page.published": {
    label: "Resources hub published",
    area: "resources",
    entity: "ResourcesPage",
    data: z.object({}),
    visibility: "resources-view",
    audit: false,
  },
  "resources_page.unpublished": {
    label: "Resources hub unpublished",
    area: "resources",
    entity: "ResourcesPage",
    data: z.object({}),
    visibility: "resources-edit",
    audit: false,
  },
  "resources_page.deleted": {
    label: "Resources hub deleted",
    area: "resources",
    entity: "ResourcesPage",
    data: z.object({}),
    visibility: "owner-only",
    audit: false,
  },
} as const satisfies Record<string, EventDef>;
