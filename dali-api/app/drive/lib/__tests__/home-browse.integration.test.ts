import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { makePage, makeProject, makeUser } from "~/lib/__tests__/integration-fixtures.docs";
import { searchHome } from "../home-data.server";
import { NO_HOME_FILTERS } from "../space-ui";

const request = new Request("http://x.test/drive");
let me: string;
let theo: string;
let project: string;

async function aged(id: string, daysAgo: number) {
  await prisma.$executeRaw`UPDATE "Page" SET "updatedAt" = now() - ${daysAgo} * interval '1 day' WHERE id = ${id}`;
}
async function page(owner: string, title: string, daysAgo: number, over: Parameters<typeof makePage>[1] = {}) {
  const row = await makePage(owner, { title, ...over });
  if (over.workspaceType !== "Member") await prisma.page.update({ where: { id: row.id }, data: { linkAccess: "LabMembers" } });
  await aged(row.id, daysAgo);
  return row;
}
async function file(owner: string, title: string, over: { projectId?: string; workspaceType?: "Lab" | "Member"; workspaceId?: string } = {}) {
  const row = await prisma.projectFile.create({ data: { title, ...over } });
  const version = await prisma.projectFileVersion.create({
    data: { fileId: row.id, s3Key: `uploads/${title}`, fileName: title, contentType: "image/png", sizeBytes: 1, uploadedById: owner },
  });
  await prisma.projectFile.update({ where: { id: row.id }, data: { currentVersionId: version.id } });
}
const titles = async (filters = {}) => (await searchHome({ userId: me, q: "", filters: { ...NO_HOME_FILTERS, ...filters }, request })).map((r) => r.title);

beforeEach(async () => {
  me = (await makeUser("Ada", "L")).id;
  theo = (await makeUser("Theo", "A")).id;
  await prisma.dALIMember.createMany({ data: [{ userId: me }, { userId: theo }] });
  project = (await makeProject()).id;
  await page(theo, "Theo deck", 2, { kind: "Slides" });
  await page(theo, "Theo plan", 10, { workspaceType: "Project", workspaceId: project });
  await page(theo, "Theo diary", 1, { workspaceType: "Member", workspaceId: theo });
  await page(theo, "Theo old", 1, { archivedAt: new Date() });
  await page(me, "My notes", 3, { workspaceType: "Member", workspaceId: me });
  await page(me, "My lab doc", 40);
  await file(theo, "theo.png", { projectId: project });
  await file(theo, "secret.png", { workspaceType: "Member", workspaceId: theo });
});

describe("Drive Home filters with no search", () => {
  it("lists one person's items newest first, without their private or archived ones", async () => {
    expect(await titles({ owner: theo })).toEqual(["theo.png", "Theo deck", "Theo plan"]);
  });

  it("tells yours from everyone else's", async () => {
    expect(await titles({ owner: "me" })).toEqual(["My notes", "My lab doc"]);
    expect(await titles({ owner: "others" })).toEqual(["theo.png", "Theo deck", "Theo plan"]);
  });

  it("narrows by type, space and date, alone or together", async () => {
    expect(await titles({ type: "slides" })).toEqual(["Theo deck"]);
    expect(await titles({ type: "file" })).toEqual(["theo.png"]);
    expect(await titles({ type: "doc" })).toEqual(["My notes", "Theo plan", "My lab doc"]);
    expect(await titles({ space: "mine" })).toEqual(["My notes"]);
    expect(await titles({ space: "lab" })).toEqual(["Theo deck", "My lab doc"]);
    expect(await titles({ space: project })).toEqual(["theo.png", "Theo plan"]);
    expect(await titles({ modified: "week" })).toEqual(["theo.png", "Theo deck", "My notes"]);
    expect(await titles({ owner: theo, type: "doc", modified: "week" })).toEqual([]);
  });

  it("reads past a full batch of items the viewer cannot open", async () => {
    await prisma.page.createMany({
      data: Array.from({ length: 120 }, (_, i) => ({ title: `Locked ${i}`, kind: "FreeForm" as const, workspaceType: "Lab" as const, linkAccess: "Restricted" as const, createdById: theo })),
    });
    expect(await titles({ owner: theo, type: "slides" })).toEqual(["Theo deck"]);
    expect(await titles({ owner: theo })).toEqual(["theo.png", "Theo deck", "Theo plan"]);
  });
});
