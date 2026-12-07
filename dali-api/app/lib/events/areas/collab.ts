import { z } from "zod";
import type { EventDef } from "../types";

export const COLLAB_EVENTS = {
  "document.version_named": {
    label: "Document version named",
    area: "collab",
    entity: "CollabDocumentVersion",
    data: z.object({ documentName: z.string(), labeled: z.boolean() }),
    visibility: "collab-version-view",
    audit: false,
  },
  "document.version_restored": {
    label: "Document version restored",
    area: "collab",
    entity: "CollabDocumentVersion",
    data: z.object({ documentName: z.string() }),
    visibility: "collab-version-view",
    audit: { action: "collab.version.restore" },
  },
} as const satisfies Record<string, EventDef>;
