import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { makeProject, makeUser } from "~/lib/__tests__/integration-fixtures.docs";
import { LINKS_MAX } from "../project-links";
import { removeProjectLink, renameOwnLink, saveProjectLink } from "../project-links.server";

const SITE = "https://site.example.org";
let who: { projectId: string; actorId: string };

beforeEach(async () => {
  const user = await makeUser();
  const project = await makeProject();
  await prisma.project.update({ where: { id: project.id }, data: { deploymentUrl: SITE } });
  who = { projectId: project.id, actorId: user.id };
});

const add = (url: string, label = "") => saveProjectLink({ ...who, id: null, url, label });
const links = () =>
  prisma.projectLink.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, url: true, label: true, renames: true } });
const updates = () => prisma.event.count({ where: { type: "project.updated", entityId: who.projectId } });

describe("saveProjectLink", () => {
  it("adds a link, naming it after its site when no name is given, and records the change", async () => {
    await add("www.brand.org/guide");
    await add("https://b.org", "  Moodboard  ");
    expect(await links()).toMatchObject([
      { url: "https://www.brand.org/guide", label: "brand.org", renames: false },
      { url: "https://b.org/", label: "Moodboard", renames: false },
    ]);
    expect(await updates()).toBe(2);
  });

  it("changes a link in place", async () => {
    await add("https://a.org", "A");
    const [{ id }] = await links();
    await saveProjectLink({ ...who, id: id!, url: "https://c.org", label: "C" });
    expect(await links()).toEqual([{ id, url: "https://c.org/", label: "C", renames: false }]);
  });

  it("turns down bad addresses, long names and links already on the project", async () => {
    await add("https://a.org", "A");
    await expect(add("javascript:alert(1)")).rejects.toThrow("Enter a web link");
    await expect(add("https://z.org", "a".repeat(61))).rejects.toThrow("60 characters");
    await expect(add("a.org")).rejects.toThrow("already here");
    await expect(add(SITE)).rejects.toThrow("already here");
    expect(await links()).toHaveLength(1);
  });

  it("can't change another project's link", async () => {
    await add("https://a.org", "A");
    const [{ id }] = await links();
    const other = await makeProject();
    await expect(
      saveProjectLink({ projectId: other.id, actorId: who.actorId, id: id!, url: "https://c.org", label: "C" }),
    ).rejects.toThrow("already removed");
    await removeProjectLink({ projectId: other.id, actorId: who.actorId, id: id! });
    expect(await links()).toMatchObject([{ label: "A" }]);
  });

  it("stops at the limit, not counting renames", async () => {
    await prisma.projectLink.createMany({
      data: Array.from({ length: LINKS_MAX - 1 }, (_, i) => ({ projectId: who.projectId, url: `https://a.org/${i}`, label: "x" })),
    });
    await renameOwnLink({ ...who, url: SITE, label: "App" });
    await add("https://last.org");
    await expect(add("https://over.org")).rejects.toThrow(`${LINKS_MAX} added links`);
  });

  it("adds a link whose old name was left behind by Details", async () => {
    await renameOwnLink({ ...who, url: SITE, label: "App" });
    await prisma.projectLink.updateMany({ data: { url: "https://old.org/" } });
    await add("https://old.org", "Old site");
    expect(await links()).toMatchObject([{ label: "Old site", renames: false }]);
  });
});

describe("renameOwnLink", () => {
  it("names one of the project's own links, and a blank name goes back", async () => {
    await renameOwnLink({ ...who, url: SITE, label: "App" });
    await renameOwnLink({ ...who, url: SITE, label: "The app" });
    expect(await links()).toMatchObject([{ url: SITE, label: "The app", renames: true }]);
    await renameOwnLink({ ...who, url: SITE, label: " " });
    expect(await links()).toEqual([]);
  });

  it("turns down a link the project doesn't have", async () => {
    await expect(renameOwnLink({ ...who, url: "https://else.org", label: "X" })).rejects.toThrow("no longer on this project");
  });
});

it("removes a link, and a deleted project takes its links with it", async () => {
  await add("https://a.org");
  await add("https://b.org");
  await removeProjectLink({ ...who, id: (await links())[0]!.id });
  expect(await links()).toMatchObject([{ label: "b.org" }]);
  await prisma.project.delete({ where: { id: who.projectId } });
  expect(await links()).toEqual([]);
});
