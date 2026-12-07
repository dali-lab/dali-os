import { describe, expect, it } from "vitest";

import { prisma } from "~/lib/db.server";
import { ensureHiringFolder, findHiringFolder } from "~/drive/lib/drive-roots.server";
import { ensureCoreGroup } from "~/lib/groups.server";

describe("ensureHiringFolder against Postgres", () => {
  it("takes the lock, creates one Hiring folder, and returns it on every concurrent call", async () => {
    await ensureCoreGroup();
    const user = await prisma.user.create({
      data: { firstName: "Ada", lastName: "Tester", daliEmail: "ada-hiring@example.edu" },
    });
    const ids = await Promise.all([ensureHiringFolder(user.id), ensureHiringFolder(user.id), ensureHiringFolder(user.id)]);
    expect(new Set(ids).size).toBe(1);
    expect(await findHiringFolder()).toBe(ids[0]);
    const folder = await prisma.page.findUniqueOrThrow({ where: { id: ids[0] }, select: { workspaceType: true, title: true } });
    expect(folder).toEqual({ workspaceType: "Core", title: "Hiring" });
  });
});
