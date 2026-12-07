import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { ensureHiringFolder, findHiringFolder } from "~/drive/lib/drive-roots.server";
import { makePage, makeUser } from "~/lib/__tests__/integration-fixtures.docs";

async function setup() {
  const u = await makeUser();
  const root = await makePage(u.id, {
    title: "Core", kind: "Folder", workspaceType: "Core", folderType: "Root", processType: "Core", processId: "core",
  });
  return { u, root };
}

describe("ensureHiringFolder", () => {
  it("creates the Hiring folder under the Core root against real Postgres", async () => {
    const { u, root } = await setup();
    const id = await ensureHiringFolder(u.id);
    expect(await findHiringFolder()).toBe(id);
    const page = await prisma.page.findUniqueOrThrow({ where: { id } });
    expect(page).toMatchObject({ title: "Hiring", kind: "Folder", workspaceType: "Core", parentPageId: root.id, processType: "HiringCycle" });
  });

  it("returns one folder when called concurrently", async () => {
    const { u } = await setup();
    const ids = await Promise.all([ensureHiringFolder(u.id), ensureHiringFolder(u.id)]);
    expect(ids[0]).toBe(ids[1]);
    expect(await prisma.page.count({ where: { processType: "HiringCycle", processId: "hiring", archivedAt: null } })).toBe(1);
  });
});
