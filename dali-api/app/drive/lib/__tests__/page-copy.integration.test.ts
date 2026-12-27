import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("~/lib/auth", () => ({ requireAuth: async () => ({ ok: true, user: { sub: session.userId } }) }));

import { prisma } from "~/lib/db.server";
import { copyItem } from "~/drive/lib/drive-items.server";
import { duplicatePage } from "~/drive/lib/page-copy.server";
import { ensureCoreGroup } from "~/lib/groups.server";
import { ensureRoot } from "~/drive/lib/drive-roots.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { action as templateAction } from "~/routes/api.page-templates";
import { makeOffering, makePage, makeProject, makeUser } from "~/lib/__tests__/integration-fixtures.docs";

async function labMember(first: string) {
  const u = await makeUser(first);
  await prisma.dALIMember.create({ data: { userId: u.id } });
  return u;
}

async function setup() {
  const term = await prisma.term.create({
    data: {
      code: "99F",
      year: 2099,
      season: "F",
      sortKey: 20994,
      startDate: new Date("2020-01-01T00:00:00Z"),
      endDate: new Date("2099-12-01T00:00:00Z"),
    },
  });
  const domain = await prisma.domain.create({ data: { name: "Engineering", code: "eng", displayName: "Engineering" } });
  const project = await makeProject();
  const offering = await makeOffering();
  const [admin, member, teammate, instructor, alum, outsider] = await Promise.all([
    labMember("Admin"),
    labMember("Member"),
    labMember("Teammate"),
    labMember("Instructor"),
    labMember("Alum"),
    makeUser("Outsider"),
  ]);
  await prisma.adminMembership.create({ data: { userId: admin.id } });
  await prisma.projectAssignment.create({
    data: { userId: teammate.id, projectId: project.id, termId: term.id, domainId: domain.id, level: "P2" },
  });
  await prisma.instructorAssignment.create({ data: { userId: instructor.id, offeringId: offering.id, termId: term.id } });
  await prisma.user.update({ where: { id: alum.id }, data: { membershipStatus: "Alumni" } });
  await ensureCoreGroup();
  const coreRoot = await ensureRoot("core", admin.id);

  const labPage = async (over: Parameters<typeof makePage>[1] & { linkAccess?: string; linkPermission?: string }) => {
    const { linkAccess = "LabMembers", linkPermission = "Edit", ...rest } = over;
    const page = await makePage(admin.id, rest);
    return prisma.page.update({ where: { id: page.id }, data: { linkAccess: linkAccess as never, linkPermission: linkPermission as never } });
  };
  const template = await labPage({ title: "Template" });
  await prisma.page.update({ where: { id: template.id }, data: { isTemplate: true } });
  for (const u of [member, teammate, instructor, alum, outsider]) {
    await prisma.pageShare.create({
      data: { pageId: template.id, principalType: "User", principalId: u.id, permission: "Edit", createdById: admin.id },
    });
  }
  const openFolder = await labPage({ kind: "Folder", title: "Open" });
  const viewFolder = await labPage({ kind: "Folder", title: "View only", linkPermission: "View" });
  const closedFolder = await labPage({ kind: "Folder", title: "Closed", linkAccess: "Restricted", linkPermission: "View" });
  const projectFolder = await makePage(teammate.id, { workspaceType: "Project", workspaceId: project.id, kind: "Folder", title: "Specs" });
  return { project, offering, coreRoot, template, openFolder, viewFolder, closedFolder, projectFolder, labPage, users: { admin, member, teammate, instructor, alum, outsider } };
}

type Setup = Awaited<ReturnType<typeof setup>>;
type Who = keyof Setup["users"];
let s: Setup;
beforeEach(async () => {
  s = await setup();
});

const fromTemplate = async (who: Who, target: { workspaceType: string; workspaceId?: string; folderId?: string }) => {
  session.userId = s.users[who].id;
  return (await templateAction({
    request: new Request("http://t/api/page-templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        templatePageId: s.template.id,
        targetWorkspaceType: target.workspaceType,
        ...(target.workspaceId ? { targetWorkspaceId: target.workspaceId } : {}),
        ...(target.folderId ? { targetParentPageId: target.folderId } : {}),
      }),
    }),
    params: {},
    context: {},
  } as never)) as Response;
};

const EVERYONE: Who[] = ["admin", "member", "teammate", "instructor", "alum", "outsider"];
const PLACES: { name: string; at: (s: Setup, who: Who) => Parameters<typeof fromTemplate>[1]; who: Who[] }[] = [
  { name: "the top of Lab", at: () => ({ workspaceType: "Lab" }), who: ["admin", "member", "teammate", "instructor"] },
  { name: "an open Lab folder", at: (x) => ({ workspaceType: "Lab", folderId: x.openFolder.id }), who: ["admin", "member", "teammate", "instructor"] },
  { name: "a view-only Lab folder", at: (x) => ({ workspaceType: "Lab", folderId: x.viewFolder.id }), who: ["admin"] },
  { name: "the top of Core", at: () => ({ workspaceType: "Core" }), who: ["admin"] },
  { name: "the Core folder", at: (x) => ({ workspaceType: "Core", folderId: x.coreRoot }), who: ["admin"] },
  { name: "the project", at: (x) => ({ workspaceType: "Project", workspaceId: x.project.id }), who: ["admin", "teammate"] },
  { name: "a project folder", at: (x) => ({ workspaceType: "Project", workspaceId: x.project.id, folderId: x.projectFolder.id }), who: ["admin", "teammate"] },
  { name: "the course", at: (x) => ({ workspaceType: "EducationOffering", workspaceId: x.offering.id }), who: ["admin", "instructor"] },
  { name: "their own My Drive", at: (x, who) => ({ workspaceType: "Member", workspaceId: x.users[who].id }), who: EVERYONE },
  {
    name: "someone else's My Drive",
    at: (x, who) => ({ workspaceType: "Member", workspaceId: x.users[who === "member" ? "teammate" : "member"].id }),
    who: [],
  },
];

describe("using a template, with a Can edit share on the template itself", () => {
  it.each(PLACES)("in $name works only for those who can create there", async ({ at, who }) => {
    const allowed: Who[] = [];
    for (const person of EVERYONE) {
      const before = await prisma.page.count();
      const res = await fromTemplate(person, at(s, person));
      if (res.status === 200) allowed.push(person);
      else expect(res.status).toBe(403);
      expect(await prisma.page.count()).toBe(before + (res.status === 200 ? 1 : 0));
    }
    expect(allowed).toEqual(who);
  });

  it("lands a Core copy in the Core folder", async () => {
    const { id } = await (await fromTemplate("admin", { workspaceType: "Core" })).json();
    expect(await prisma.page.findUniqueOrThrow({ where: { id } })).toMatchObject({ workspaceType: "Core", parentPageId: s.coreRoot });
  });

  it("refuses a folder from another drive, and one that doesn't exist, without database text", async () => {
    const elsewhere = await fromTemplate("teammate", { workspaceType: "Lab", folderId: s.projectFolder.id });
    expect(elsewhere.status).toBe(400);
    const missing = await fromTemplate("admin", { workspaceType: "EducationOffering", workspaceId: s.offering.id, folderId: "nope" });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "Folder not found" });
  });

  it("opens the copy to whoever the place admits", async () => {
    const canOpen = async (id: string, who: Who) => (await getPageAccess(s.users[who].id, id)).canView;
    const { id: top } = await (await fromTemplate("member", { workspaceType: "Lab" })).json();
    expect(await canOpen(top, "teammate")).toBe(true);
    const { id: closed } = await (await fromTemplate("admin", { workspaceType: "Lab", folderId: s.closedFolder.id })).json();
    expect(await canOpen(closed, "teammate")).toBe(false);
    const { id: mine } = await (await fromTemplate("member", { workspaceType: "Member", workspaceId: s.users.member.id })).json();
    expect(await canOpen(mine, "teammate")).toBe(false);
  });
});

describe("duplicating a page where it is", () => {
  const duplicate = (who: Who, sourcePageId: string) => duplicatePage({ sourcePageId, createdById: s.users[who].id });
  const expectInMyDrive = async (who: Who, sourcePageId: string) => {
    const copy = await duplicate(who, sourcePageId);
    expect(copy.inMyDrive).toBe(true);
    expect(await prisma.page.findUniqueOrThrow({ where: { id: copy.id } })).toMatchObject({
      workspaceType: "Member",
      workspaceId: s.users[who].id,
      parentPageId: null,
    });
    expect((await getPageAccess(s.users[who].id, copy.id)).canEdit).toBe(true);
    expect((await getPageAccess(s.users.teammate.id, copy.id)).canView).toBe(who === "teammate");
  };
  const shareEdit = (pageId: string, who: Who) =>
    prisma.pageShare.create({ data: { pageId, principalType: "User", principalId: s.users[who].id, permission: "Edit", createdById: s.users.admin.id } });

  it("lets a member duplicate a Lab page and keeps it open to the lab, and gives the alumni view a private one", async () => {
    const page = await s.labPage({ title: "Doc" });
    const { id } = await duplicate("member", page.id);
    expect((await getPageAccess(s.users.teammate.id, id)).canEdit).toBe(true);
    await expectInMyDrive("alum", page.id);
    await prisma.pageShare.create({ data: { pageId: page.id, principalType: "User", principalId: s.users.outsider.id, permission: "Edit", createdById: s.users.admin.id } });
    await expect(duplicate("outsider", page.id)).rejects.toMatchObject({ status: 403 });
  });

  it("keeps the duplicate of a restricted page restricted", async () => {
    const page = await s.labPage({ title: "Private", linkAccess: "Restricted", linkPermission: "View" });
    const { id } = await duplicate("admin", page.id);
    expect((await getPageAccess(s.users.teammate.id, id)).canView).toBe(false);
  });

  it("doesn't take a Can edit share on the page as the right to add beside it", async () => {
    const mine = { workspaceType: "Member" as const, workspaceId: s.users.teammate.id };
    const places = [
      await makePage(s.users.admin.id, { workspaceType: "Core", parentPageId: s.coreRoot }),
      await makePage(s.users.teammate.id, { workspaceType: "Project", workspaceId: s.project.id }),
      await makePage(s.users.teammate.id, { workspaceType: "Project", workspaceId: s.project.id, parentPageId: s.projectFolder.id }),
      await makePage(s.users.teammate.id, mine),
      await makePage(s.users.admin.id, { workspaceType: "EducationOffering", workspaceId: s.offering.id }),
      await s.labPage({ parentPageId: s.viewFolder.id }),
    ];
    for (const page of places) {
      await shareEdit(page.id, "member");
      await expectInMyDrive("member", page.id);
    }
    for (const page of places.slice(1, 4)) expect((await duplicate("teammate", page.id)).id).toBeTruthy();
  });

  it("still duplicates a note inside a notebook, for its owner and for an editor of the notebook only", async () => {
    const drive = { workspaceType: "Member" as const, workspaceId: s.users.teammate.id };
    const notebook = await makePage(s.users.teammate.id, { ...drive, kind: "Notebook", title: "1:1s" });
    const note = await makePage(s.users.teammate.id, { ...drive, parentPageId: notebook.id });
    const { id } = await duplicate("teammate", note.id);
    expect(await prisma.page.findUniqueOrThrow({ where: { id } })).toMatchObject({ parentPageId: notebook.id });
    await shareEdit(note.id, "member");
    await expectInMyDrive("member", note.id);
    await shareEdit(notebook.id, "member");
    expect((await duplicate("member", note.id)).inMyDrive).toBe(false);
  });
});

describe("copying into another place", () => {
  it("opens every copied page to whoever the place admits", async () => {
    const drive = { workspaceType: "Member" as const, workspaceId: s.users.member.id };
    const folder = await makePage(s.users.member.id, { ...drive, kind: "Folder", title: "Plans" });
    await makePage(s.users.member.id, { ...drive, parentPageId: folder.id, title: "Inside" });
    const copied = await copyItem({
      item: { type: "page", id: folder.id },
      userId: s.users.member.id,
      target: { folderId: null, drive: { workspaceType: "Lab", workspaceId: null } },
    });
    if (!copied.ok) throw new Error("copy refused");
    const inside = await prisma.page.findFirstOrThrow({ where: { parentPageId: copied.id } });
    for (const id of [copied.id, inside.id]) expect((await getPageAccess(s.users.teammate.id, id)).canView).toBe(true);
    expect((await getPageAccess(s.users.teammate.id, folder.id)).canView).toBe(false);
  });
});
