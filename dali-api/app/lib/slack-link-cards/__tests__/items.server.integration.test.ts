import { beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { Prisma } from "~/generated/prisma/client";
import { BLOCKNOTE_FRAGMENT, blocksToFragment, type DocBlock } from "~/collab/blocknote-server";
import { pageDocName } from "~/collab/roomName";
import { prisma } from "~/lib/db.server";
import { createNotebookTab } from "~/lib/pages.server";
import { loader as imageLoader } from "~/routes/documents.$pageId.preview-image";
import { loadLinkCard } from "../items.server";
import type { LinkTarget } from "../link-target";
import { makeMeeting, makeUser } from "../../../../integration/factories-misc";

const render = vi.hoisted(() => {
  process.env.BETTER_AUTH_SECRET ||= "test-only-secret";
  return vi.fn();
});
vi.mock("~/lib/pdf/render.server", () => ({ renderHtmlToPng: render }));
vi.mock("~/lib/s3.server", async (original) => ({
  ...(await original<typeof import("~/lib/s3.server")>()),
  isS3Configured: () => false,
}));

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

const card = (target: LinkTarget, poster = member, inCoreChannel = false) =>
  loadLinkCard(target, { posterId: poster.id, origin: ORIGIN, inCoreChannel });
const doc = (id: string) => ({ kind: "document" as const, id });
const meetingTarget = (id: string) => ({ kind: "meeting" as const, id, occurrence: null });
const at = new Date("2026-12-22T17:00:00Z");
const lab = { workspaceType: "Lab" as const, workspaceId: null };
const core = { workspaceType: "Core" as const, workspaceId: null };

const fetchImage = async (url: string) => {
  const pageId = /documents\/([^/]+)\//.exec(url)![1];
  return ((await imageLoader({ params: { pageId }, request: new Request(url) } as never)) as Response).status;
};

beforeEach(async () => {
  render.mockReset().mockResolvedValue("data:image/png;base64,cG5n");
  [owner, member, outsider] = await Promise.all([
    makeUser({ firstName: "Grace" }),
    makeUser({ firstName: "Ada" }),
    makeUser({ firstName: "Alan" }),
  ]);
  await prisma.dALIMember.createMany({ data: [{ userId: owner.id }, { userId: member.id }] });
  await prisma.adminMembership.create({ data: { userId: owner.id } });
  project = await prisma.project.create({ data: { name: "Lanternfish", description: "A study companion.\nMore." } });
});

describe("documents", () => {
  it("shows a picture of project meeting notes in any channel", async () => {
    const page = await makePage({ meetingOccurrenceStart: at });
    await write(page.id, [block("paragraph", "Widgets ship first.")]);
    expect(await card(doc(page.id))).toEqual({
      kind: "Meeting notes",
      title: "Winter scope",
      lines: [[{ at, dayOnly: true }, null, "Lanternfish"]],
      imageUrl: expect.stringContaining(`${ORIGIN}/documents/${page.id}/preview.png?`),
    });
  });

  it("shows a picture of Core meeting notes only in Core's channel", async () => {
    const page = await makePage({ ...core, meetingOccurrenceStart: at });
    await write(page.id, [block("paragraph", "Budget talk.")]);
    expect(await card(doc(page.id), owner)).toMatchObject({ title: "Winter scope", imageUrl: null });
    expect(render).not.toHaveBeenCalled();
    expect((await card(doc(page.id), owner, true))?.imageUrl).toContain("/preview.png?");
    expect(await card(doc(page.id), member, true)).toBeNull();
  });

  it("leaves the picture out for empty notes and when it can't be drawn", async () => {
    const empty = await makePage();
    expect(await card(doc(empty.id))).toMatchObject({ kind: "Document", imageUrl: null });
    const page = await makePage();
    await write(page.id, [block("paragraph", "Hello.")]);
    render.mockResolvedValue(null);
    expect((await card(doc(page.id)))?.imageUrl).toBeNull();
  });

  it("gives a lab document a card, following the folder it inherits from", async () => {
    const open = await makePage({ ...lab, kind: "Folder", linkAccess: "LabMembers" });
    const closed = await makePage({ ...lab, kind: "Folder", linkAccess: "Restricted" });
    const inside = (parentPageId: string) => makePage({ ...lab, parentPageId, linkAccess: "Inherit" });
    expect(await card(doc((await inside(open.id)).id))).toMatchObject({ title: "Winter scope" });
    expect(await card(doc((await inside(closed.id)).id))).toBeNull();
  });

  it("gives none to a private one, even when its owner posts it in Core's channel", async () => {
    const folder = await makePage({ kind: "Folder", scopeKind: "Private" });
    const coreFolder = await makePage({ ...core, kind: "Folder", scopeKind: "Private" });
    const board = await prisma.project.create({ data: { name: "Core", kind: "CoreBoard" } });
    const rows = await Promise.all([
      makePage({ ...lab, linkAccess: "Restricted" }),
      makePage({ workspaceType: "Member", workspaceId: owner.id }),
      makePage(core),
      makePage({ archivedAt: new Date() }),
      makePage({ kind: "Form" }),
      makePage({ workspaceId: board.id }),
      makePage({ parentPageId: folder.id }),
      makePage({ ...core, meetingOccurrenceStart: at, parentPageId: coreFolder.id }),
    ]);
    for (const page of rows) expect(await card(doc(page.id), owner, true)).toBeNull();
  });

  it("gives none when the poster can't open it, or it's gone", async () => {
    expect(await card(doc((await makePage()).id), outsider)).toBeNull();
    expect(await card(doc("nope"))).toBeNull();
  });
});

describe("whiteboards, slides and files", () => {
  it("names a project whiteboard and deck, without a picture", async () => {
    for (const [kind, target, label] of [
      ["Whiteboard", "whiteboard", "Whiteboard"],
      ["Slides", "slides", "Slides"],
    ] as const) {
      const page = await makePage({ kind });
      const shown = await card({ kind: target, id: page.id });
      expect(shown).toMatchObject({ kind: label, title: "Winter scope", imageUrl: null });
      expect(shown!.lines[0]).toContain("Lanternfish");
      expect(await card({ kind: target, id: page.id }, outsider)).toBeNull();
      const personal = await makePage({ kind, workspaceType: "Member", workspaceId: owner.id });
      expect(await card({ kind: target, id: personal.id }, owner)).toBeNull();
    }
    expect(render).not.toHaveBeenCalled();
  });

  it("names a file only when the whole lab can open it", async () => {
    const make = (data: Partial<Prisma.ProjectFileUncheckedCreateInput>) =>
      prisma.projectFile.create({ data: { title: "Budget.pdf", ...data } as Prisma.ProjectFileUncheckedCreateInput });
    const limited = await makePage({ kind: "Folder", scopeKind: "Private" });
    const open = await makePage({ kind: "Folder" });
    const board = await prisma.project.create({ data: { name: "Core", kind: "CoreBoard" } });
    for (const data of [{ projectId: project.id }, { projectId: project.id, folderPageId: open.id }]) {
      const file = await make(data);
      expect(await card({ kind: "file", id: file.id })).toEqual({ kind: "File", title: "Budget.pdf", lines: [["Lanternfish"]] });
      expect(await card({ kind: "file", id: file.id }, outsider)).toBeNull();
    }
    expect(await card({ kind: "file", id: (await make({ workspaceType: "Lab" })).id })).toMatchObject({ kind: "File" });
    for (const data of [
      { workspaceType: "Member" as const, workspaceId: owner.id },
      { workspaceType: "Core" as const },
      { projectId: board.id },
      { projectId: project.id, folderPageId: limited.id },
      { projectId: project.id, archivedAt: new Date() },
    ]) {
      expect(await card({ kind: "file", id: (await make(data)).id }, owner, true)).toBeNull();
    }
    expect(await card({ kind: "file", id: "nope" }, owner)).toBeNull();
  });
});

describe("notebooks", () => {
  const earlier = new Date("2025-01-07T17:00:00Z");
  const notebookWith = async (over: Partial<Prisma.PageUncheckedCreateInput>, notes: Array<{ title: string; at: Date }>) => {
    const notebook = await makePage({ kind: "Notebook", title: "Weekly sync", ...over });
    const tabs = [];
    for (const note of notes) {
      const tab = await createNotebookTab({
        notebookId: notebook.id,
        title: note.title,
        createdById: owner.id,
        meetingOccurrenceStart: note.at,
      });
      await write(tab.id, [block("paragraph", "Widgets ship first.")]);
      tabs.push(tab);
    }
    return { notebook, tabs };
  };

  it("shows a note's picture and names the notebook it is in", async () => {
    const { tabs } = await notebookWith({}, [
      { title: "Kickoff", at: earlier },
      { title: "Dec 22, 2026", at },
      { title: "", at },
      { title: "Weekly sync", at },
    ]);
    const [named, ...rest] = await Promise.all(tabs.map((t) => card(doc(t.id))));
    expect(named).toMatchObject({
      kind: "Meeting notes",
      title: "Kickoff",
      lines: [[{ at: earlier, dayOnly: true }, "Weekly sync", "Lanternfish"]],
      imageUrl: expect.stringContaining("/preview.png?"),
    });
    for (const shown of rest) {
      expect(shown).toMatchObject({ title: "Weekly sync", lines: [[{ at, dayOnly: true }, null, "Lanternfish"]] });
    }
    expect(render.mock.calls.filter(([html]) => html.includes("<h1>Weekly sync</h1>"))).toHaveLength(3);
    expect(await fetchImage(rest[0]!.imageUrl!)).toBe(200);
  });

  it("shows the notebook's own link as text, with the note it opens on", async () => {
    const { notebook } = await notebookWith({}, [
      { title: "Kickoff", at: earlier },
      { title: "Far off", at: new Date("2999-01-01T00:00:00Z") },
    ]);
    expect(await card(doc(notebook.id))).toEqual({
      kind: "Notebook",
      title: "Weekly sync",
      lines: [["Lanternfish"], ["Latest note: Kickoff"]],
    });
    const { notebook: empty } = await notebookWith({}, []);
    expect(await card(doc(empty.id))).toMatchObject({ kind: "Notebook", lines: [["Lanternfish"], [null]] });
  });

  it("keeps a Core notebook's note text to Core's channel", async () => {
    const { notebook, tabs } = await notebookWith(core, [{ title: "Core weekly", at: earlier }]);
    expect(await card(doc(notebook.id), owner)).toMatchObject({ kind: "Notebook", title: "Weekly sync" });
    expect((await card(doc(tabs[0].id), owner))?.imageUrl).toBeNull();
    expect((await card(doc(tabs[0].id), owner, true))?.imageUrl).toContain("/preview.png?");
    expect(await card(doc(notebook.id), member)).toBeNull();
    expect(await card(doc((await notebookWith(core, [])).notebook.id), owner)).toBeNull();
  });

  it("gives a restricted notebook, such as a mentor's, and its notes no card", async () => {
    const { notebook, tabs } = await notebookWith({ ...lab, linkAccess: "Restricted" }, [{ title: "Week 1", at: earlier }]);
    for (const id of [notebook.id, tabs[0].id]) expect(await card(doc(id), owner, true)).toBeNull();
  });
});

describe("the picture's address", () => {
  const imageUrlFor = async (over: Partial<Prisma.PageUncheckedCreateInput> = {}) => {
    const page = await makePage({ meetingOccurrenceStart: at, ...over });
    await write(page.id, [block("paragraph", "Widgets ship first.")]);
    return { id: page.id, url: (await card(doc(page.id), owner, true))!.imageUrl! };
  };

  it("opens without signing in, but only exactly as it was given out", async () => {
    const [a, b] = [await imageUrlFor(), await imageUrlFor()];
    expect(await fetchImage(a.url)).toBe(200);
    expect(await fetchImage(a.url.replace(a.id, b.id))).toBe(404);
    expect(await fetchImage(a.url.replace(/v=[^&]+/, "v=other"))).toBe(404);
    expect(await fetchImage(a.url.replace(/s=[^&]+/, "s=guess"))).toBe(404);
    expect(await fetchImage(a.url.replace(/[?].*/, ""))).toBe(404);
  });

  it("stops working when the notes are limited, moved to Core or deleted", async () => {
    for (const data of [{ scopeKind: "Private" as const }, core, { archivedAt: new Date() }]) {
      const { id, url } = await imageUrlFor();
      await prisma.page.update({ where: { id }, data });
      expect(await fetchImage(url)).toBe(404);
    }
  });

  it("keeps serving the picture that was posted after an edit, never the new text", async () => {
    const { id, url } = await imageUrlFor(core);
    await prisma.page.update({ where: { id }, data: { title: "Renamed" } });
    render.mockClear();
    expect(await fetchImage(url)).toBe(200);
    expect(render).not.toHaveBeenCalled();
  });
});

describe("meetings", () => {
  const make = async (data: Prisma.ScheduledMeetingUncheckedUpdateInput = {}) =>
    prisma.scheduledMeeting.update({ where: { id: (await makeMeeting(owner.id)).id }, data: { selectedAt: at, ...data } });

  it("shows when, where, who and what for a project meeting", async () => {
    const room = await prisma.room.create({ data: { name: "Room 1" } });
    const extra = await Promise.all([makeUser({ firstName: "Zed" }), makeUser({ firstName: "Yao" })]);
    const meeting = await make({
      scopeType: "UserList",
      projectId: project.id,
      durationMinutes: 60,
      rooms: { connect: { id: room.id } },
      participantUserIds: [owner.id, member.id, outsider.id, ...extra.map((u) => u.id)],
      description: "Join: https://zoom.example/j/1?pwd=x\nMap scope and search\nMore",
    });
    expect(await card(meetingTarget(meeting.id), owner)).toEqual({
      kind: "Meeting",
      title: "Lab night",
      lines: [
        [{ at, end: new Date("2026-12-22T18:00:00Z") }, "Room 1"],
        ["Lanternfish", "Ada, Alan, Grace and 2 others"],
        ["Map scope and search"],
      ],
      link: null,
    });
    expect(await card(meetingTarget(meeting.id), outsider)).not.toBeNull();
  });

  it("never shows a video call's address", async () => {
    const meeting = await make({
      location: "https://zoom.example/j/1",
      description: "https://zoom.example/j/1",
      meetingUrl: "https://zoom.example/j/1",
    });
    expect(JSON.stringify(await card(meetingTarget(meeting.id)))).not.toContain("zoom");
  });

  it("links the notes only when the whole lab can open them", async () => {
    const [open, closed] = [await make(), await make()];
    const note = await makePage({ meetingNoteId: open.id, meetingOccurrenceStart: at });
    await makePage({ workspaceType: "Member", workspaceId: owner.id, meetingNoteId: closed.id, meetingOccurrenceStart: at });
    expect((await card(meetingTarget(open.id)))?.link).toEqual({ text: "Open notes", url: `${ORIGIN}/documents/${note.id}` });
    expect((await card(meetingTarget(closed.id)))?.link).toBeNull();
  });

  it("shows only the title, time and room for a Core meeting, even in Core's channel", async () => {
    const meeting = await make({
      scopeType: "UserList",
      isCoreMeeting: true,
      location: "Room 2",
      description: "Budget",
      participantUserIds: [owner.id],
    });
    expect(await card(meetingTarget(meeting.id), owner, true)).toEqual({
      kind: "Meeting",
      title: "Lab night",
      lines: [[{ at, end: expect.any(Date) }, "Room 2"]],
    });
    expect(await card(meetingTarget(meeting.id), member)).toBeNull();
  });

  it("gives an invite-only or cancelled one no card", async () => {
    for (const data of [{ scopeType: "UserList" as const, participantUserIds: [owner.id] }, { status: "Cancelled" as const }]) {
      expect(await card(meetingTarget((await make(data)).id), owner)).toBeNull();
    }
  });
});

describe("projects and tasks", () => {
  it("shows a project's summary when it has one, and a heading without its marks", async () => {
    const lines = async (data: { summary?: string; description?: string }) => {
      await prisma.project.update({ where: { id: project.id }, data });
      return (await card({ kind: "project", id: project.id }))!.lines;
    };
    expect(await lines({ description: "## Goal\nMore." })).toEqual([["Goal"]]);
    expect(await lines({ summary: "Study with a lantern" })).toEqual([["Study with a lantern"]]);
  });

  it("shows a project's first line and a task's status, deadline and people", async () => {
    expect(await card({ kind: "project", id: project.id })).toEqual({
      kind: "Project",
      title: "Lanternfish",
      lines: [["A study companion."]],
    });
    const task = await prisma.task.create({
      data: {
        projectId: project.id,
        title: "Write spec",
        createdById: owner.id,
        dueAt: new Date("2027-01-08T00:00:00Z"),
        assignees: { create: [{ userId: owner.id }, { userId: member.id }] },
      },
    });
    const target = { kind: "task" as const, id: task.id, projectId: project.id };
    const shown = await card(target);
    expect(shown).toMatchObject({ kind: "Task", title: "Write spec" });
    expect(shown?.lines).toEqual([[expect.any(String), expect.stringMatching(/^Due .*Jan 8/), "Ada, Grace"], ["Lanternfish"]]);
    expect(await card(target, outsider)).toBeNull();
    await prisma.task.update({ where: { id: task.id }, data: { archivedAt: new Date() } });
    expect(await card(target)).toBeNull();
  });

  it("hides Core, education and outreach boards, whatever project the link names", async () => {
    for (const kind of ["CoreBoard", "EducationBoard", "AlumniOutreach"] as const) {
      const board = await prisma.project.create({ data: { name: kind, kind } });
      const task = await prisma.task.create({ data: { projectId: board.id, title: "Hidden", createdById: owner.id } });
      expect(await card({ kind: "project", id: board.id }, owner)).toBeNull();
      expect(await card({ kind: "task", id: task.id, projectId: project.id }, owner)).toBeNull();
    }
  });

  it("gives no card to an item that is gone", async () => {
    expect(await card({ kind: "project", id: "nope" })).toBeNull();
  });
});
