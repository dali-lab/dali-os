import { afterAll, beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { Prisma } from "~/generated/prisma/client";
import { BLOCKNOTE_FRAGMENT, blocksToFragment, type DocBlock } from "~/collab/blocknote-server";
import { pageDocName } from "~/collab/roomName";
import { prisma } from "~/lib/db.server";
import { __setSlackClientForTests } from "~/slack/lib/slack-client";
import { loadLinkCard, loadLinkDetails } from "../items.server";
import { makeMeeting, makeUser } from "../../../../integration/factories-misc";

const ORIGIN = "https://os.example.edu";
let owner: { id: string };
let member: { id: string };
let outsider: { id: string };
let project: { id: string };

const makePage = (over: Partial<Prisma.PageUncheckedCreateInput> = {}) =>
  prisma.page.create({
    data: { workspaceType: "Project", workspaceId: project.id, title: "Winter scope", createdById: owner.id, ...over },
  });

const block = (type: string, text: string): DocBlock =>
  ({ id: text, type, props: {}, content: [{ type: "text", text, styles: {} }], children: [] }) as never;

async function write(pageId: string, blocks: DocBlock[]) {
  const doc = new Y.Doc();
  blocksToFragment(blocks, doc.getXmlFragment(BLOCKNOTE_FRAGMENT));
  await prisma.collabDocument.create({
    data: { name: pageDocName(pageId), state: Buffer.from(Y.encodeStateAsUpdate(doc)) },
  });
}

const cardFor = (kind: "document" | "project", id: string, poster = member) => loadLinkCard({ kind, id }, poster.id, "C1", ORIGIN);
const meetingTarget = (id: string) => ({ kind: "meeting" as const, id, occurrence: null });

const CHANNELS: Record<string, string> = { CCORE: "core", CLIKE: "core-dali-os" };
afterAll(() => __setSlackClientForTests(null));

beforeEach(async () => {
  __setSlackClientForTests({
    conversations: {
      info: async ({ channel }: { channel: string }) => {
        if (!CHANNELS[channel]) throw new Error("channel_not_found");
        return { channel: { name: CHANNELS[channel] } };
      },
    },
  } as never);
  [owner, member, outsider] = await Promise.all([makeUser({ lastName: "Owner" }), makeUser(), makeUser()]);
  await prisma.dALIMember.createMany({ data: [{ userId: owner.id }, { userId: member.id }] });
  project = await prisma.project.create({ data: { name: "Lanternfish", description: "A study companion." } });
});

describe("documents", () => {
  it("gives a project note a card with its title, meeting date and project, and nothing from its text", async () => {
    const at = new Date("2026-12-22T17:00:00Z");
    const page = await makePage({ meetingOccurrenceStart: at });
    await write(page.id, [block("paragraph", "Widgets ship first.")]);
    expect(await cardFor("document", page.id)).toEqual({
      title: "Winter scope",
      date: { label: "Meeting", at },
      project: "Lanternfish",
      imageUrl: null,
    });
  });

  it("gives a lab document one, following the folder it inherits from", async () => {
    const open = await makePage({ workspaceType: "Lab", workspaceId: null, kind: "Folder", linkAccess: "LabMembers" });
    const closed = await makePage({ workspaceType: "Lab", workspaceId: null, kind: "Folder", linkAccess: "Restricted" });
    const inside = (parentPageId: string) =>
      makePage({ workspaceType: "Lab", workspaceId: null, parentPageId, linkAccess: "Inherit" });
    expect(await cardFor("document", (await inside(open.id)).id)).toMatchObject({ title: "Winter scope" });
    expect(await cardFor("document", (await inside(closed.id)).id)).toBeNull();
  });

  it("gives none to a private one, even when its owner posts it", async () => {
    const rows = await Promise.all([
      makePage({ workspaceType: "Lab", workspaceId: null, linkAccess: "Restricted" }),
      makePage({ workspaceType: "Member", workspaceId: owner.id }),
      makePage({ workspaceType: "Core", workspaceId: null }),
      makePage({ archivedAt: new Date() }),
      makePage({ kind: "Form" }),
    ]);
    for (const page of rows) expect(await cardFor("document", page.id, owner)).toBeNull();
  });

  it("gives none inside a folder limited to some people", async () => {
    const folder = await makePage({ kind: "Folder", scopeKind: "Private" });
    const page = await makePage({ parentPageId: folder.id });
    expect(await cardFor("document", page.id, owner)).toBeNull();
  });

  it("gives none when the poster can't open it", async () => {
    expect(await cardFor("document", (await makePage()).id, outsider)).toBeNull();
  });

  it("adds the picture only for a document that is already public", async () => {
    const page = await makePage({ workspaceType: "Lab", workspaceId: null, linkAccess: "Public" });
    await write(page.id, [block("paragraph", "Hello.")]);
    expect((await cardFor("document", page.id))?.imageUrl).toMatch(
      new RegExp(`^${ORIGIN}/documents/${page.id}/preview\\.png\\?v=`),
    );
  });

  it("fills the panel with the summary, decisions and tasks for someone who can open it", async () => {
    const page = await makePage();
    await write(page.id, [
      block("paragraph", "Widgets ship first."),
      block("heading", "Decisions"),
      block("bulletListItem", "Drop search"),
      block("heading", "Next"),
      block("bulletListItem", "Not a decision"),
    ]);
    const rec = await prisma.meetingRecording.create({ data: { userId: owner.id, documentName: pageDocName(page.id) } });
    const task = { projectId: project.id, createdById: owner.id };
    const core = await prisma.project.create({ data: { name: "Core", kind: "CoreBoard" } });
    await prisma.task.createMany({
      data: [
        { ...task, title: "Write spec", sourceRecordingId: rec.id },
        { ...task, title: "Unrelated" },
        { ...task, projectId: core.id, title: "Core only", sourceRecordingId: rec.id },
      ],
    });
    const loaded = await loadLinkDetails({ kind: "document", id: page.id }, member.id, ORIGIN);
    expect(loaded?.details).toMatchObject({
      summary: "Widgets ship first.",
      decisions: ["Drop search"],
      tasks: ["Write spec"],
    });
  });

  it("checks the person who clicked, not the document's audience", async () => {
    const page = await makePage({ workspaceType: "Member", workspaceId: owner.id });
    const target = { kind: "document" as const, id: page.id };
    expect(await loadLinkDetails(target, owner.id, ORIGIN)).not.toBeNull();
    expect(await loadLinkDetails(target, member.id, ORIGIN)).toBeNull();
  });
});

describe("meetings", () => {
  it("gives a lab-wide meeting a card, but not a Core, invite-only or cancelled one", async () => {
    const make = async (data: Prisma.ScheduledMeetingUncheckedUpdateInput) =>
      prisma.scheduledMeeting.update({ where: { id: (await makeMeeting(owner.id)).id }, data });
    const at = new Date("2026-12-22T17:00:00Z");
    const labWide = await make({ selectedAt: at });
    expect(await loadLinkCard(meetingTarget(labWide.id), member.id, "C1", ORIGIN)).toEqual({
      title: "Lab night",
      date: { label: "When", at },
      project: undefined,
    });
    for (const data of [
      { isCoreMeeting: true },
      { scopeType: "UserList" as const, participantUserIds: [member.id] },
      { status: "Cancelled" as const },
    ]) {
      expect(await loadLinkCard(meetingTarget((await make(data)).id), owner.id, "C1", ORIGIN)).toBeNull();
    }
  });

  it("gives a project meeting a card only in that project's own channel", async () => {
    await prisma.project.update({ where: { id: project.id }, data: { slackChannelId: "CTEAM" } });
    await prisma.project.create({ data: { name: "Other", slackChannelId: "COTHER" } });
    const { id } = await makeMeeting(owner.id);
    const set = (data: Prisma.ScheduledMeetingUncheckedUpdateInput) =>
      prisma.scheduledMeeting.update({ where: { id }, data });
    await set({ scopeType: "UserList", projectId: project.id });
    const post = (channel: string, poster = owner) => loadLinkCard(meetingTarget(id), poster.id, channel, ORIGIN);

    expect(await post("CTEAM")).toMatchObject({ title: "Lab night", project: "Lanternfish" });
    expect(await post("COTHER")).toBeNull();
    expect(await post("C1")).toBeNull();
    expect(await post("CTEAM", member)).toBeNull();
    await set({ isCoreMeeting: true });
    expect(await post("CTEAM")).not.toBeNull();
  });

  it("shows a meeting's notes in the panel only to people who can open the note", async () => {
    const at = new Date("2026-12-22T17:00:00Z");
    const meeting = await makeMeeting(owner.id);
    await prisma.scheduledMeeting.update({ where: { id: meeting.id }, data: { selectedAt: at, location: "Room 1" } });
    const note = await makePage({
      workspaceType: "Member",
      workspaceId: owner.id,
      meetingNoteId: meeting.id,
      meetingOccurrenceStart: at,
    });
    await write(note.id, [block("paragraph", "Private recap.")]);
    const load = (userId: string) => loadLinkDetails(meetingTarget(meeting.id), userId, ORIGIN);
    expect((await load(owner.id))?.details.summary).toBe("Private recap.");
    const forMember = await load(member.id);
    expect(forMember?.details.facts).toContainEqual({ label: "Location", value: "Room 1" });
    expect(forMember?.details.summary).toBeUndefined();
    expect(await load(outsider.id)).toBeNull();
  });
});

describe("Core meetings", () => {
  const at = new Date("2026-12-22T17:00:00Z");

  it("give the meeting and its notes a card only in the core channel", async () => {
    const { id } = await makeMeeting(owner.id);
    await prisma.scheduledMeeting.update({ where: { id }, data: { isCoreMeeting: true, scopeType: "UserList" } });
    await prisma.adminMembership.create({ data: { userId: owner.id } });
    const core = { workspaceType: "Core" as const, workspaceId: null };
    const note = await makePage({ ...core, meetingOccurrenceStart: at });
    const folder = await makePage({ ...core, kind: "Folder", scopeKind: "Private" });
    const limited = await makePage({ ...core, meetingOccurrenceStart: at, parentPageId: folder.id });
    const plain = await makePage(core);

    const post = (target: Parameters<typeof loadLinkCard>[0], channel: string, poster = owner) =>
      loadLinkCard(target, poster.id, channel, ORIGIN);
    const doc = (page: { id: string }) => ({ kind: "document" as const, id: page.id });

    for (const target of [meetingTarget(id), doc(note)]) {
      expect(await post(target, "CCORE")).not.toBeNull();
      expect(await post(target, "CLIKE")).toBeNull();
      expect(await post(target, "CUNKNOWN")).toBeNull();
      expect(await post(target, "CCORE", member)).toBeNull();
    }
    expect(await post(doc(limited), "CCORE")).toBeNull();
    expect(await post(doc(plain), "CCORE")).toBeNull();
  });
});

describe("projects and tasks", () => {
  it("gives standard boards cards and hides Core, education and outreach boards", async () => {
    const taskOn = (projectId: string) =>
      prisma.task.create({ data: { projectId, title: "Write spec", createdById: owner.id } });
    expect(await cardFor("project", project.id)).toEqual({ title: "Lanternfish" });
    const task = await taskOn(project.id);
    const target = { kind: "task" as const, id: task.id, projectId: project.id };
    expect(await loadLinkCard(target, member.id, "C1", ORIGIN)).toMatchObject({ title: "Write spec", project: "Lanternfish" });
    expect(await loadLinkCard(target, outsider.id, "C1", ORIGIN)).toBeNull();

    for (const kind of ["CoreBoard", "EducationBoard", "AlumniOutreach"] as const) {
      const board = await prisma.project.create({ data: { name: kind, kind } });
      const hidden = await taskOn(board.id);
      expect(await cardFor("project", board.id)).toBeNull();
      // The posted URL can name any project; the task's own board decides.
      expect(await loadLinkCard({ ...target, id: hidden.id }, member.id, "C1", ORIGIN)).toBeNull();
      expect(await loadLinkDetails({ ...target, id: hidden.id }, member.id, ORIGIN)).toBeNull();
    }
  });

  it("gives no card to an item that is gone", async () => {
    expect(await cardFor("project", "nope")).toBeNull();
    expect(await cardFor("document", "nope")).toBeNull();
  });
});
