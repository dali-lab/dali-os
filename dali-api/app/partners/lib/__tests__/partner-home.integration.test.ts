import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { partnerApplicationsWhere } from "../partner-access";

async function contact(name: string, email: string) {
  return prisma.partnerContact.create({ data: { name, email } });
}

async function application(title: string, applicantContactId: string, partnerOrgId: string | null = null) {
  return prisma.partnerApplication.create({ data: { title, applicantContactId, partnerOrgId } });
}

async function visibleTitles(contactId: string, orgIds: string[]) {
  const rows = await prisma.partnerApplication.findMany({
    where: partnerApplicationsWhere(contactId, orgIds),
    select: { title: true },
    orderBy: { title: "asc" },
  });
  return rows.map((r) => r.title);
}

describe("partner application visibility", () => {
  it("shows own, same-org and active co-member applications, and nothing else", async () => {
    const viewer = await contact("Viewer", "viewer@example.org");
    const mate = await contact("Mate", "mate@example.org");
    const alum = await contact("Alum", "alum@example.org");
    const stranger = await contact("Stranger", "stranger@example.org");
    const org = await prisma.partnerOrg.create({ data: { name: "Acme" } });
    const otherOrg = await prisma.partnerOrg.create({ data: { name: "Other" } });
    await prisma.partnerMembership.create({ data: { contactId: viewer.id, orgId: org.id } });
    await prisma.partnerMembership.create({ data: { contactId: mate.id, orgId: org.id } });
    await prisma.partnerMembership.create({ data: { contactId: alum.id, orgId: org.id, endedAt: new Date("2026-01-01") } });
    await prisma.partnerMembership.create({ data: { contactId: stranger.id, orgId: otherOrg.id } });

    await application("own", viewer.id);
    await application("mate pitch", mate.id);
    await application("filed under org", stranger.id, org.id);
    await application("ended member pitch", alum.id);
    await application("other org pitch", stranger.id, otherOrg.id);

    expect(await visibleTitles(viewer.id, [org.id])).toEqual(["filed under org", "mate pitch", "own"]);
  });

  it("gives a pitcher with no org only their own applications", async () => {
    const solo = await contact("Solo", "solo@example.org");
    const other = await contact("Other", "other@example.org");
    await application("solo pitch", solo.id);
    await application("other pitch", other.id);
    expect(await visibleTitles(solo.id, [])).toEqual(["solo pitch"]);
  });
});
