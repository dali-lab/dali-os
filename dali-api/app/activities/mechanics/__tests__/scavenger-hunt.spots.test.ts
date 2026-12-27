import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    galleryReaction: { count: vi.fn() },
    pixelBoardItem: { count: vi.fn() },
    meetingAttendance: { count: vi.fn() },
    memberClass: { count: vi.fn() },
    timeEntry: { count: vi.fn() },
    userFavorite: { count: vi.fn() },
    meetingRecording: { count: vi.fn() },
    mailSubscription: { count: vi.fn() },
    aiUsage: { count: vi.fn() },
    event: { count: vi.fn() },
    activityEvent: { findMany: vi.fn() },
  },
}));

const quest = vi.hoisted(() => ({ loadQuestProfile: vi.fn() }));
vi.mock("~/alumni/lib/alumni-game.server", () => quest);

import { prisma } from "~/lib/db.server";
import {
  resolveSpotCode,
  scavengerHuntServer,
  unlockedTaskCodes,
} from "~/activities/mechanics/scavenger-hunt.server";
import { TASK_CHECKS } from "~/activities/hunt-spots.server";
import { HUNT_SPOTS, parseTargetId, readHuntOverlay } from "~/activities/hunt-spots";
import type { Activity } from "~/generated/prisma/client";

const m = prisma as unknown as Record<string, { count: ReturnType<typeof vi.fn> }>;
const events = (prisma as unknown as { activityEvent: { findMany: ReturnType<typeof vi.fn> } }).activityEvent;
const STARTS = new Date("2027-01-05T23:30:00.000Z");

function hunt(codes: unknown[]): Activity {
  return {
    id: "act-1",
    kind: "scavenger_hunt",
    startsAt: STARTS,
    config: { codes, leaderboard: "public" },
  } as unknown as Activity;
}

const CODES = [
  { id: "c1", value: "TANGERINE", label: "Fridge", points: 1, spot: "pixel-fridge" },
  { id: "c2", value: "SMILE", label: "React", points: 2, spot: "gallery-react" },
  { id: "c3", value: "INPERSON", label: "Clue doc", points: 1 },
];

beforeEach(() => {
  vi.clearAllMocks();
  for (const model of Object.values(m)) model.count?.mockResolvedValue(0);
  events.findMany.mockResolvedValue([]);
});

describe("hunt spots: overlay payload", () => {
  it("lists the spots that hold a code and never the code values", () => {
    const overlay = scavengerHuntServer.overlayPayload!(hunt(CODES), "/community/gallery");
    expect(overlay).toEqual({ spots: ["pixel-fridge", "gallery-react"] });
    expect(JSON.stringify(overlay)).not.toContain("TANGERINE");
    expect(JSON.stringify(overlay)).not.toContain("SMILE");
  });

  it("sends nothing when no code has a spot", () => {
    expect(scavengerHuntServer.overlayPayload!(hunt([CODES[2]]), "/")).toBeNull();
  });

  it("lists a spot once when two codes share it", () => {
    const overlay = scavengerHuntServer.overlayPayload!(
      hunt([CODES[0], { ...CODES[0], id: "c9", value: "OTHER" }]),
      "/",
    );
    expect(overlay).toEqual({ spots: ["pixel-fridge"] });
  });

  it("drops an unknown spot instead of losing the whole config", () => {
    const a = hunt([{ ...CODES[0], spot: "no-such-spot" }, CODES[1]]);
    expect(scavengerHuntServer.overlayPayload!(a, "/")).toEqual({ spots: ["gallery-react"] });
  });

  it("parses a config with spots and drops unknown ones", () => {
    const parsed = scavengerHuntServer.parseConfig({
      codes: [CODES[0], { ...CODES[1], spot: "nope" }],
    }) as { codes: { spot?: string }[] };
    expect(parsed.codes[0].spot).toBe("pixel-fridge");
    expect(parsed.codes[1].spot).toBeUndefined();
  });

  it("reads a client overlay and ignores junk", () => {
    expect(readHuntOverlay({ spots: ["gallery-react", "bogus", 3] })).toEqual({ spots: ["gallery-react"] });
    expect(readHuntOverlay(null)).toBeNull();
    expect(readHuntOverlay({})).toBeNull();
  });
});

describe("hunt spots: resolveSpotCode", () => {
  it("always gives a hidden spot's code", async () => {
    expect(await resolveSpotCode(hunt(CODES), "u1", "pixel-fridge")).toBe("TANGERINE");
  });

  it("holds a task spot's code until the member has done the task", async () => {
    expect(await resolveSpotCode(hunt(CODES), "u1", "gallery-react")).toBeNull();
    m.galleryReaction.count.mockResolvedValue(1);
    expect(await resolveSpotCode(hunt(CODES), "u1", "gallery-react")).toBe("SMILE");
    expect(m.galleryReaction.count).toHaveBeenCalledWith({
      where: { userId: "u1", createdAt: { gte: STARTS } },
    });
  });

  it("gives nothing for a spot with no code in this hunt", async () => {
    expect(await resolveSpotCode(hunt(CODES), "u1", "email-inbox")).toBeNull();
    expect(m.mailSubscription.count).not.toHaveBeenCalled();
  });
});

describe("hunt spots: task checks", () => {
  it("has a check for every task spot", () => {
    const taskSpots = HUNT_SPOTS.filter((s) => s.kind === "task").map((s) => s.key);
    expect(Object.keys(TASK_CHECKS).sort()).toEqual([...taskSpots].sort());
  });

  const cases: [keyof typeof TASK_CHECKS, string, unknown][] = [
    ["gallery-react", "galleryReaction", { userId: "u1", createdAt: { gte: STARTS } }],
    ["pixel-lorie-note", "pixelBoardItem", { authorId: "u1", npcId: "lorie", createdAt: { gte: STARTS } }],
    ["calendar-checkin", "meetingAttendance", { userId: "u1", checkedInAt: { gte: STARTS } }],

    ["calendar-classes", "memberClass", { userId: "u1" }],
    [
      "timesheet-entry",
      "timeEntry",
      { userId: "u1", createdAt: { gte: STARTS }, roleRefId: { not: null }, note: { not: null } },
    ],
    ["jobx-extension", "event", { type: "timesheet.extension.connected", actorId: "u1" }],
    ["ask-dali", "aiUsage", { userId: "u1", day: { gte: "2027-01-05" }, askCount: { gt: 0 } }],
    ["drive-star", "userFavorite", { userId: "u1", favoritedAt: { gte: STARTS } }],
    ["recording-start", "meetingRecording", { userId: "u1", createdAt: { gte: STARTS } }],
    ["email-inbox", "mailSubscription", { userId: "u1" }],
    [
      "journeys-module",
      "event",
      { type: "journey.progress.step_completed", actorId: "u1", occurredAt: { gte: STARTS } },
    ],
  ];

  it.each(cases)("%s reads %s for this member", async (spot, model, where) => {
    const check = TASK_CHECKS[spot]!;
    expect(await check("u1", STARTS)).toBe(false);
    m[model].count.mockResolvedValue(2);
    expect(await check("u1", STARTS)).toBe(true);
    expect(m[model].count).toHaveBeenLastCalledWith({ where });
  });
});

describe("profile-complete spot", () => {
  const codes = [{ id: "p", value: "ALLABOUTME", label: "Profile", points: 2, spot: "profile-complete" }];

  it("holds the code while anything on the profile is unanswered", async () => {
    quest.loadQuestProfile.mockResolvedValue({ name: "Ada Lovelace", hometown: null });
    expect(await resolveSpotCode(hunt(codes), "u1", "profile-complete")).toBeNull();
    expect(quest.loadQuestProfile).toHaveBeenCalledWith("u1");
  });

  it("gives the code right away to someone already at 100%, counting what they skipped", async () => {
    quest.loadQuestProfile.mockResolvedValue({ name: "Ada Lovelace", hometown: "London", minors: "skipped" });
    expect(await resolveSpotCode(hunt(codes), "u1", "profile-complete")).toBe("ALLABOUTME");
    expect(await unlockedTaskCodes(hunt(codes), "u1")).toEqual({ p: "ALLABOUTME" });
  });
});

describe("hunt clue list", () => {
  it("sends each code's clue text, and names an unlabeled code without the word clue", () => {
    const { progress } = scavengerHuntServer.summarize({
      activity: hunt([
        { id: "c1", value: "SMILE", label: "Gallery", description: "Every picture deserves a reaction.", points: 1 },
        { id: "c2", value: "OTHER", label: "", points: 1 },
      ]),
      userId: "u1",
      viewerIsCore: false,
      userEvents: [],
      allEvents: [],
      teams: [],
      viewerTeam: null,
    }) as { progress: { clues: { label: string; description: string }[] } };
    expect(progress.clues[0]).toMatchObject({ label: "Gallery", description: "Every picture deserves a reaction." });
    expect(progress.clues[1]).toMatchObject({ label: "Code 2", description: "" });
    expect(JSON.stringify(progress)).not.toContain("SMILE");
  });
});

describe("check-in tied to a meeting", () => {
  const MEETING = "cmxt4y3tw004ji1px7t8sth2n";
  const checkin = { id: "k", value: "HERE", label: "Kickoff", points: 2, spot: "calendar-checkin", targetId: MEETING };

  it("counts being marked here for that meeting, whenever it happened", async () => {
    m.meetingAttendance.count.mockResolvedValue(1);
    expect(await resolveSpotCode(hunt([checkin]), "u1", "calendar-checkin")).toBe("HERE");
    expect(m.meetingAttendance.count).toHaveBeenCalledWith({
      where: { userId: "u1", scheduledMeetingId: MEETING, OR: [{ status: "Here" }, { present: true }] },
    });
  });

  it("keeps the meeting through a config parse", () => {
    const parsed = scavengerHuntServer.parseConfig({ codes: [checkin] }) as { codes: { targetId?: string }[] };
    expect(parsed.codes[0].targetId).toBe(MEETING);
  });

  it.each([
    [MEETING, MEETING],
    [`https://os.dali.dartmouth.edu/calendar/meeting/${MEETING}`, MEETING],
    [`/calendar/meeting/${MEETING}?tab=notes`, MEETING],
    ["  ", ""],
  ])("reads a meeting from %j", (input, id) => {
    expect(parseTargetId(input)).toBe(id);
  });
});

describe("unlockedTaskCodes", () => {
  const codes = [
    { id: "hid", value: "ALBUMS", label: "", points: 1, spot: "gallery-albums" },
    { id: "react", value: "REACT", label: "", points: 2, spot: "gallery-react" },
    { id: "star", value: "STAR", label: "", points: 2, spot: "drive-star" },
    { id: "mail", value: "INBOX", label: "", points: 2, spot: "email-inbox" },
    { id: "plain", value: "SUDIKOFF", label: "", points: 2 },
  ];

  it("hands over earned task codes the member hasn't entered, never hidden or plain ones", async () => {
    m.galleryReaction.count.mockResolvedValue(1);
    m.mailSubscription.count.mockResolvedValue(1);
    events.findMany.mockResolvedValue([{ refId: "mail" }]);
    expect(await unlockedTaskCodes(hunt(codes), "u1")).toEqual({ react: "REACT" });
    expect(events.findMany).toHaveBeenCalledWith({
      where: { activityId: "act-1", userId: "u1", type: "code_found" },
      select: { refId: true },
    });
  });

  it("skips the lookup when the hunt has no task codes", async () => {
    expect(await unlockedTaskCodes(hunt([codes[0], codes[4]]), "u1")).toEqual({});
    expect(events.findMany).not.toHaveBeenCalled();
  });
});
