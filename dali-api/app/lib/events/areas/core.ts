import { z } from "zod";
import type { EventDef } from "../types";

const milestoneKind = z.enum(["Milestone", "Plan"]);

export const CORE_EVENTS = {
  "core.milestone.created": {
    label: "Core milestone created",
    area: "core",
    entity: "CoreMilestone",
    data: z.object({ termId: z.string(), week: z.number().int(), kind: milestoneKind }),
    visibility: "core-staff",
    audit: { action: "core.milestone.create" },
  },
  "core.milestone.updated": {
    label: "Core milestone updated",
    area: "core",
    entity: "CoreMilestone",
    data: z.object({ termId: z.string(), fields: z.array(z.string()) }),
    visibility: "core-staff",
    audit: { action: "core.milestone.update" },
  },
  "core.milestone.moved": {
    label: "Core milestone moved",
    area: "core",
    entity: "CoreMilestone",
    data: z.object({ termId: z.string(), fromWeek: z.number().int(), toWeek: z.number().int() }),
    visibility: "core-staff",
    audit: { action: "core.milestone.move" },
  },
  "core.milestone.deleted": {
    label: "Core milestone deleted",
    area: "core",
    entity: "CoreMilestone",
    data: z.object({ termId: z.string(), week: z.number().int(), kind: milestoneKind }),
    visibility: "core-staff",
    audit: { action: "core.milestone.delete" },
  },
  "core.milestone.term_filled": {
    label: "Core milestones copied into a term",
    area: "core",
    entity: "Term",
    data: z.object({ fromTermId: z.string(), copied: z.number().int() }),
    visibility: "core-staff",
    audit: { action: "core.milestone.fill" },
  },
  "banner.created": {
    label: "Banner created",
    area: "core",
    entity: "Banner",
    data: z.object({ published: z.boolean() }),
    visibility: "core-staff",
    audit: { action: "banner.create" },
  },
  "banner.updated": {
    label: "Banner updated",
    area: "core",
    entity: "Banner",
    data: z.object({ published: z.boolean() }),
    visibility: "core-staff",
    audit: { action: "banner.save" },
  },
  "banner.deleted": {
    label: "Banner deleted",
    area: "core",
    entity: "Banner",
    data: z.object({}),
    visibility: "core-staff",
    audit: { action: "banner.delete" },
  },
} as const satisfies Record<string, EventDef>;
