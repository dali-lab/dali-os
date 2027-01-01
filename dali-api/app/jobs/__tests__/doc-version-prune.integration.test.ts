import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { jobByName, resolveJobSettings } from "~/jobs/registry";
import { runDocVersionPrune, VERSIONS_PER_BATCH } from "~/jobs/doc-version-prune.server";

const NOW = new Date("2026-12-27T17:00:00Z");
const DOC = "doc:p1:body";
const OTHER = "slides:p2:deck";

const run = (stored: Record<string, number> = { deleteVersions: 1 }) =>
  runDocVersionPrune({
    now: NOW,
    lastSuccessAt: null,
    settings: resolveJobSettings(jobByName("doc-version-prune")!, stored),
  });

const add = (id: string, createdAt: string, extra: { name?: string; label?: string; authorIds?: string[]; sources?: string[] } = {}) =>
  prisma.collabDocumentVersion.create({
    data: { id, name: DOC, state: new Uint8Array([1, 2, 3]), plainText: "x", authorIds: [], createdAt: new Date(createdAt), ...extra },
  });

const kept = async () => (await prisma.collabDocumentVersion.findMany({ select: { id: true } })).map((v) => v.id).sort();

beforeEach(async () => {
  for (const name of [DOC, OTHER]) await prisma.collabDocument.create({ data: { name, state: new Uint8Array([0]) } });
  await add("newest", "2026-12-27T16:59:00Z");
});

describe("which versions are kept", () => {
  it("keeps everything from the last 7 days", async () => {
    await add("a", "2026-12-20T17:10:00Z");
    await add("b", "2026-12-20T17:11:00Z");
    await run();
    expect(await kept()).toEqual(["a", "b", "newest"]);
  });

  it("keeps the last version of each hour from 7 to 14 days", async () => {
    await add("h1-early", "2026-12-17T14:05:00Z");
    await add("h1-last", "2026-12-17T14:55:00Z");
    await add("h2", "2026-12-17T15:01:00Z");
    await run();
    expect(await kept()).toEqual(["h1-last", "h2", "newest"]);
  });

  it("drops to one a day right after 14 days", async () => {
    await add("two-pm", "2026-12-12T19:05:00Z");
    await add("four-pm", "2026-12-12T21:05:00Z");
    await run();
    expect(await kept()).toEqual(["four-pm", "newest"]);
  });

  it("keeps the last version of each Dartmouth day from 14 days to 6 months", async () => {
    await add("early", "2026-10-05T14:00:00Z");
    await add("late-evening", "2026-10-06T03:30:00Z");
    await add("next-morning", "2026-10-06T13:00:00Z");
    await run();
    expect(await kept()).toEqual(["late-evening", "newest", "next-morning"]);
  });

  it("keeps the last version of each month after 6 months", async () => {
    await add("mar-1", "2026-03-02T14:00:00Z");
    await add("mar-2", "2026-03-28T14:00:00Z");
    await add("apr", "2026-04-02T14:00:00Z");
    await run();
    expect(await kept()).toEqual(["apr", "mar-2", "newest"]);
  });

  it("never deletes a version a person named", async () => {
    await add("named", "2025-03-02T14:00:00Z", { label: "Before the rewrite" });
    await add("last", "2025-03-28T14:00:00Z");
    await run();
    expect(await kept()).toEqual(["last", "named", "newest"]);
  });

  it.each(["Before agent edit", "Before enhance", "Before restore"])("keeps %s for 14 days, then thins it", async (label) => {
    await add("recent-auto", "2026-12-17T14:05:00Z", { label });
    await add("recent-last", "2026-12-17T14:55:00Z");
    await add("old-auto", "2026-10-05T14:00:00Z", { label });
    await add("old-last", "2026-10-05T15:00:00Z");
    await run();
    expect(await kept()).toEqual(["newest", "old-last", "recent-auto", "recent-last"]);
  });

  it("keeps the newest version of a document nobody has edited in years, and treats documents separately", async () => {
    await add("other-1", "2023-03-02T14:00:00Z", { name: OTHER });
    await add("other-2", "2023-03-02T14:01:00Z", { name: OTHER });
    await add("mine", "2023-03-02T13:00:00Z");
    await run();
    expect(await kept()).toEqual(["mine", "newest", "other-2"]);
  });

  it("follows the limits set in Admin", async () => {
    await add("a", "2026-12-25T14:05:00Z");
    await add("b", "2026-12-25T14:06:00Z");
    await run({ deleteVersions: 1, keepAllDays: 1 });
    expect(await kept()).toEqual(["b", "newest"]);
  });
});

it("credits everyone from the deleted versions on the one that stays", async () => {
  await add("a", "2026-12-10T14:05:00Z", { authorIds: ["u1", "u2"], sources: ["agent"] });
  await add("b", "2026-12-10T14:10:00Z", { authorIds: [] });
  await add("c", "2026-12-10T14:55:00Z", { authorIds: ["u2", "u3"], sources: ["ask-ai"] });
  await run();
  const keeper = await prisma.collabDocumentVersion.findUniqueOrThrow({ where: { id: "c" } });
  expect([...keeper.authorIds].sort()).toEqual(["u1", "u2", "u3"]);
  expect([...keeper.sources].sort()).toEqual(["agent", "ask-ai"]);
  expect(Array.from(keeper.state)).toEqual([1, 2, 3]);
});

it("only reports until deleting is turned on", async () => {
  await add("a", "2026-12-10T14:05:00Z", { authorIds: ["u1"] });
  await add("b", "2026-12-10T14:55:00Z");
  const result = await run({});
  expect(result).toEqual({ items: 0, note: "Report only: would delete 1 old version (0.0 MB). Nothing was deleted." });
  expect(await kept()).toEqual(["a", "b", "newest"]);
  expect((await prisma.collabDocumentVersion.findUniqueOrThrow({ where: { id: "b" } })).authorIds).toEqual([]);
});

it("works through more than one batch, reports what it deleted, and finds nothing the second time", async () => {
  const count = VERSIONS_PER_BATCH + 20;
  await prisma.collabDocumentVersion.createMany({
    data: Array.from({ length: count }, (_, i) => ({
      id: `v${String(i).padStart(4, "0")}`,
      name: DOC,
      state: new Uint8Array([1]),
      plainText: "",
      authorIds: [`u${i % 7}`],
      createdAt: new Date(Date.parse("2025-03-02T00:00:00Z") + i * 60_000),
    })),
  });
  expect((await run({})).note).toContain(`would delete ${count - 1} old versions`);
  expect((await run()).items).toBe(count - 1);
  const last = `v${String(count - 1).padStart(4, "0")}`;
  expect(await kept()).toEqual(["newest", last]);
  expect((await prisma.collabDocumentVersion.findUniqueOrThrow({ where: { id: last } })).authorIds).toHaveLength(7);
  expect((await run()).items).toBe(0);
});
