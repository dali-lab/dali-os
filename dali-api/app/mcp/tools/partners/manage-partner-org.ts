// MCP tool: manage_partner_org — create, update, merge, or delete a partner
// organization. Scope: mcp:write. Gated to isCore.
//
// Actions:
//   create — create a new PartnerOrg. Requires name. For an individual partner
//            (isIndividual:true) also requires email; it sets up the person's
//            PartnerContact + PartnerMembership + primary contact.
//   update — update org fields (name, website, logoUrl, isIndividual,
//            primaryContactId, type, address, legalEntityName, tags, notes,
//            showcaseConsent, referredByContactId). Requires orgId; omitted
//            fields keep their stored values.
//   merge_into — fold orgId into survivorOrgId: memberships, applications,
//            project links, activities, invites, and invoices repoint (de-
//            duping memberships/project links already on the survivor), then
//            orgId is deleted. Requires orgId and survivorOrgId.
//   delete — delete an empty org. Requires orgId. Blocked if any members, project links,
//             applications, or pending invites exist.

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { classifyPartnerEmail, normalizeEmail } from "~/partners/lib/magic-link.server";
import { saveOrgDetails } from "~/partners/lib/org-details.server";
import { isPartnerOrgType } from "~/partners/lib/partner-org";
import {
  createPartnerOrg,
  deletePartnerOrg,
  mergePartnerOrgs,
} from "~/partners/lib/partner-org-records.server";
import {
  McpForbiddenError,
  McpNotFoundError,
  McpInvalidError,
  requireForAction,
} from "../../registry";

export const MANAGE_PARTNER_ORG_TOOL = {
  name: "manage_partner_org",
  description:
    "Create, update, merge, or delete a partner organization. Action 'create' creates a new org (name required; for an individual partner pass isIndividual:true + email, which sets up the person's contact). Action 'update' edits org details including the CRM fields (orgId required; omitted fields keep their stored values, \"\"/null/[] clears). Action 'merge_into' folds orgId into survivorOrgId, deduping memberships and project links, then deletes orgId (both ids required). Action 'delete' removes an empty org (orgId required; blocked if members, projects, applications, or pending invites exist). Requires Core access.",
  inputSchema: {
    type: "object" as const,
    properties: {
      action: {
        type: "string",
        enum: ["create", "update", "merge_into", "delete"],
        description: "What to do.",
      },
      orgId: { type: "string", description: "Required for update, merge_into, and delete." },
      name: { type: "string" },
      website: { type: "string" },
      logoUrl: { type: "string" },
      isIndividual: { type: "boolean" },
      email: {
        type: "string",
        description:
          "Required when creating an individual partner: their contact email. Sets up the person's contact + membership.",
      },
      primaryContactId: {
        type: "string",
        description: "PartnerMembership.id to set as primary contact.",
      },
      type: {
        type: "string",
        enum: ["DartmouthDepartment", "FacultyResearch", "Startup", "Nonprofit", "Company", "Alumni", "Other"],
      },
      address: { type: "string" },
      legalEntityName: { type: "string" },
      tags: { type: "array", items: { type: "string" } },
      notes: { type: "string" },
      showcaseConsent: { type: "boolean" },
      referredByContactId: { type: "string", description: "PartnerContact.id who referred this org." },
      survivorOrgId: {
        type: "string",
        description: "Required for merge_into: the organization that orgId merges into.",
      },
    },
    required: ["action"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

export async function runManagePartnerOrg(
  callerId: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  if (!(await isCore(callerId))) {
    throw new McpForbiddenError("Only Core members can manage partner organizations");
  }

  const action = input.action as string;

  requireForAction(action, input, {
    create: ["name"],
    update: ["orgId"],
    merge_into: ["orgId", "survivorOrgId"],
    delete: ["orgId"],
  });

  // ── create ────────────────────────────────────────────────────────────────
  if (action === "create") {
    const name = (input.name as string).trim();
    if (!name) throw new McpInvalidError("name cannot be empty");

    const isIndividual = (input.isIndividual as boolean | undefined) ?? false;

    // An individual partner is a person: create their contact + membership +
    // primary contact up front (matches the web form and the promotion path)
    // so the org is never an empty husk.
    if (isIndividual) {
      const email = normalizeEmail((input.email as string | undefined) ?? "");
      if (!email.includes("@")) {
        throw new McpInvalidError("email is required for an individual partner");
      }
      const identity = await classifyPartnerEmail(email);
      if (identity.kind === "member-conflict") {
        throw new McpInvalidError(
          "That email belongs to a DALI member or Dartmouth account; partners use a separate work email",
        );
      }
      const org = await createPartnerOrg(
        { name, isIndividual: true, contact: { email, name }, via: "mcp" },
        { actorUserId: callerId },
      );
      return { id: org.id, name: org.name };
    }

    const org = await createPartnerOrg(
      {
        name,
        website: (input.website as string | undefined)?.trim() || null,
        isIndividual: false,
        via: "mcp",
      },
      { actorUserId: callerId },
    );
    return { id: org.id, name: org.name };
  }

  // ── update ────────────────────────────────────────────────────────────────
  if (action === "update") {
    const orgId = input.orgId as string;
    const stored = await prisma.partnerOrg.findUnique({
      where: { id: orgId },
      select: {
        id: true,
        name: true,
        website: true,
        logoUrl: true,
        isIndividual: true,
        primaryContactId: true,
        type: true,
        address: true,
        legalEntityName: true,
        tags: true,
        notes: true,
        showcaseConsent: true,
        referredByContactId: true,
        memberships: {
          where: { endedAt: null },
          orderBy: { createdAt: "asc" },
          take: 1,
          select: { contact: { select: { email: true } } },
        },
      },
    });
    if (!stored) throw new McpNotFoundError(`Partner organization ${orgId} not found`);

    const typeRaw = input.type as string | null | undefined;
    if (typeRaw && !isPartnerOrgType(typeRaw)) {
      throw new McpInvalidError("type must be a valid PartnerOrgType");
    }
    const pick = <T,>(key: string, fallback: T): T => (input[key] === undefined ? fallback : (input[key] as T));
    const textOrNull = (key: string, fallback: string | null) => pick<string | null>(key, fallback)?.trim() || null;

    const result = await saveOrgDetails(
      stored,
      {
        name: pick<string | null>("name", stored.name) ?? "",
        isIndividual: pick("isIndividual", stored.isIndividual),
        email: pick<string | null>("email", stored.memberships[0]?.contact.email ?? "") ?? "",
        website: textOrNull("website", stored.website),
        logoUrl: textOrNull("logoUrl", stored.logoUrl),
        primaryContactId: pick<string | null>("primaryContactId", stored.primaryContactId) || null,
        type: typeRaw === undefined ? stored.type : isPartnerOrgType(typeRaw) ? typeRaw : null,
        address: textOrNull("address", stored.address),
        legalEntityName: textOrNull("legalEntityName", stored.legalEntityName),
        tags: pick<string[] | null>("tags", stored.tags) ?? [],
        notes: textOrNull("notes", stored.notes),
        showcaseConsent: pick("showcaseConsent", stored.showcaseConsent),
        referredByContactId: pick<string | null>("referredByContactId", stored.referredByContactId) || null,
      },
      { actorUserId: callerId },
    );
    if ("error" in result) throw new McpInvalidError(result.error);
    return { ok: true };
  }

  // ── merge_into ────────────────────────────────────────────────────────────
  if (action === "merge_into") {
    const orgId = input.orgId as string;
    const survivorOrgId = input.survivorOrgId as string;
    if (survivorOrgId === orgId) {
      throw new McpInvalidError("survivorOrgId must be a different organization");
    }
    const result = await mergePartnerOrgs({ orgId, survivorOrgId }, { actorUserId: callerId });
    if ("error" in result) {
      throw new McpNotFoundError(
        `Partner organization ${result.error === "not-found" ? result.missingOrgId : orgId} not found`,
      );
    }
    return { ok: true, survivorOrgId };
  }

  // ── delete ────────────────────────────────────────────────────────────────
  const orgId = input.orgId as string;
  const result = await deletePartnerOrg(orgId, { actorUserId: callerId });
  if ("error" in result) {
    if (result.error === "not-found") throw new McpNotFoundError(`Partner organization ${orgId} not found`);
    throw new McpInvalidError("Only an empty organization can be deleted");
  }
  return { ok: true };
}
