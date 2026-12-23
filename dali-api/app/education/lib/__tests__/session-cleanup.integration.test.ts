import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { pairJourney, unpairJourney } from "~/education/lib/journey-link.server";
import { clearEmsCancellationReminder, listEmsCancellationReminders } from "~/education/lib/ems-booking.server";
import { runOfferingAction } from "~/education/lib/offerings.server";
import { discardDraft, saveDraft, type JourneyViewer } from "~/journeys/lib/journeys.server";
import { createJourneyContent, createModule } from "~/journeys/lib/journey-edit";
import type { JourneyContent } from "~/journeys/lib/types";
import { makeOffering, makeUser } from "../../../../integration/factories-misc";

async function setup() {
  const user = await makeUser();
  const offering = await makeOffering(user.id);
  await prisma.instructorAssignment.create({
    data: {
      offeringId: offering.id,
      userId: user.id,
      termId: (await prisma.term.create({
        data: { code: "27W", year: 2027, season: "W", sortKey: 20270, startDate: new Date("2027-01-04"), endDate: new Date("2027-03-12") },
      })).id,
    },
  });
  const [first, second] = await Promise.all(
    [1, 2].map((sequence) =>
      prisma.educationSession.create({
        data: {
          offeringId: offering.id,
          sequence,
          datetime: new Date(`2027-01-1${sequence}T21:00:00Z`),
          endsAt: new Date(`2027-01-1${sequence}T22:00:00Z`),
          inviteEventId: `ev${sequence}`,
        },
      }),
    ),
  );
  return { user, offering, first, second };
}

async function makeJourney(userId: string) {
  const base = createJourneyContent();
  const extra = createModule(base, null);
  const draft: JourneyContent = { ...base, modules: [...base.modules, extra] };
  const domain = await prisma.domain.create({ data: { code: `D${Math.random()}`, name: `Web ${Math.random()}`, displayName: "Web" } });
  const journey = await prisma.onboardingJourney.create({
    data: {
      domainId: domain.id,
      createdById: userId,
      draft: JSON.parse(JSON.stringify(draft)),
      collaborators: { create: { userId, role: "Owner" } },
    },
  });
  return { journey, draft, kept: draft.modules[0].id, removed: extra.id };
}

const linksOf = async (id: string) =>
  (await prisma.educationSession.findUniqueOrThrow({ where: { id } })).journeyModuleIds;

const del = (offeringId: string, sessionId: string, userId: string) => {
  const form = new FormData();
  for (const [k, v] of Object.entries({ intent: "delete-session", offeringId, sessionId })) form.set(k, v);
  return runOfferingAction(form, userId);
};

describe("deleting a session", () => {
  it("cancels its invite, deletes its assignments, frees its materials, and renumbers what's left", async () => {
    const { user, offering, first, second } = await setup();
    const assignment = { title: "Sketch", submissionType: "Text" as const };
    await prisma.educationAssignment.create({ data: { ...assignment, sessionId: first.id } });
    const other = await prisma.educationAssignment.create({ data: { ...assignment, sessionId: second.id } });
    const scope = { workspaceType: "EducationOffering" as const, workspaceId: offering.id, createdById: user.id };
    const page = await prisma.page.create({ data: { ...scope, title: "Slides", sessionId: first.id } });
    const otherPage = await prisma.page.create({ data: { ...scope, title: "Notes", sessionId: second.id } });

    expect(await del(offering.id, first.id, user.id)).toEqual({ ok: true });

    expect(await prisma.educationInviteCancellation.findMany({ select: { eventId: true } })).toEqual([{ eventId: "ev1" }]);
    expect((await prisma.educationAssignment.findMany()).map((a) => a.id)).toEqual([other.id]);
    expect((await prisma.page.findUniqueOrThrow({ where: { id: page.id } })).sessionId).toBeNull();
    expect((await prisma.page.findUniqueOrThrow({ where: { id: otherPage.id } })).sessionId).toBe(second.id);
    const left = await prisma.educationSession.findMany({ where: { offeringId: offering.id } });
    expect(left.map((s) => [s.id, s.sequence])).toEqual([[second.id, 1]]);
    expect((await prisma.educationOffering.findUniqueOrThrow({ where: { id: offering.id } })).startsAt).toEqual(second.datetime);
  });
});

describe("deleting a session with an EMS room", () => {
  const book = (sessionId: string, approvalStatus: "Confirmed" | "Pending" | "Denied") =>
    prisma.emsBooking.create({
      data: { educationSessionId: sessionId, emsReservationId: 77, emsSummaryLink: "/web/x", emsRoomId: 2, roomName: "ECSC B12", approvalStatus },
    });
  const move = (id: string, start: Date) =>
    prisma.educationSession.update({ where: { id }, data: { datetime: start, endsAt: new Date(start.getTime() + 3_600_000) } });
  const future = new Date("2099-01-11T21:00:00Z");

  it("leaves a reminder until it's cleared from the same offering", async () => {
    const { user, offering, first } = await setup();
    await move(first.id, future);
    await book(first.id, "Confirmed");
    expect(await del(offering.id, first.id, user.id)).toEqual({ ok: true });
    expect(await prisma.emsBooking.count()).toBe(0);

    const [reminder, ...rest] = await listEmsCancellationReminders(offering.id);
    expect(rest).toEqual([]);
    expect(reminder).toMatchObject({
      emsReservationId: 77,
      roomName: "ECSC B12",
      sessionTitle: "Session 1",
      datetime: future,
      summaryUrl: "https://dartmouth.emscloudservice.com/web/x",
    });
    expect(await clearEmsCancellationReminder("other", reminder.id)).toBe(false);
    expect(await clearEmsCancellationReminder(offering.id, reminder.id)).toBe(true);
    expect(await listEmsCancellationReminders(offering.id)).toEqual([]);
  });

  it("leaves none for a denied room, a past session, or no booking", async () => {
    const { user, offering, first, second } = await setup();
    const third = await prisma.educationSession.create({
      data: { offeringId: offering.id, sequence: 3, datetime: future, endsAt: new Date("2099-01-11T22:00:00Z") },
    });
    await move(first.id, future);
    await book(first.id, "Denied");
    await move(second.id, new Date("2020-01-01T21:00:00Z"));
    await book(second.id, "Confirmed");
    for (const id of [first.id, second.id, third.id]) expect(await del(offering.id, id, user.id)).toEqual({ ok: true });
    expect(await listEmsCancellationReminders(offering.id)).toEqual([]);
  });
});

describe("session links to journey modules", () => {
  it("go when the module is deleted from the journey", async () => {
    const { user, offering, first } = await setup();
    const { journey, draft, kept, removed } = await makeJourney(user.id);
    await pairJourney(offering.id, journey.id, user.id);
    await prisma.educationSession.update({ where: { id: first.id }, data: { journeyModuleIds: [removed, kept] } });

    const viewer: JourneyViewer = { id: user.id, isCore: false, isInstructor: true, leadDomainIds: [] };
    const next = { ...draft, modules: draft.modules.filter((m) => m.id !== removed) };
    expect(await saveDraft(viewer, journey.id, next, journey.updatedAt.toISOString())).toMatchObject({ ok: true });
    expect(await linksOf(first.id)).toEqual([kept]);
  });

  it("go when the journey is deleted, which also unpairs it", async () => {
    const { user, offering, first } = await setup();
    const { journey, kept } = await makeJourney(user.id);
    await pairJourney(offering.id, journey.id, user.id);
    await prisma.educationSession.update({ where: { id: first.id }, data: { journeyModuleIds: [kept] } });

    const viewer: JourneyViewer = { id: user.id, isCore: false, isInstructor: true, leadDomainIds: [] };
    expect(await discardDraft(viewer, journey.id)).toEqual({ ok: true, deleted: true });
    expect(await linksOf(first.id)).toEqual([]);
    expect((await prisma.educationOffering.findUniqueOrThrow({ where: { id: offering.id } })).journeyId).toBeNull();
  });

  it("go when the journey is unpaired or swapped for another", async () => {
    const { user, offering, first } = await setup();
    const a = await makeJourney(user.id);
    const b = await makeJourney(user.id);
    await pairJourney(offering.id, a.journey.id, user.id);
    await prisma.educationSession.update({ where: { id: first.id }, data: { journeyModuleIds: [a.kept] } });
    await pairJourney(offering.id, b.journey.id, user.id);
    expect(await linksOf(first.id)).toEqual([]);

    await prisma.educationSession.update({ where: { id: first.id }, data: { journeyModuleIds: [b.kept] } });
    await unpairJourney(offering.id, user.id);
    expect(await linksOf(first.id)).toEqual([]);
  });
});
