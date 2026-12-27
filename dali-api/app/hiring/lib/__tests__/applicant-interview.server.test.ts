import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import {
  findApplicantScheduledInterview,
  loadApplicantInterview,
  modeForRound,
  modeOfInterview,
} from "~/hiring/lib/applicant-interview.server";

const db = prisma as any;

const row = (over: Record<string, unknown> = {}) => ({
  id: "iv1",
  status: "Scheduled",
  startTime: new Date("2030-04-15T13:00:00Z"),
  endTime: new Date("2030-04-15T13:30:00Z"),
  interviewRoundId: "interviews",
  domainApplicationId: "da1",
  roomId: null,
  room: null,
  videoUrl: "https://meet.example/abc",
  zoomJoinUrl: null,
  domainApplication: { domainId: "dev", domain: { name: "Developer" } },
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  db.interview = { findUnique: vi.fn().mockResolvedValue(row()), findFirst: vi.fn().mockResolvedValue(row()) };
});

describe("interview modes", () => {
  it("reads in person from a room and online from none", () => {
    expect(modeOfInterview({ roomId: "r1" })).toBe("in-person");
    expect(modeOfInterview({ roomId: null })).toBe("online");
  });

  it("books a round in person only when it has rooms", () => {
    expect(modeForRound(2)).toBe("in-person");
    expect(modeForRound(0)).toBe("online");
  });
});

describe("applicant interview view", () => {
  it("selects only applicant-safe columns", async () => {
    await loadApplicantInterview("iv1");

    const select = db.interview.findUnique.mock.calls[0][0].select;
    for (const hidden of ["recommendation", "recommendationNotes", "calendarEventId", "roomBookingId", "zoomMeetingId", "assignments"]) {
      expect(select).not.toHaveProperty(hidden);
    }
  });

  it("returns the time, mode, domain and meeting link of an online interview", async () => {
    expect(await loadApplicantInterview("iv1")).toEqual({
      id: "iv1",
      status: "Scheduled",
      startTime: new Date("2030-04-15T13:00:00Z"),
      endTime: new Date("2030-04-15T13:30:00Z"),
      interviewRoundId: "interviews",
      domainApplicationId: "da1",
      domainId: "dev",
      domainName: "Developer",
      mode: "online",
      room: null,
      meetingUrl: "https://meet.example/abc",
    });
  });

  it("gives an in-person interview its room and no meeting link", async () => {
    db.interview.findUnique.mockResolvedValue(row({ roomId: "r1", room: { id: "r1", name: "Pod" } }));

    expect(await loadApplicantInterview("iv1")).toMatchObject({ mode: "in-person", room: { id: "r1", name: "Pod" }, meetingUrl: null });
  });

  it("falls back to the Zoom link when there's no Meet link", async () => {
    db.interview.findUnique.mockResolvedValue(row({ videoUrl: null, zoomJoinUrl: "https://zoom.example/1" }));

    expect((await loadApplicantInterview("iv1"))?.meetingUrl).toBe("https://zoom.example/1");
  });

  it("returns null for a missing interview", async () => {
    db.interview.findUnique.mockResolvedValue(null);

    expect(await loadApplicantInterview("nope")).toBeNull();
  });

  it("finds the caller's scheduled interview", async () => {
    await findApplicantScheduledInterview("u1");

    expect(db.interview.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { domainApplication: { application: { userId: "u1" } }, status: "Scheduled" },
        orderBy: { startTime: "desc" },
      }),
    );
  });
});
