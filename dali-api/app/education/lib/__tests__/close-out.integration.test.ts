import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { closeOutOffering, reopenOffering } from "~/education/lib/certificates.server";
import { runOfferingAction } from "~/education/lib/offerings.server";
import { makeOffering, makeUser } from "../../../../integration/factories-misc";

const makeTerm = () =>
  prisma.term.create({
    data: { code: "26F", year: 2026, season: "F", sortKey: 20263, startDate: new Date("2026-08-20"), endDate: new Date("2026-12-10") },
  });
const teach = (userId: string, offeringId: string, termId: string) => prisma.instructorAssignment.create({ data: { userId, offeringId, termId } });
const creditsOf = (userId: string) => prisma.cECredit.count({ where: { userId } });

describe("teaching credit on close-out", () => {
  it("is given once however often a course is reopened and closed", async () => {
    const [ada, bo] = [await makeUser(), await makeUser()];
    const term = await makeTerm();
    const offering = await makeOffering(ada.id);
    const args = { offeringId: offering.id, actorId: ada.id };
    await teach(ada.id, offering.id, term.id);
    await closeOutOffering(args);
    expect(await creditsOf(ada.id)).toBe(1);

    await reopenOffering(args);
    await teach(bo.id, offering.id, term.id);
    await closeOutOffering(args);
    expect([await creditsOf(ada.id), await creditsOf(bo.id)]).toEqual([1, 1]);
    expect(await prisma.event.count({ where: { type: "education.cecredit.earned" } })).toBe(2);
  });

  it("is given for each of two courses with the same title in one term", async () => {
    const ada = await makeUser();
    const term = await makeTerm();
    const [first, second] = [await makeOffering(ada.id), await makeOffering(ada.id)];
    for (const o of [first, second]) await teach(ada.id, o.id, term.id);
    await closeOutOffering({ offeringId: first.id, actorId: ada.id });
    await reopenOffering({ offeringId: first.id, actorId: ada.id });
    await closeOutOffering({ offeringId: second.id, actorId: ada.id });
    expect(await creditsOf(ada.id)).toBe(2);
    await closeOutOffering({ offeringId: first.id, actorId: ada.id });
    expect(await creditsOf(ada.id)).toBe(2);
  });
});

describe("deleting a draft", () => {
  const setup = async () => {
    const core = await makeUser();
    await prisma.adminMembership.create({ data: { userId: core.id } });
    const offering = await makeOffering(core.id);
    await prisma.educationOffering.update({ where: { id: offering.id }, data: { status: "Draft" } });
    const form = new FormData();
    form.set("intent", "delete-offering");
    form.set("offeringId", offering.id);
    return { core, offering, remove: () => runOfferingAction(form, core.id) };
  };
  const left = (id: string) => prisma.educationOffering.count({ where: { id } });

  it("is refused while it has a sign-up, even a withdrawn one", async () => {
    const { offering, remove } = await setup();
    const student = await makeUser();
    await prisma.educationApplication.create({ data: { offeringId: offering.id, applicantUserId: student.id, status: "Withdrawn" } });
    expect(await remove()).toEqual({ error: expect.stringContaining("can't be deleted"), status: 400 });
    expect(await left(offering.id)).toBe(1);
  });

  it("is refused while it has an announcement", async () => {
    const { core, offering, remove } = await setup();
    await prisma.educationAnnouncement.create({ data: { offeringId: offering.id, authorId: core.id, body: "Hi" } });
    expect(await remove()).toMatchObject({ status: 400 });
    expect(await left(offering.id)).toBe(1);
  });

  it("goes through when nobody has used it", async () => {
    const { offering, remove } = await setup();
    expect(await remove()).toEqual({ ok: true });
    expect(await left(offering.id)).toBe(0);
  });
});
