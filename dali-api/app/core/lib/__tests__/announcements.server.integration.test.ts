import { beforeEach, describe, expect, it } from "vitest";
import {
  SENT_PAGE_SIZE,
  announcementFilter,
  countAnnouncements,
  loadPendingAnnouncements,
  loadSentAnnouncements,
} from "~/core/lib/announcements-sent.server";
import { makeUser } from "~/lib/__tests__/integration-fixtures.calendar";
import { prisma } from "~/lib/db.server";

const HOUR = 3_600_000;
const START = Date.parse("2026-03-01T12:00:00Z");
const filter = (query: string) => announcementFilter(new URLSearchParams(query));
const titles = (items: { title: string }[]) => items.map((i) => i.title);

let author: string;
const add = (title: string, over: Record<string, unknown> = {}) =>
  prisma.scheduledAnnouncement.create({
    data: { title, createdByUserId: author, allMembers: true, sendAt: new Date(START), ...over },
  });

async function everySentPage(query: string) {
  const seen: string[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const page = await loadSentAnnouncements(cursor, new Map(), filter(query));
    seen.push(...titles(page.items));
    cursor = page.nextCursor;
    pages++;
  } while (cursor);
  return { seen, pages };
}

beforeEach(async () => {
  author = (await makeUser("Ada", "Lovelace")).id;
});

describe("announcement search, status and paging", () => {
  it("pages through a search without losing or repeating a match, and counts the same rows", async () => {
    const count = SENT_PAGE_SIZE * 2 + 5;
    for (let i = 0; i < count; i++) {
      const at = new Date(START + Math.floor(i / 3) * HOUR);
      await add(i % 2 ? `Demo day ${i}` : `Lab dinner ${i}`, { sentAt: at, sendAt: at });
    }
    const all = await everySentPage("q=demo");
    const matches = Math.floor(count / 2);
    expect(all.pages).toBe(2);
    expect(all.seen).toHaveLength(matches);
    expect(new Set(all.seen).size).toBe(matches);
    expect(all.seen.every((t) => t.startsWith("Demo day"))).toBe(true);
    expect(await countAnnouncements(filter("q=demo"))).toBe(matches);
    expect(await countAnnouncements()).toBe(count);
  });

  it("searches the title and the message, in any case", async () => {
    await add("Pitch night", { sentAt: new Date(START), body: "Bring your LAPTOP" });
    await add("Other", { sentAt: new Date(START) });
    expect((await everySentPage("q=laptop")).seen).toEqual(["Pitch night"]);
    expect((await everySentPage("q=PITCH")).seen).toEqual(["Pitch night"]);
    expect((await everySentPage("q=100%25")).seen).toEqual([]);
  });

  it("splits scheduled, sent and failed, and leaves cancelled ones out", async () => {
    await add("Later", { sendAt: new Date(START + HOUR) });
    await add("Latest", { sendAt: new Date(START + 2 * HOUR) });
    await add("Went out", { sentAt: new Date(START) });
    await add("Broke", { sentAt: new Date(START), lastError: "The form was unpublished." });
    await add("Stopped", { canceledAt: new Date(START) });

    const load = async (query: string) => [
      ...titles(await loadPendingAnnouncements([], new Map(), filter(query))),
      ...(await everySentPage(query)).seen,
    ];
    const everything = await load("");
    expect(everything.slice(0, 2)).toEqual(["Latest", "Later"]);
    expect(new Set(everything)).toEqual(new Set(["Latest", "Later", "Went out", "Broke"]));
    expect(await load("view=scheduled")).toEqual(["Latest", "Later"]);
    expect(await load("view=sent")).toEqual(["Went out"]);
    expect(await load("view=failed")).toEqual(["Broke"]);
    for (const query of ["", "view=scheduled", "view=sent", "view=failed", "view=scheduled&q=latest"])
      expect(await countAnnouncements(filter(query))).toBe((await load(query)).length);
  });
});
