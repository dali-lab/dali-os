import { z } from "zod";
import type { EventDef } from "../types";

export const SYSTEM_EVENTS = {
  "webhook.test": {
    label: "Webhook test",
    area: "system",
    entity: "Webhook",
    data: z.object({}),
    visibility: "owner-only",
    audit: false,
  },
} as const satisfies Record<string, EventDef>;
