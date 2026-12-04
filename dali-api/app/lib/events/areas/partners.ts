import { z } from "zod";
import type { EventDef } from "../types";

const sowState = z.enum(["Draft", "Shared", "Accepted"]);

export const PARTNERS_EVENTS = {
  "partner.application.stage.changed": {
    label: "Partner application stage changed",
    area: "partners",
    entity: "PartnerApplication",
    data: z.object({ from: z.string(), to: z.string() }),
    visibility: "partner-application",
    audit: { action: "partner.application.stage" },
  },
  "partner.sow.state.changed": {
    label: "Statement of work state changed",
    area: "partners",
    entity: "PartnerApplication",
    data: z.object({ from: sowState, to: sowState }),
    visibility: "partner-application",
    audit: { action: "partner.sow.state" },
  },
  "partner.invoice.created": {
    label: "Partner invoice created",
    area: "partners",
    entity: "PartnerInvoice",
    data: z.object({ orgId: z.string(), amountCents: z.number().int() }),
    visibility: "partner-staff",
    audit: { action: "partner.invoice.create" },
  },
  "partner.invoice.updated": {
    label: "Partner invoice updated",
    area: "partners",
    entity: "PartnerInvoice",
    data: z.object({ orgId: z.string(), amountCents: z.number().int() }),
    visibility: "partner-staff",
    audit: { action: "partner.invoice.update" },
  },
  "partner.invoice.status.changed": {
    label: "Partner invoice status changed",
    area: "partners",
    entity: "PartnerInvoice",
    data: z.object({ orgId: z.string(), from: z.string(), to: z.string() }),
    visibility: "partner-staff",
    audit: { action: "partner.invoice.status" },
  },
  "partner.project.linked": {
    label: "Partner linked to a project",
    area: "partners",
    entity: "ProjectPartner",
    data: z.object({ projectId: z.string(), partnerOrgId: z.string() }),
    visibility: "partner-project-link",
    audit: { action: "partner.project.link" },
  },
  "partner.project.updated": {
    label: "Partner project dates changed",
    area: "partners",
    entity: "ProjectPartner",
    data: z.object({
      projectId: z.string(),
      partnerOrgId: z.string(),
      startedAt: z.string().nullable(),
      endedAt: z.string().nullable(),
    }),
    visibility: "partner-project-link",
    audit: { action: "partner.project.update" },
  },
  "partner.project.unlinked": {
    label: "Partner unlinked from a project",
    area: "partners",
    entity: "ProjectPartner",
    data: z.object({ projectId: z.string(), partnerOrgId: z.string() }),
    visibility: "partner-project-link",
    audit: { action: "partner.project.unlink" },
  },
  "partner.application.updated": {
    label: "Partner application updated",
    area: "partners",
    entity: "PartnerApplication",
    data: z.object({ fields: z.array(z.string()) }),
    visibility: "partner-application",
    audit: false,
  },
} as const satisfies Record<string, EventDef>;
