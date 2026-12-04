import { z } from "zod";
import type { EventDef } from "../types";

export const ALUMNI_EVENTS = {
  "alumni.onboarded": {
    label: "Alumni onboarding finished",
    area: "alumni",
    entity: "User",
    data: z.object({}),
    visibility: "alumni-core-or-subject",
    audit: false,
  },
  "alumni.legacy_role.set": {
    label: "Alumni chose a role for an earlier project",
    area: "alumni",
    entity: "User",
    data: z.object({ projectId: z.string(), domainId: z.string(), moved: z.number() }),
    visibility: "alumni-core-or-subject",
    audit: { action: "alumni.legacy-role.set" },
  },
} as const satisfies Record<string, EventDef>;
