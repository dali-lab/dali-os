import { z } from "zod";
import { MILESTONE_KINDS, isValidDueOn } from "~/core/lib/milestones";

const id = z.string().min(1);
const week = z.coerce.number().int().min(0).max(10);
const kind = z.enum(MILESTONE_KINDS);
const owners = z.array(z.string().min(1)).optional();
const dueOn = z
  .string()
  .refine((v) => v === "" || isValidDueOn(v), "Deadline must be a date")
  .optional();
const notesDoc = z
  .string()
  .transform((raw, ctx) => {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed === null || Array.isArray(parsed)) return parsed as unknown[] | null;
    } catch {
      // fall through to the issue below
    }
    ctx.addIssue({ code: "custom", message: "Notes must be a list of blocks" });
    return z.NEVER;
  })
  .optional();

export const milestoneIntent = z.discriminatedUnion("intent", [
  z.object({
    intent: z.literal("create"),
    termId: id,
    week,
    kind: kind.optional(),
    title: z.string(),
    notes: z.string().optional(),
    notesDoc,
    dueOn,
    ownerIds: owners,
    groupIds: owners,
    projectIds: owners,
    showOnProjects: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  }),
  z.object({
    intent: z.literal("update"),
    id,
    title: z.string().optional(),
    notes: z.string().optional(),
    notesDoc,
    dueOn,
    ownerIds: owners,
    groupIds: owners,
    projectIds: owners,
    kind: kind.optional(),
    showOnProjects: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  }),
  z.object({
    intent: z.literal("move"),
    id,
    toWeek: week,
    toPosition: z.coerce.number().int().min(0).optional(),
  }),
  z.object({ intent: z.literal("delete"), id }),
  z.object({ intent: z.literal("fill"), termId: id }),
  z.object({ intent: z.literal("checklist-add"), id, title: z.string() }),
  z.object({ intent: z.literal("checklist-rename"), itemId: id, title: z.string() }),
  z.object({ intent: z.literal("checklist-remove"), itemId: id }),
  z.object({ intent: z.literal("checklist-clear"), id }),
  z.object({ intent: z.literal("to-taskboard"), id }),
  z.object({
    intent: z.literal("checklist-done"),
    itemId: id,
    done: z.enum(["true", "false"]).transform((v) => v === "true"),
  }),
]);

export type MilestoneIntent = z.infer<typeof milestoneIntent>;

const LIST_FIELDS = ["ownerIds", "groupIds", "projectIds"] as const;

export function parseMilestoneForm(form: FormData): unknown {
  const raw: Record<string, unknown> = {};
  for (const key of new Set(form.keys())) {
    const values = form.getAll(key).map(String);
    raw[key] = (LIST_FIELDS as readonly string[]).includes(key) ? values.filter(Boolean) : values[0];
  }
  if (form.has("ownersTouched") && raw.ownerIds === undefined) raw.ownerIds = [];
  if (form.has("audienceTouched")) {
    for (const key of LIST_FIELDS) if (raw[key] === undefined) raw[key] = [];
  }
  delete raw.ownersTouched;
  delete raw.audienceTouched;
  return raw;
}
