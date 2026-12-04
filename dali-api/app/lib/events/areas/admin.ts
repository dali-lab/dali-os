import { z } from "zod";
import type { EventDef } from "../types";

export const ADMIN_EVENTS = {
  "feature_flag.updated": {
    label: "Feature flag changed",
    area: "admin",
    entity: "FeatureFlag",
    data: z.object({
      enabled: z.boolean(),
      everyone: z.boolean(),
      roles: z.array(z.string()),
      userCount: z.number().int(),
      variant: z.string().nullable(),
    }),
    visibility: "admin-feature-flags",
    audit: { action: "feature-flags.update" },
  },
} as const satisfies Record<string, EventDef>;
