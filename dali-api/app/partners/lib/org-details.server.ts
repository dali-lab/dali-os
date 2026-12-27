import { prisma } from "~/lib/db.server";
import { withEvents } from "~/lib/events/emit.server";
import type { PartnerOrgType } from "~/generated/prisma/enums";
import { classifyPartnerEmail, normalizeEmail } from "./magic-link.server";
import { logPartnerActivity } from "./partner-activity.server";
import { updatePartnerContact, upsertPartnerContactByEmail } from "./partner-contact-records.server";
import { insertPartnerMembership, updatePartnerOrg, type OrgCtx } from "./partner-org-records.server";

export type OrgDetailsInput = {
  name: string;
  isIndividual: boolean;
  email: string;
  website: string | null;
  logoUrl: string | null;
  primaryContactId: string | null;
  type: PartnerOrgType | null;
  address: string | null;
  legalEntityName: string | null;
  tags: string[];
  notes: string | null;
  showcaseConsent: boolean;
  referredByContactId: string | null;
};

export type OrgDetailsOrg = { id: string; primaryContactId: string | null };

export async function saveOrgDetails(
  org: OrgDetailsOrg,
  input: OrgDetailsInput,
  actor: OrgCtx,
): Promise<{ error: string } | { ok: true }> {
  const name = input.name.trim();
  if (!name) return { error: "A name is required." };

  const { type, address, legalEntityName, tags, notes, showcaseConsent, referredByContactId } = input;
  if (referredByContactId) {
    const referrer = await prisma.partnerContact.findUnique({
      where: { id: referredByContactId },
      select: { id: true },
    });
    if (!referrer) return { error: "Referred-by contact not found." };
  }
  const crmFields = { type, address, legalEntityName, tags, notes, showcaseConsent, referredByContactId };

  if (input.isIndividual) {
    const email = normalizeEmail(input.email);
    if (!email.includes("@")) {
      return { error: "An email is required for an individual partner." };
    }
    const identity = await classifyPartnerEmail(email);
    if (identity.kind === "member-conflict") {
      return {
        error:
          "That address belongs to a DALI member or Dartmouth account. Partners use a separate work email.",
      };
    }
    const membership = await prisma.partnerMembership.findFirst({
      where: { orgId: org.id, endedAt: null },
      orderBy: { createdAt: "asc" },
      select: { id: true, contactId: true },
    });
    const individualFields = { name, isIndividual: true, website: null, logoUrl: null, ...crmFields };
    try {
      await withEvents(async (tx) => {
        if (membership) {
          await updatePartnerContact(membership.contactId, { name, email }, actor, tx);
          await updatePartnerOrg(
            org.id,
            { ...individualFields, primaryContactId: org.primaryContactId ?? membership.id },
            actor,
            tx,
          );
        } else {
          const contact = await upsertPartnerContactByEmail({ email, create: { name }, update: { name } }, actor, tx);
          const created = await insertPartnerMembership(tx, org.id, contact.id, actor);
          await updatePartnerOrg(org.id, { ...individualFields, primaryContactId: created.id }, actor, tx);
        }
      });
    } catch (e) {
      if ((e as { code?: string })?.code === "P2002") {
        return { error: "Another partner already uses that email address." };
      }
      throw e;
    }
    await logPartnerActivity(prisma, { orgId: org.id, actorUserId: actor.actorUserId, type: "OrgUpdated" });
    return { ok: true };
  }

  const { primaryContactId } = input;
  if (primaryContactId) {
    const contact = await prisma.partnerMembership.findFirst({
      where: { id: primaryContactId, orgId: org.id, endedAt: null },
      select: { id: true },
    });
    if (!contact) return { error: "Primary contact must belong to this organization." };
  }
  await updatePartnerOrg(
    org.id,
    {
      name,
      website: input.website?.trim() || null,
      logoUrl: input.logoUrl?.trim() || null,
      isIndividual: false,
      primaryContactId,
      ...crmFields,
    },
    actor,
  );
  await logPartnerActivity(prisma, { orgId: org.id, actorUserId: actor.actorUserId, type: "OrgUpdated" });
  return { ok: true };
}
