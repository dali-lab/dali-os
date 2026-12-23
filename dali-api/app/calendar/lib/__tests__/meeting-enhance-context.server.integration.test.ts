import { beforeEach, describe, expect, it } from "vitest";
import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { knownTermsForPrompt, projectForRecording, resolveKnownTerms } from "~/calendar/lib/meeting-known-terms.server";
import { resolveMeetingEnhanceContext } from "~/calendar/lib/meeting-notes-enhance.server";
import { makeMeeting, makeUser } from "../../../../integration/factories-misc";

const day = (d: string) => new Date(`${d}T17:00:00Z`);

async function makeTerm(code: string, season: "F" | "W", sortKey: number, start: string, end: string) {
  return prisma.term.create({
    data: { code, season, year: Number(start.slice(0, 4)), sortKey, startDate: day(start), endDate: day(end) },
  });
}

let author: { id: string };
let project: { id: string };
let domain: { id: string };
let fall: { id: string };
let winter: { id: string };

async function staff(userId: string, termId: string) {
  await prisma.projectAssignment.create({
    data: { userId, termId, projectId: project.id, domainId: domain.id, level: "P1" },
  });
}

async function makePage(title: string, content: string | null, over: Partial<Prisma.PageUncheckedCreateInput> = {}) {
  return prisma.page.create({
    data: {
      workspaceType: "Project",
      workspaceId: project.id,
      title,
      createdById: author.id,
      ...(content === null ? {} : { searchIndex: { create: { content, sourceUpdatedAt: new Date() } } }),
      ...over,
    },
  });
}

beforeEach(async () => {
  author = await makeUser({ firstName: "Alex", lastName: "Author" });
  project = await prisma.project.create({
    data: { name: "Lanternfish", description: "Milo is a study companion." },
  });
  domain = await prisma.domain.create({ data: { name: "Fullstack", code: "Fullstack", displayName: "Fullstack Dev" } });
  fall = await makeTerm("26F", "F", 264, "2026-09-14", "2026-11-25");
  winter = await makeTerm("27W", "W", 271, "2027-01-04", "2027-03-12");
});

describe("resolveMeetingEnhanceContext", () => {
  const recordingOn = async (createdAt: Date, over: Record<string, unknown> = {}) => {
    const note = await makePage("Note", null);
    return {
      documentName: `doc:${note.id}:body`,
      userId: author.id,
      scheduledMeetingId: null,
      occurrenceStart: null,
      createdAt,
      ...over,
    } as never;
  };

  it("uses the note's project when no meeting is linked", async () => {
    const tobias = await makeUser({ firstName: "Tobias", lastName: "Reed" });
    await staff(tobias.id, fall.id);
    const ctx = await resolveMeetingEnhanceContext(await recordingOn(day("2026-10-10")));
    expect(ctx.projectId).toBe(project.id);
    expect(ctx.roster).toEqual([{ userId: tobias.id, name: "Tobias Reed" }]);
    expect(ctx.occurrenceDate).toBe("2026-10-10");
  });

  it("lists both terms' teams during a break, and only the meeting's term otherwise", async () => {
    const katharine = await makeUser({ firstName: "Katharine", lastName: "Lowe" });
    const nadia = await makeUser({ firstName: "Nadia", lastName: "Brooks" });
    await staff(katharine.id, fall.id);
    await staff(nadia.id, winter.id);
    const namesOn = async (d: string) =>
      (await resolveMeetingEnhanceContext(await recordingOn(day(d)))).roster.map((r) => r.name).sort();
    expect(await namesOn("2026-12-22")).toEqual(["Katharine Lowe", "Nadia Brooks"]);
    expect(await namesOn("2026-10-10")).toEqual(["Katharine Lowe"]);
    expect(await namesOn("2027-02-01")).toEqual(["Nadia Brooks"]);
  });

  it("adds the PI, marked only when nothing else puts them on the roster", async () => {
    const pi = await makeUser({ firstName: "Grace", lastName: "Hopper" });
    const staffedPi = await makeUser({ firstName: "Katharine", lastName: "Lowe" });
    await staff(staffedPi.id, winter.id);
    await prisma.projectTerm.createMany({
      data: [
        { projectId: project.id, termId: fall.id, piUserId: pi.id },
        { projectId: project.id, termId: winter.id, piUserId: staffedPi.id },
      ],
    });
    const ctx = await resolveMeetingEnhanceContext(await recordingOn(day("2026-12-22")));
    expect(ctx.roster.map((r) => r.name).sort()).toEqual(["Grace Hopper", "Katharine Lowe"]);
    expect([...ctx.piUserIds]).toEqual([pi.id]);
  });

  it("prefers the linked meeting's project and date over the note's", async () => {
    const other = await prisma.project.create({ data: { name: "Other" } });
    const meeting = await makeMeeting(author.id);
    await prisma.scheduledMeeting.update({
      where: { id: meeting.id },
      data: { scopeType: "Project", scopeId: other.id, selectedAt: day("2026-10-05") },
    });
    const ctx = await resolveMeetingEnhanceContext(
      await recordingOn(day("2026-12-22"), { scheduledMeetingId: meeting.id }),
    );
    expect(ctx.projectId).toBe(other.id);
    expect(ctx.occurrenceDate).toBe("2026-10-05");
    expect(ctx.roster).toEqual([{ userId: author.id, name: "Alex Author" }]);
  });
});

describe("projectForRecording", () => {
  it("is null for a lab page, a missing page and other rooms", async () => {
    const lab = await makePage("Lab doc", null, { workspaceType: "Lab", workspaceId: null });
    expect(await projectForRecording(`doc:${lab.id}:body`)).toBeNull();
    expect(await projectForRecording("doc:gone:body")).toBeNull();
    expect(await projectForRecording("interview:iv1:notes")).toBeNull();
  });
});

describe("resolveKnownTerms", () => {
  it("offers only lab terms without a project", async () => {
    const known = await resolveKnownTerms(null, []);
    expect(known).toMatchObject({ project: null, partners: [], features: [], docTerms: [] });
    expect(known.labTerms).toContain("DALI");
  });

  it("works for a new project with no documents", async () => {
    const known = await resolveKnownTerms(project.id, []);
    expect(known.docTerms).toEqual([]);
    expect(knownTermsForPrompt(known)).toContain("Project: Lanternfish. Milo is a study companion.");
  });

  it("lists current partner contacts by name, never by email", async () => {
    const org = await prisma.partnerOrg.create({ data: { name: "Harbor Trust" } });
    await prisma.projectPartner.create({ data: { projectId: project.id, partnerOrgId: org.id } });
    for (const [name, endedAt] of [["Marcus Webb", null], ["Past Contact", new Date()]] as const) {
      const contact = await prisma.partnerContact.create({
        data: { name, email: `${name.split(" ")[0]!.toLowerCase()}@example.edu` },
      });
      await prisma.partnerMembership.create({ data: { contactId: contact.id, orgId: org.id, endedAt } });
    }
    const known = await resolveKnownTerms(project.id, []);
    expect(known.partners).toEqual(["Marcus Webb", "Harbor Trust"]);
    expect(knownTermsForPrompt(known)).not.toContain("@");
  });

  it("lists epics and stories that aren't archived", async () => {
    await prisma.epic.create({
      data: { projectId: project.id, title: "Map view", stories: { create: [{ title: "Offline maps" }, { title: "Old", archivedAt: new Date() }] } },
    });
    await prisma.epic.create({ data: { projectId: project.id, title: "Dropped", archivedAt: new Date() } });
    expect((await resolveKnownTerms(project.id, [])).features).toEqual(["Map view", "Offline maps"]);
  });

  it("learns words the project's documents share, without repeating the roster", async () => {
    await makePage("Handoff", "Otis and Tobias built Lanternbase");
    await makePage("Onboarding", "Lanternbase is run by Otis with Tobias");
    expect((await resolveKnownTerms(project.id, ["Tobias Reed"])).docTerms).toEqual(["Lanternbase", "Otis"]);
  });

  it("never learns from recorded notes, restricted folders, archived pages or other projects", async () => {
    const other = await prisma.project.create({ data: { name: "Other" } });
    const folder = await makePage("Private", null, { kind: "Folder", scopeKind: "Private" });
    const nested = await makePage("Nested", null, { kind: "Folder", parentPageId: folder.id });
    await makePage("Secret 1", "Restricted Lanternbase", { parentPageId: nested.id });
    await makePage("Secret 2", "Restricted Lanternbase", { scopeKind: "Private" });
    await makePage("Archived 1", "Archived Lanternbase", { archivedAt: new Date() });
    await makePage("Archived 2", "Archived Lanternbase", { archivedAt: new Date() });
    await makePage("Elsewhere 1", "Elsewhere Lanternbase", { workspaceId: other.id });
    await makePage("Elsewhere 2", "Elsewhere Lanternbase", { workspaceId: other.id });
    for (const title of ["Recorded 1", "Recorded 2"]) {
      const page = await makePage(title, "Dolly and Katherine met");
      await prisma.meetingRecording.create({ data: { userId: author.id, documentName: `doc:${page.id}:body` } });
    }
    await makePage("Purged 1", "[00:04] Speaker 2: the Dolly students");
    await makePage("Purged 2", "[00:09] Speaker 4: the Dolly devs");
    await makePage("Open", "Lanternbase and Dolly");
    expect((await resolveKnownTerms(project.id, [])).docTerms).toEqual([]);
  });
});
