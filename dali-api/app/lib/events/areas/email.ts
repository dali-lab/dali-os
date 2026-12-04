import { z } from "zod";
import type { EventDef } from "../types";

const comment = z.object({ accountId: z.string(), threadId: z.string() });

export const EMAIL_EVENTS = {
  "email_template.updated": {
    label: "Email template saved",
    area: "email",
    entity: "EmailTemplate",
    data: z.object({ cleared: z.boolean(), versionNumber: z.number().int().nullable() }),
    visibility: "email-core",
    audit: { action: "email.template.save" },
  },
  "email_template.rolled_back": {
    label: "Email template rolled back",
    area: "email",
    entity: "EmailTemplate",
    data: z.object({ restoredVersion: z.number().int(), versionNumber: z.number().int() }),
    visibility: "email-core",
    audit: { action: "email.template.rollback" },
  },
  "mail_comment.created": {
    label: "Mail thread comment added",
    area: "email",
    entity: "MailComment",
    data: comment,
    visibility: "email-inbox-readers",
    audit: false,
  },
  "mail_comment.deleted": {
    label: "Mail thread comment deleted",
    area: "email",
    entity: "MailComment",
    data: comment,
    visibility: "email-inbox-readers",
    audit: false,
  },
} as const satisfies Record<string, EventDef>;
