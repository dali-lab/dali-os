import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    mentorshipPair: { findUnique: vi.fn() },
    mentorshipPairDetails: { upsert: vi.fn(), update: vi.fn(), updateMany: vi.fn(), findMany: vi.fn(), findUniqueOrThrow: vi.fn() },
    mentorshipGoal: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    page: { findUnique: vi.fn(), delete: vi.fn() },
    pageShare: { createMany: vi.fn() },
    user: { findUnique: vi.fn() },
    term: { findUnique: vi.fn() },
  },
}));
vi.mock("~/lib/pages.server", () => ({ createLabMeetingPage: vi.fn(async () => ({ id: "page1" })) }));

import { prisma } from "~/lib/db.server";
import { createLabMeetingPage } from "~/lib/pages.server";
import {
  addGoal,
  ensurePairDetails,
  ensureSharedNotepad,
  loadPairDetails,
  pairForParticipant,
  setGoalDone,
} from "../pair-details.server";

const db = prisma as any;
const PAIR = { mentorId: "mentor", menteeId: "mentee", termId: "t1" };

beforeEach(() => {
  vi.clearAllMocks();
  db.mentorshipPairDetails.upsert.mockResolvedValue({ id: "d1", sharedPageId: null });
  db.user.findUnique.mockImplementation(async ({ where }: any) =>
    where.id === "mentor" ? { firstName: "Jonah", lastName: "Park" } : { firstName: "Mira", lastName: "Chen" },
  );
  db.term.findUnique.mockResolvedValue({ code: "26S" });
  db.mentorshipPairDetails.updateMany.mockResolvedValue({ count: 1 });
});

describe("ensurePairDetails", () => {
  it("reads the row the other person just created when both open a new pairing at once", async () => {
    db.mentorshipPairDetails.upsert.mockRejectedValueOnce(Object.assign(new Error("Unique constraint failed"), { code: "P2002" }));
    db.mentorshipPairDetails.findUniqueOrThrow.mockResolvedValueOnce({ id: "d1", sharedPageId: null });
    expect(await ensurePairDetails(PAIR)).toEqual({ id: "d1", sharedPageId: null });
    expect(db.mentorshipPairDetails.findUniqueOrThrow).toHaveBeenCalledWith(
      expect.objectContaining({ where: { mentorUserId_menteeUserId_termId: { mentorUserId: "mentor", menteeUserId: "mentee", termId: "t1" } } }),
    );
  });

  it("still throws any other database error", async () => {
    db.mentorshipPairDetails.upsert.mockRejectedValueOnce(new Error("connection lost"));
    await expect(ensurePairDetails(PAIR)).rejects.toThrow("connection lost");
  });
});

describe("pairForParticipant", () => {
  it("returns the pairing only to its mentor or mentee", async () => {
    db.mentorshipPair.findUnique.mockResolvedValue({ mentorUserId: "mentor", menteeUserId: "mentee", termId: "t1" });
    expect(await pairForParticipant("p", "mentee")).toEqual(PAIR);
    expect(await pairForParticipant("p", "mentor")).toEqual(PAIR);
    expect(await pairForParticipant("p", "core")).toBeNull();
    db.mentorshipPair.findUnique.mockResolvedValue(null);
    expect(await pairForParticipant("p", "mentee")).toBeNull();
  });
});

describe("goals", () => {
  it("appends a goal after the last one", async () => {
    db.mentorshipGoal.findFirst.mockResolvedValue({ position: 2 });
    db.mentorshipGoal.create.mockResolvedValue({ id: "g" });
    await addGoal(PAIR, "Lead a workshop", "mentee");
    expect(db.mentorshipGoal.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { detailsId: "d1", text: "Lead a workshop", createdById: "mentee", position: 3 } }),
    );
  });

  it("won't touch a goal from another pairing", async () => {
    db.mentorshipGoal.findFirst.mockResolvedValue(null);
    expect(await setGoalDone(PAIR, "elsewhere", true)).toBe(false);
    expect(db.mentorshipGoal.update).not.toHaveBeenCalled();
    expect(db.mentorshipGoal.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "elsewhere", details: { mentorUserId: "mentor", menteeUserId: "mentee", termId: "t1" } } }),
    );
  });

  it("stamps a goal done and clears it again", async () => {
    db.mentorshipGoal.findFirst.mockResolvedValue({ id: "g" });
    await setGoalDone(PAIR, "g", true);
    expect(db.mentorshipGoal.update.mock.calls[0][0].data.doneAt).toBeInstanceOf(Date);
    await setGoalDone(PAIR, "g", false);
    expect(db.mentorshipGoal.update.mock.calls[1][0].data.doneAt).toBeNull();
  });
});

describe("loadPairDetails", () => {
  it("keys each pairing's goals, 1:1 and notepad by its people and term", async () => {
    db.mentorshipPairDetails.findMany.mockResolvedValue([
      {
        mentorUserId: "mentor",
        menteeUserId: "mentee",
        termId: "t1",
        oneOnOneWeekday: 4,
        oneOnOneMinute: 960,
        oneOnOneTimeZone: "America/New_York",
        sharedPageId: "page1",
        goals: [{ id: "g", text: "Ship", doneAt: new Date("2026-04-08T00:00:00Z") }],
      },
    ]);
    const map = await loadPairDetails([PAIR]);
    expect(map.get("mentor:mentee:t1")).toEqual({
      oneOnOne: { weekday: 4, minute: 960, timeZone: "America/New_York" },
      sharedPageId: "page1",
      goals: [{ id: "g", text: "Ship", doneAt: "2026-04-08T00:00:00.000Z" }],
    });
    expect(await loadPairDetails([])).toEqual(new Map());
  });
});

describe("ensureSharedNotepad", () => {
  it("creates a restricted page and gives both people edit access", async () => {
    expect(await ensureSharedNotepad(PAIR, "mentee")).toEqual({ pageId: "page1" });
    expect(createLabMeetingPage).toHaveBeenCalledWith({
      title: "Mira Chen and Jonah Park notes (26S)",
      createdById: "mentee",
      restricted: true,
    });
    expect(db.pageShare.createMany.mock.calls[0][0].data.map((d: any) => [d.principalId, d.permission])).toEqual([
      ["mentor", "Edit"],
      ["mentee", "Edit"],
    ]);
  });

  it("reuses the live notepad", async () => {
    db.mentorshipPairDetails.upsert.mockResolvedValue({ id: "d1", sharedPageId: "existing" });
    db.page.findUnique.mockResolvedValue({ archivedAt: null });
    expect(await ensureSharedNotepad(PAIR, "mentor")).toEqual({ pageId: "existing" });
    expect(createLabMeetingPage).not.toHaveBeenCalled();
  });

  it("drops its own page when the other person created one first", async () => {
    db.mentorshipPairDetails.updateMany.mockResolvedValue({ count: 0 });
    db.mentorshipPairDetails.findUniqueOrThrow.mockResolvedValue({ sharedPageId: "winner" });
    expect(await ensureSharedNotepad(PAIR, "mentor")).toEqual({ pageId: "winner" });
    expect(db.page.delete).toHaveBeenCalledWith({ where: { id: "page1" } });
  });
});
