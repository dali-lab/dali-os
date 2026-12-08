// MCP tool: manage_partner_org — create, update, merge, or delete a partner
// organization. Scope: mcp:write. Gated to isCore.
//
// Actions:
//   create — create a new PartnerOrg. Requires name. For an individual partner
//            (isIndividual:true) also requires email; it sets up the person's
//            PartnerContact + PartnerMembership + primary contact.
//   update — update org fields (name, website, logoUrl, isIndividual,
//            primaryContactId, type, address, legalEntityName, tags, notes,
//            showcaseConsent, referredByContactId). Requires orgId and name.
//   merge_into — fold orgId into survivorOrgId: memberships, applications,
//            project links, activities, invites, and invoices repoint (de-
//            duping memberships/project links already on the survivor), then
//            orgId is deleted. Requires orgId and survivorOrgId.
//   delete — delete an empty org. Requires orgId. Blocked if any members, project links,
//             applications, or pending invites exist.

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { classifyPartnerEmail, normalizeEmail } from "~/partners/lib/magic-link.server";
import { logPartnerActivity } from "~/partners/lib/partner-activity.server";
import { isPartnerOrgType } from "~/partners/lib/partner-org";
import {
  createPartnerOrg,
  deletePartnerOrg,
  mergePartnerOrgs,
  updatePartnerOrg,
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
    "Create, update, merge, or delete a partner organization. Action 'create' creates a new org (name required; for an individual partner pass isIndividual:true + email, which sets up the person's contact). Action 'update' edits org details including the CRM fields (orgId + name required). Action 'merge_into' folds orgId into survivorOrgId, deduping memberships and project links, then deletes orgId (both ids required). Action 'delete' removes an empty org (orgId required; blocked if members, projects, applications, or pending invites exist). Requires Core access.",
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
    update: ["orgId", "name"],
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
    const org = await prisma.partnerOrg.findUnique({
      where: { id: orgId },
      select: { id: true },
    });
    if (!org) throw new McpNotFoundError(`Partner organization ${orgId} not found`);

    const name = (input.name as string).trim();
    if (!name) throw new McpInvalidError("name cannot be empty");

    const primaryContactId = (input.primaryContactId as string | undefined) || null;
    if (primaryContactId) {
      const contact = await prisma.partnerMembership.findFirst({
        where: { id: primaryContactId, orgId, endedAt: null },
        select: { id: true },
      });
      if (!contact) {
        throw new McpInvalidError("Primary contact must be an active member of this organization");
      }
    }

    const referredByContactId = (input.referredByContactId as string | undefined) || null;
    if (referredByContactId) {
      const referrer = await prisma.partnerContact.findUnique({
        where: { id: referredByContactId },
        select: { id: true },
      });
      if (!referrer) throw new McpInvalidError("referredByContactId does not match a contact");
    }

    const typeRaw = input.type as string | undefined;
    if (typeRaw !== undefined && !isPartnerOrgType(typeRaw)) {
      throw new McpInvalidError("type must be a valid PartnerOrgType");
    }

    await updatePartnerOrg(
      orgId,
      {
        name,
        website: (input.website as string | undefined)?.trim() || null,
        logoUrl: (input.logoUrl as string | undefined)?.trim() || null,
        isIndividual: (input.isIndividual as boolean | undefined) ?? false,
        primaryContactId,
        type: typeRaw ?? null,
        address: (input.address as string | undefined)?.trim() || null,
        legalEntityName: (input.legalEntityName as string | undefined)?.trim() || null,
        tags: (input.tags as string[] | undefined) ?? [],
        notes: (input.notes as string | undefined)?.trim() || null,
        ...(typeof input.showcaseConsent === "boolean" && { showcaseConsent: input.showcaseConsent }),
        referredByContactId,
      },
      { actorUserId: callerId },
    );
    await logPartnerActivity(prisma, {
      orgId,
      actorUserId: callerId,
      type: "OrgUpdated",
    });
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
