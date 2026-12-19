import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, gcal, markCalendarChanged, publishNotificationChange } = vi.hoisted(() => ({
  prismaMock: {
    memberClass: { create: vi.fn(), update: vi.fn(), delete: vi.fn(), findFirst: vi.fn() },
    term: { findUnique: vi.fn() },
    userCalendarLink: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    courseOffering: { findUnique: vi.fn(), findMany: vi.fn() },
    notification: { updateMany: vi.fn() },
    memberClassTermOptOut: { upsert: vi.fn(), deleteMany: vi.fn() },
  },
  publishNotificationChange: vi.fn(),
  gcal: {
    createGoogleCalendarEvent: vi.fn(),
    deleteGoogleCalendarEvent: vi.fn(),
    patchGoogleCalendarEvent: vi.fn(),
    getOrCreateNamedCalendar: vi.fn(),
    listCalendarsForLink: vi.fn(),
    subscribeCalendarForLink: vi.fn(),
  },
  markCalendarChanged: vi.fn(),
}));

vi.mock("~/lib/db.server", () => ({ prisma: prismaMock }));
vi.mock("~/calendar/lib/google-calendar.server", () => gcal);
vi.mock("~/calendar/lib/external-cache.server", () => ({ markCalendarChanged }));
vi.mock("~/lib/notify-stream.server", () => ({ publishNotificationChange }));
vi.mock("~/lib/notify-stream.server", () => ({ publishNotificationChange }));

import {
  buildClassDestinations,
  createClass,
  keepClassVersion,
  loadPendingChanges,
  optOutOfClassTerm,
  MemberClassError,
  parseDestination,
  refreshClass,
  removeClass,
  setClassXHour,
  toMemberClassDTO,
  sectionDatesIfDifferent,
  updateClass,
} from "~/lib/member-class.server";
import type { CalendarLinkDTO } from "~/calendar/lib/types";

const term = { startDate: new Date("2026-09-14T00:00:00Z"), endDate: new Date("2026-11-20T00:00:00Z") };

const base = {
  userId: "ada",
  termId: "t1",
  title: "COSC 52",
  location: "Kemeny Hall 008",
  periodCode: "10",
  includeXHour: false,
  destination: { kind: "local" } as const,
};

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.notification.updateMany.mockResolvedValue({ count: 0 });
  prismaMock.term.findUnique.mockResolvedValue(term);
  prismaMock.userCalendarLink.findFirst.mockResolvedValue({ id: "L1" });
  prismaMock.userCalendarLink.findUnique.mockResolvedValue({ subCalendarIds: ["already"] });
  gcal.createGoogleCalendarEvent.mockImplementation(async () => ({ eventId: `ev${gcal.createGoogleCalendarEvent.mock.calls.length}` }));
  gcal.deleteGoogleCalendarEvent.mockResolvedValue(undefined);
  gcal.patchGoogleCalendarEvent.mockResolvedValue(undefined);
  prismaMock.memberClass.create.mockResolvedValue({ id: "new-class" });
  gcal.subscribeCalendarForLink.mockResolvedValue(undefined);
  gcal.getOrCreateNamedCalendar.mockResolvedValue("classes-cal");
  gcal.listCalendarsForLink.mockResolvedValue([{ id: "ada@example.edu", primary: true }]);
});

describe("parseDestination", () => {
  it("parses every destination kind", () => {
    expect(parseDestination("local")).toEqual({ kind: "local" });
    expect(parseDestination("google:L1:dedicated")).toEqual({ kind: "google-dedicated", linkId: "L1" });
    expect(parseDestination("google:L1:primary")).toEqual({ kind: "google-primary", linkId: "L1" });
    expect(parseDestination("google:L1:cal:c9")).toEqual({ kind: "google-calendar", linkId: "L1", calendarId: "c9" });
  });

  it.each(["", "google", "google::primary", "google:L1", "google:L1:cal", "google:L1:other", "outlook:L1:primary"])(
    "rejects %j",
    (raw) => {
      expect(() => parseDestination(raw)).toThrow(MemberClassError);
      expect(() => parseDestination(raw)).toThrow("Unrecognized class destination");
    },
  );
});

describe("createClass", () => {
  it("stores a Local class with expanded period meetings and no Google calls", async () => {
    await createClass({ ...base, offeringCrn: "12345", subject: "COSC", courseNumber: "52", section: "01" });
    expect(gcal.createGoogleCalendarEvent).not.toHaveBeenCalled();
    const { data } = prismaMock.memberClass.create.mock.calls[0][0];
    expect(data).toMatchObject({
      userId: "ada",
      termId: "t1",
      title: "COSC 52",
      periodCode: "10",
      location: "Kemeny Hall 008",
      offeringCrn: "12345",
      subject: "COSC",
      courseNumber: "52",
      section: "01",
      storage: "Local",
      linkId: null,
      calendarId: null,
      googleEventIds: [],
    });
    expect(data.meetings).toEqual([expect.objectContaining({ kind: "main", days: [1, 3, 5], startMin: 610, endMin: 675 })]);
    expect(markCalendarChanged).toHaveBeenCalledWith("ada");
  });

  it("returns the new class id", async () => {
    expect(await createClass(base)).toBe("new-class");
  });

  it("nulls the section reference when not autofilled", async () => {
    await createClass(base);
    expect(prismaMock.memberClass.create.mock.calls[0][0].data).toMatchObject({
      offeringCrn: null,
      subject: null,
      courseNumber: null,
      section: null,
    });
  });

  it("includes the x-hour meeting only when requested", async () => {
    await createClass({ ...base, includeXHour: true });
    expect(prismaMock.memberClass.create.mock.calls[0][0].data.meetings.map((m: { kind: string }) => m.kind)).toEqual(["main", "xhour"]);
  });

  it("uses custom meetings when there is no period code", async () => {
    const custom = [{ kind: "main" as const, days: [2], startMin: 600, endMin: 660 }];
    await createClass({ ...base, periodCode: null, customMeetings: custom });
    expect(prismaMock.memberClass.create.mock.calls[0][0].data.meetings).toEqual(custom);
  });

  it("rejects a class with no meeting times before touching the db or Google", async () => {
    await expect(createClass({ ...base, periodCode: "nope" })).rejects.toThrow("This class has no meeting times.");
    await expect(createClass({ ...base, periodCode: null })).rejects.toThrow("This class has no meeting times.");
    expect(prismaMock.memberClass.create).not.toHaveBeenCalled();
    expect(markCalendarChanged).not.toHaveBeenCalled();
  });

  it("rejects an unknown term", async () => {
    prismaMock.term.findUnique.mockResolvedValue(null);
    await expect(createClass(base)).rejects.toThrow("Term not found");
    expect(prismaMock.memberClass.create).not.toHaveBeenCalled();
  });

  it("only writes to a Google link owned by the member", async () => {
    prismaMock.userCalendarLink.findFirst.mockResolvedValue(null);
    await expect(
      createClass({ ...base, destination: { kind: "google-primary", linkId: "someone-elses" } }),
    ).rejects.toThrow("That calendar isn't connected to your account.");
    expect(prismaMock.userCalendarLink.findFirst).toHaveBeenCalledWith({
      where: { id: "someone-elses", userId: "ada", provider: "Google" },
      select: { id: true },
    });
    expect(gcal.createGoogleCalendarEvent).not.toHaveBeenCalled();
    expect(prismaMock.memberClass.create).not.toHaveBeenCalled();
  });

  it("creates a recurring Google event per meeting on the dedicated calendar and records the ids", async () => {
    await createClass({
      ...base,
      includeXHour: true,
      destination: { kind: "google-dedicated", linkId: "L1" },
    });
    expect(gcal.getOrCreateNamedCalendar).toHaveBeenCalledWith("L1", "Classes");
    expect(gcal.createGoogleCalendarEvent).toHaveBeenCalledTimes(2);
    const [main, x] = gcal.createGoogleCalendarEvent.mock.calls.map((c) => c[0]);
    expect(main).toMatchObject({
      linkId: "L1",
      calendarId: "classes-cal",
      summary: "COSC 52",
      location: "Kemeny Hall 008",
      timeZone: "America/New_York",
      attendees: [],
    });
    expect(main.recurrenceRule).toMatch(/^FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=/);
    expect(x.summary).toBe("COSC 52 · X-hour");
    expect(x.description).toBe("COSC 52");
    expect(main.description).toBeUndefined();
    expect(x.recurrenceRule).toMatch(/BYDAY=TH/);
    expect(prismaMock.memberClass.create.mock.calls[0][0].data).toMatchObject({
      storage: "Google",
      linkId: "L1",
      calendarId: "classes-cal",
      googleEventIds: ["ev1", "ev2"],
    });
  });

  it("passes an undefined location to Google when the class has none", async () => {
    await createClass({ ...base, location: null, destination: { kind: "google-calendar", linkId: "L1", calendarId: "c9" } });
    expect(gcal.createGoogleCalendarEvent.mock.calls[0][0].location).toBeUndefined();
    expect(gcal.createGoogleCalendarEvent.mock.calls[0][0].calendarId).toBe("c9");
  });

  it("resolves the real primary calendar id, falling back to 'primary' if listing fails", async () => {
    await createClass({ ...base, destination: { kind: "google-primary", linkId: "L1" } });
    expect(prismaMock.memberClass.create.mock.calls[0][0].data.calendarId).toBe("ada@example.edu");

    gcal.listCalendarsForLink.mockRejectedValue(new Error("boom"));
    await createClass({ ...base, destination: { kind: "google-primary", linkId: "L1" } });
    expect(prismaMock.memberClass.create.mock.calls[1][0].data.calendarId).toBe("primary");
  });

  describe("making the calendar visible in DALI", () => {
    const dest = { kind: "google-calendar", linkId: "L1", calendarId: "c9" } as const;

    it("subscribes and adds the calendar to subCalendarIds", async () => {
      await createClass({ ...base, destination: dest });
      expect(gcal.subscribeCalendarForLink).toHaveBeenCalledWith("L1", "c9");
      expect(prismaMock.userCalendarLink.update).toHaveBeenCalledWith({
        where: { id: "L1" },
        data: { subCalendarIds: ["already", "c9"] },
      });
    });

    it("seeds the real primary first when the set was empty so it stays visible", async () => {
      prismaMock.userCalendarLink.findUnique.mockResolvedValue({ subCalendarIds: [] });
      await createClass({ ...base, destination: dest });
      expect(prismaMock.userCalendarLink.update.mock.calls[0][0].data.subCalendarIds).toEqual(["ada@example.edu", "c9"]);
    });

    it("does not rewrite when already present, and tolerates a subscribe failure", async () => {
      prismaMock.userCalendarLink.findUnique.mockResolvedValue({ subCalendarIds: ["c9"] });
      gcal.subscribeCalendarForLink.mockRejectedValue(new Error("already subscribed"));
      await createClass({ ...base, destination: dest });
      expect(prismaMock.userCalendarLink.update).not.toHaveBeenCalled();
      expect(prismaMock.memberClass.create).toHaveBeenCalled();
    });
  });
});

describe("updateClass", () => {
  const googleRow = {
    id: "c1",
    userId: "ada",
    storage: "Google",
    linkId: "L1",
    calendarId: "classes-cal",
    googleEventIds: ["old1", "old2"],
  };

  it("only finds the class when it belongs to the acting user", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue(null);
    await expect(updateClass("c1", { ...base, userId: "grace" })).rejects.toThrow("Class not found");
    expect(prismaMock.memberClass.findFirst).toHaveBeenCalledWith({ where: { id: "c1", userId: "grace" } });
    expect(prismaMock.memberClass.update).not.toHaveBeenCalled();
    expect(gcal.deleteGoogleCalendarEvent).not.toHaveBeenCalled();
  });

  it("moving a Google class to DALI-only deletes its events (best-effort) and rewrites the row", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue(googleRow);
    gcal.deleteGoogleCalendarEvent.mockRejectedValueOnce(new Error("gone"));
    await updateClass("c1", { ...base, title: "COSC 52 renamed" });
    expect(gcal.deleteGoogleCalendarEvent.mock.calls.map((c) => c[0])).toEqual([
      { linkId: "L1", calendarId: "classes-cal", eventId: "old1" },
      { linkId: "L1", calendarId: "classes-cal", eventId: "old2" },
    ]);
    expect(prismaMock.memberClass.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: expect.objectContaining({ title: "COSC 52 renamed", storage: "Local", linkId: null, calendarId: null, googleEventIds: [] }),
    });
    expect(markCalendarChanged).toHaveBeenCalledWith("ada");
  });

  describe("on the same Google calendar", () => {
    const dest = { kind: "google-dedicated", linkId: "L1" } as const;
    const stored = {
      ...googleRow,
      meetings: [
        { kind: "main", days: [1, 3, 5], startMin: 610, endMin: 675 },
        { kind: "xhour", days: [4], startMin: 735, endMin: 785 },
      ],
    };

    it("edits the existing events in place so changes made in Google survive", async () => {
      prismaMock.memberClass.findFirst.mockResolvedValue(stored);
      await updateClass("c1", { ...base, title: "COSC 52 renamed", includeXHour: true, location: null, destination: dest });
      expect(gcal.deleteGoogleCalendarEvent).not.toHaveBeenCalled();
      expect(gcal.createGoogleCalendarEvent).not.toHaveBeenCalled();
      const [main, x] = gcal.patchGoogleCalendarEvent.mock.calls.map((c) => c[0]);
      expect(main).toMatchObject({ linkId: "L1", calendarId: "classes-cal", eventId: "old1", summary: "COSC 52 renamed", location: null });
      expect(main.recurrenceRule).toMatch(/BYDAY=MO,WE,FR/);
      expect(x).toMatchObject({ eventId: "old2", summary: "COSC 52 renamed · X-hour" });
      expect(prismaMock.memberClass.update.mock.calls[0][0].data).toMatchObject({ storage: "Google", googleEventIds: ["old1", "old2"] });
    });

    it("deletes events for meetings the class no longer has", async () => {
      prismaMock.memberClass.findFirst.mockResolvedValue(stored);
      await updateClass("c1", { ...base, includeXHour: false, destination: dest });
      expect(gcal.patchGoogleCalendarEvent.mock.calls.map((c) => c[0].eventId)).toEqual(["old1"]);
      expect(gcal.deleteGoogleCalendarEvent.mock.calls.map((c) => c[0].eventId)).toEqual(["old2"]);
      expect(prismaMock.memberClass.update.mock.calls[0][0].data.googleEventIds).toEqual(["old1"]);
    });

    it("creates an event for a meeting it didn't have", async () => {
      prismaMock.memberClass.findFirst.mockResolvedValue({ ...stored, meetings: [stored.meetings[0]], googleEventIds: ["old1"] });
      await updateClass("c1", { ...base, includeXHour: true, destination: dest });
      expect(gcal.patchGoogleCalendarEvent.mock.calls.map((c) => c[0].eventId)).toEqual(["old1"]);
      expect(gcal.createGoogleCalendarEvent.mock.calls[0][0].summary).toBe("COSC 52 · X-hour");
      expect(prismaMock.memberClass.update.mock.calls[0][0].data.googleEventIds).toEqual(["old1", "ev1"]);
    });

    it("re-creates an event someone deleted in Google", async () => {
      prismaMock.memberClass.findFirst.mockResolvedValue({ ...stored, meetings: [stored.meetings[0]], googleEventIds: ["old1"] });
      gcal.patchGoogleCalendarEvent.mockRejectedValueOnce(new Error("Google events.patch failed (404): Not Found"));
      await updateClass("c1", { ...base, destination: dest });
      expect(prismaMock.memberClass.update.mock.calls[0][0].data.googleEventIds).toEqual(["ev1"]);
    });

    it("surfaces other Google errors instead of making a duplicate", async () => {
      prismaMock.memberClass.findFirst.mockResolvedValue(stored);
      gcal.patchGoogleCalendarEvent.mockRejectedValueOnce(new Error("Google events.patch failed (500): boom"));
      await expect(updateClass("c1", { ...base, destination: dest })).rejects.toThrow("(500)");
      expect(gcal.createGoogleCalendarEvent).not.toHaveBeenCalled();
      expect(prismaMock.memberClass.update).not.toHaveBeenCalled();
    });

    it("moves to a different calendar by deleting and re-creating", async () => {
      prismaMock.memberClass.findFirst.mockResolvedValue(stored);
      await updateClass("c1", { ...base, destination: { kind: "google-calendar", linkId: "L1", calendarId: "c9" } });
      expect(gcal.patchGoogleCalendarEvent).not.toHaveBeenCalled();
      expect(gcal.deleteGoogleCalendarEvent.mock.calls.map((c) => c[0].eventId)).toEqual(["old1", "old2"]);
      expect(gcal.createGoogleCalendarEvent.mock.calls[0][0].calendarId).toBe("c9");
    });
  });

  it("keeps the class's current X-hour choice when none is given", async () => {
    const xhour = { kind: "xhour", days: [4], startMin: 735, endMin: 785 };
    prismaMock.memberClass.findFirst.mockResolvedValue({ ...googleRow, storage: "Local", meetings: [xhour], googleEventIds: [] });
    const { includeXHour: _x, ...noChoice } = base;
    await updateClass("c1", noChoice);
    expect(prismaMock.memberClass.update.mock.calls[0][0].data.meetings.map((m: { kind: string }) => m.kind)).toEqual(["main", "xhour"]);

    prismaMock.memberClass.findFirst.mockResolvedValue({ ...googleRow, storage: "Local", meetings: [], googleEventIds: [] });
    await updateClass("c1", noChoice);
    expect(prismaMock.memberClass.update.mock.calls[1][0].data.meetings.map((m: { kind: string }) => m.kind)).toEqual(["main"]);
  });

  it("does not delete anything for a Local row", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue({ ...googleRow, storage: "Local", linkId: null, googleEventIds: [] });
    await updateClass("c1", base);
    expect(gcal.deleteGoogleCalendarEvent).not.toHaveBeenCalled();
  });

  it("validates meetings before tearing down Google events", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue(googleRow);
    await expect(updateClass("c1", { ...base, periodCode: "nope" })).rejects.toThrow("no meeting times");
    expect(gcal.deleteGoogleCalendarEvent).not.toHaveBeenCalled();
  });
});

describe("removeClass", () => {
  it("rejects a class the user does not own", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue(null);
    await expect(removeClass("grace", "c1")).rejects.toThrow("Class not found");
    expect(prismaMock.memberClass.findFirst).toHaveBeenCalledWith({ where: { id: "c1", userId: "grace" } });
    expect(prismaMock.memberClass.delete).not.toHaveBeenCalled();
  });

  it("deletes Google events then the row, and marks the calendar changed", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue({
      storage: "Google", linkId: "L1", calendarId: null, googleEventIds: ["e1"],
    });
    await removeClass("ada", "c1");
    expect(gcal.deleteGoogleCalendarEvent).toHaveBeenCalledWith({ linkId: "L1", calendarId: undefined, eventId: "e1" });
    expect(prismaMock.memberClass.delete).toHaveBeenCalledWith({ where: { id: "c1" } });
    expect(markCalendarChanged).toHaveBeenCalledWith("ada");
  });

  it("still deletes the row when Google deletion fails", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue({
      storage: "Google", linkId: "L1", calendarId: "c", googleEventIds: ["e1"],
    });
    gcal.deleteGoogleCalendarEvent.mockRejectedValue(new Error("403"));
    await removeClass("ada", "c1");
    expect(prismaMock.memberClass.delete).toHaveBeenCalled();
  });
});

describe("refreshClass", () => {
  const row = {
    id: "c1",
    userId: "ada",
    termId: "t1",
    title: "COSC 52",
    periodCode: "10",
    meetings: [{ kind: "main", days: [1, 3, 5], startMin: 610, endMin: 675 }],
    storage: "Local",
    linkId: null,
    calendarId: null,
    googleEventIds: [],
    offeringCrn: "12345",
  };

  it("rejects a class the user does not own", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue(null);
    await expect(refreshClass("grace", "c1")).rejects.toThrow("Class not found");
  });

  it("rejects a class that was not added from the timetable", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue({ ...row, offeringCrn: null });
    await expect(refreshClass("ada", "c1")).rejects.toThrow("This class wasn't added from the timetable.");
  });

  it("rejects when the section left the timetable", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue(row);
    prismaMock.courseOffering.findUnique.mockResolvedValue(null);
    await expect(refreshClass("ada", "c1")).rejects.toThrow("This section is no longer in the timetable.");
    expect(prismaMock.courseOffering.findUnique).toHaveBeenCalledWith({
      where: { termId_crn: { termId: "t1", crn: "12345" } },
    });
  });

  it("re-applies the fresh period and location, keeping title and the x-hour choice", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue({
      ...row,
      meetings: [
        { kind: "main", days: [1, 3, 5], startMin: 610, endMin: 675 },
        { kind: "xhour", days: [4], startMin: 735, endMin: 785 },
      ],
    });
    prismaMock.courseOffering.findUnique.mockResolvedValue({
      periodCode: "2", building: "Carson", room: " L01 ", subject: "COSC", number: "52", section: "02",
    });
    await refreshClass("ada", "c1");
    const { data } = prismaMock.memberClass.update.mock.calls[0][0];
    expect(data).toMatchObject({
      title: "COSC 52",
      periodCode: "2",
      location: "Carson L01",
      offeringCrn: "12345",
      subject: "COSC",
      courseNumber: "52",
      section: "02",
      storage: "Local",
    });
    expect(data.meetings.map((m: { kind: string }) => m.kind)).toEqual(["main", "xhour"]);
    expect(data.meetings[0].startMin).toBe(14 * 60 + 10);
  });

  it("keeps the current period when the fresh code can't be expanded, and nulls an empty location", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue(row);
    prismaMock.courseOffering.findUnique.mockResolvedValue({
      periodCode: "ARR", building: null, room: null, subject: "COSC", number: "52", section: "01",
    });
    await refreshClass("ada", "c1");
    const { data } = prismaMock.memberClass.update.mock.calls[0][0];
    expect(data.periodCode).toBe("10");
    expect(data.location).toBeNull();
  });

  it("keeps custom meetings for a custom class whose period isn't expandable", async () => {
    const custom = [{ kind: "main", days: [2], startMin: 600, endMin: 660 }];
    prismaMock.memberClass.findFirst.mockResolvedValue({ ...row, periodCode: null, meetings: custom });
    prismaMock.courseOffering.findUnique.mockResolvedValue({
      periodCode: null, building: "Carson", room: "1", subject: "S", number: "1", section: "1",
    });
    await refreshClass("ada", "c1");
    const { data } = prismaMock.memberClass.update.mock.calls[0][0];
    expect(data.periodCode).toBeNull();
    expect(data.meetings).toEqual(custom);
  });

  it("updates the Google events in place on the saved calendar", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue({
      ...row, storage: "Google", linkId: "L1", calendarId: "classes-cal", googleEventIds: ["old"],
    });
    prismaMock.courseOffering.findUnique.mockResolvedValue({
      periodCode: "10", building: "Carson", room: "1", subject: "COSC", number: "52", section: "01",
    });
    await refreshClass("ada", "c1");
    expect(gcal.deleteGoogleCalendarEvent).not.toHaveBeenCalled();
    expect(gcal.patchGoogleCalendarEvent.mock.calls[0][0]).toMatchObject({ linkId: "L1", calendarId: "classes-cal", eventId: "old", location: "Carson 1" });
  });

  it("falls back to 'primary' for a Google row without a stored calendar id", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue({
      ...row, storage: "Google", linkId: "L1", calendarId: null, googleEventIds: [],
    });
    prismaMock.courseOffering.findUnique.mockResolvedValue({
      periodCode: "10", building: null, room: null, subject: "COSC", number: "52", section: "01",
    });
    await refreshClass("ada", "c1");
    expect(gcal.createGoogleCalendarEvent.mock.calls[0][0].calendarId).toBe("primary");
  });
});

describe("toMemberClassDTO", () => {
  const link = {
    id: "L1",
    provider: "Google",
    displayName: "Ada L",
    externalEmail: "ada@example.edu",
    subCalendars: [{ id: "c9", summary: "School", primary: false }],
  } as unknown as CalendarLinkDTO;
  const row = {
    id: "c1", title: "T", periodCode: "10", meetings: null, location: null, storage: "Google",
    linkId: "L1", calendarId: "c9", termId: "t1", offeringCrn: null, subject: null, courseNumber: null, section: null,
  };

  it("labels Local classes as DALI only and coerces unknown storage to Local", () => {
    const dto = toMemberClassDTO({ ...row, storage: "Local", linkId: null, calendarId: null }, [link]);
    expect(dto.destinationLabel).toBe("In DALI only");
    expect(toMemberClassDTO({ ...row, storage: "weird" }, [link]).storage).toBe("Local");
  });

  it("labels Google classes by account and sub-calendar, with Primary and fallbacks", () => {
    expect(toMemberClassDTO(row, [link]).destinationLabel).toBe("Ada L · School");
    expect(toMemberClassDTO({ ...row, calendarId: "primary" }, [link]).destinationLabel).toBe("Ada L · Primary");
    expect(toMemberClassDTO({ ...row, calendarId: null }, [link]).destinationLabel).toBe("Ada L · Primary");
    expect(toMemberClassDTO({ ...row, calendarId: "unlisted" }, [link]).destinationLabel).toBe("Ada L · Classes");
    expect(toMemberClassDTO(row, [{ ...link, displayName: null } as unknown as CalendarLinkDTO]).destinationLabel).toBe("ada@example.edu · School");
    expect(toMemberClassDTO(row, []).destinationLabel).toBe("Google · Classes");
  });

  it("defaults null meetings to an empty list", () => {
    expect(toMemberClassDTO(row, [link]).meetings).toEqual([]);
  });
});

describe("buildClassDestinations", () => {
  it("offers a dedicated calendar plus each sub-calendar, labelling the primary", () => {
    const links = [
      {
        id: "L1", provider: "Google", displayName: "Ada L", externalEmail: "ada@example.edu",
        subCalendars: [
          { id: "p", summary: "ada@example.edu", primary: true },
          { id: "s", summary: "School", primary: false },
        ],
      },
    ] as unknown as CalendarLinkDTO[];
    expect(buildClassDestinations(links)).toEqual([
      { kind: "google-dedicated", linkId: "L1", label: "Ada L · Classes calendar" },
      { kind: "google-calendar", linkId: "L1", calendarId: "p", label: "Ada L · Primary" },
      { kind: "google-calendar", linkId: "L1", calendarId: "s", label: "Ada L · School" },
    ]);
  });

  it("falls back to a primary option when sub-calendars are unknown, skips non-Google, and has no local option", () => {
    const links = [
      { id: "L1", provider: "Google", displayName: null, externalEmail: "ada@example.edu", subCalendars: [] },
      { id: "L2", provider: "Microsoft", displayName: "X", externalEmail: "x@example.edu" },
    ] as unknown as CalendarLinkDTO[];
    const out = buildClassDestinations(links);
    expect(out).toEqual([
      { kind: "google-dedicated", linkId: "L1", label: "ada@example.edu · Classes calendar" },
      { kind: "google-primary", linkId: "L1", label: "ada@example.edu · Primary" },
    ]);
    expect(buildClassDestinations([])).toEqual([]);
  });
});

const sess = (over: Record<string, unknown> = {}) => ({
  days: [1, 3, 5],
  startMin: 610,
  endMin: 675,
  isXHour: false,
  building: "Kemeny",
  room: "008",
  startDate: "2026-09-21T04:00:00Z",
  endDate: "2026-11-13T05:00:00Z",
  ...over,
});
const xsess = sess({ days: [4], startMin: 735, endMin: 785, isXHour: true, room: "009" });

describe("classes from timetable sessions", () => {
  const withOffering = { ...base, periodCode: null, offeringCrn: "12345" };

  it("builds meetings from the sessions, with each room and the section dates", async () => {
    prismaMock.courseOffering.findUnique.mockResolvedValue({ periodCode: "10", sessions: [sess(), xsess] });
    await createClass({ ...withOffering, includeXHour: true });
    expect(prismaMock.memberClass.create.mock.calls[0][0].data.meetings).toEqual([
      { kind: "main", days: [1, 3, 5], startMin: 610, endMin: 675, location: "Kemeny 008", startDate: "2026-09-21T04:00:00Z", endDate: "2026-11-13T05:00:00Z" },
      { kind: "xhour", days: [4], startMin: 735, endMin: 785, location: "Kemeny 009", startDate: "2026-09-21T04:00:00Z", endDate: "2026-11-13T05:00:00Z" },
    ]);
  });

  it("leaves the x-hour out unless asked", async () => {
    prismaMock.courseOffering.findUnique.mockResolvedValue({ periodCode: "10", sessions: [sess(), xsess] });
    await createClass({ ...withOffering, includeXHour: false });
    expect(prismaMock.memberClass.create.mock.calls[0][0].data.meetings).toHaveLength(1);
  });

  it("creates Google events with each meeting's room and section dates", async () => {
    prismaMock.courseOffering.findUnique.mockResolvedValue({ periodCode: "10", sessions: [sess(), xsess] });
    await createClass({ ...withOffering, includeXHour: true, destination: { kind: "google-dedicated", linkId: "L1" } });
    const calls = gcal.createGoogleCalendarEvent.mock.calls.map((c) => c[0]);
    expect(calls.map((c) => c.location)).toEqual(["Kemeny 008", "Kemeny 009"]);
    expect(calls[0].recurrenceRule).toBe("FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261113T235959Z");
    expect(calls[0].startIso).toBe("2026-09-21T14:10:00.000Z");
  });

  it("uses the period table when the picked period differs from the section's", async () => {
    prismaMock.courseOffering.findUnique.mockResolvedValue({ periodCode: "11", sessions: [sess()] });
    await createClass({ ...withOffering, periodCode: "10" });
    expect(prismaMock.memberClass.create.mock.calls[0][0].data.meetings[0]).toMatchObject({ startMin: 610 });
    expect(prismaMock.memberClass.create.mock.calls[0][0].data.meetings[0].location).toBeUndefined();
  });

  it("rejects an arranged section with no meeting times", async () => {
    prismaMock.courseOffering.findUnique.mockResolvedValue({ periodCode: "AR", sessions: [] });
    await expect(createClass(withOffering)).rejects.toThrow("This class has no meeting times.");
  });

  it("refresh rebuilds meetings from sessions even for a period outside the table", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue({
      id: "c1", userId: "ada", termId: "t1", title: "T", periodCode: "10",
      meetings: [{ kind: "main", days: [1], startMin: 1, endMin: 2 }], storage: "Local", linkId: null,
      calendarId: null, googleEventIds: [], offeringCrn: "12345",
    });
    prismaMock.courseOffering.findUnique.mockResolvedValue({
      periodCode: "AR", building: "Kemeny", room: "008", subject: "COSC", number: "52", section: "01", sessions: [sess()],
    });
    await refreshClass("ada", "c1");
    const data = prismaMock.memberClass.update.mock.calls[0][0].data;
    expect(data.periodCode).toBeNull();
    expect(data.meetings[0]).toMatchObject({ startMin: 610, location: "Kemeny 008" });
  });

  it("refresh clears the kept fingerprint and marks the change notice read", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue({
      id: "c1", userId: "ada", termId: "t1", title: "T", periodCode: "10",
      meetings: [{ kind: "main", days: [1], startMin: 1, endMin: 2 }], storage: "Local", linkId: null,
      calendarId: null, googleEventIds: [], offeringCrn: "12345", keptOfferingFingerprint: "abc",
    });
    prismaMock.courseOffering.findUnique.mockResolvedValue({
      periodCode: "10", building: null, room: null, subject: "COSC", number: "52", section: "01", sessions: [sess()],
    });
    prismaMock.notification.updateMany.mockResolvedValue({ count: 1 });
    await refreshClass("ada", "c1");
    expect(prismaMock.memberClass.update).toHaveBeenLastCalledWith({ where: { id: "c1" }, data: { keptOfferingFingerprint: null } });
    expect(prismaMock.notification.updateMany).toHaveBeenCalledWith({
      where: { recipientUserId: "ada", readAt: null, eventType: "class.schedule_changed", memberClassId: "c1" },
      data: { readAt: expect.any(Date) },
    });
    expect(publishNotificationChange).toHaveBeenCalledWith(["ada"]);
  });
});

describe("keepClassVersion", () => {
  const stored = [{ kind: "main", days: [1, 3, 5], startMin: 610, endMin: 675, location: "Kemeny 007" }];
  const row = { id: "c1", userId: "ada", termId: "t1", offeringCrn: "12345", meetings: stored, keptOfferingFingerprint: null };

  it("stores the fingerprint of the version being dismissed and marks its notice read", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue(row);
    prismaMock.courseOffering.findUnique.mockResolvedValue({ sessions: [sess()] });
    await keepClassVersion("ada", "c1");
    expect(prismaMock.memberClass.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { keptOfferingFingerprint: expect.stringMatching(/^[0-9a-f]{12}$/) },
    });
    expect(prismaMock.notification.updateMany).toHaveBeenCalled();
  });

  it("is a no-op when this exact version was already kept", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValueOnce(row);
    prismaMock.courseOffering.findUnique.mockResolvedValue({ sessions: [sess()] });
    await keepClassVersion("ada", "c1");
    const kept = prismaMock.memberClass.update.mock.calls[0][0].data.keptOfferingFingerprint;
    prismaMock.memberClass.update.mockClear();
    prismaMock.memberClass.findFirst.mockResolvedValueOnce({ ...row, keptOfferingFingerprint: kept });
    await keepClassVersion("ada", "c1");
    expect(prismaMock.memberClass.update).not.toHaveBeenCalled();
  });

  it("only touches the member's own class", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue(null);
    await expect(keepClassVersion("grace", "c1")).rejects.toThrow("Class not found");
    expect(prismaMock.memberClass.findFirst).toHaveBeenCalledWith({ where: { id: "c1", userId: "grace" } });
  });

  it("rejects a class that was not added from the timetable or left it", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue({ ...row, offeringCrn: null });
    await expect(keepClassVersion("ada", "c1")).rejects.toThrow("wasn't added from the timetable");
    prismaMock.memberClass.findFirst.mockResolvedValue(row);
    prismaMock.courseOffering.findUnique.mockResolvedValue(null);
    await expect(keepClassVersion("ada", "c1")).rejects.toThrow("no longer in the timetable");
  });

  it("rejects when the class already matches the timetable", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue({ ...row, meetings: [{ ...stored[0], location: "Kemeny 008" }] });
    prismaMock.courseOffering.findUnique.mockResolvedValue({ sessions: [sess()] });
    await expect(keepClassVersion("ada", "c1")).rejects.toThrow("already matches");
    expect(prismaMock.memberClass.update).not.toHaveBeenCalled();
  });
});

describe("loadPendingChanges", () => {
  it("compares each class with its own term's section and skips manual classes", async () => {
    prismaMock.courseOffering.findMany.mockResolvedValue([
      { termId: "t1", crn: "1", sessions: [sess({ room: "105" })] },
    ]);
    const out = await loadPendingChanges([
      { id: "a", termId: "t1", periodCode: null, offeringCrn: "1", meetings: [{ kind: "main", days: [1, 3, 5], startMin: 610, endMin: 675, location: "Kemeny 008" }], keptOfferingFingerprint: null },
      { id: "b", termId: "t1", periodCode: null, offeringCrn: null, meetings: [], keptOfferingFingerprint: null },
      { id: "c", termId: "t1", periodCode: null, offeringCrn: "gone", meetings: [], keptOfferingFingerprint: null },
    ]);
    expect(out.get("a")?.pendingChange?.kinds).toEqual(["room"]);
    expect(out.has("b")).toBe(false);
    expect(out.has("c")).toBe(false);
  });

  it("does not query when no class came from the timetable", async () => {
    expect((await loadPendingChanges([])).size).toBe(0);
    expect(prismaMock.courseOffering.findMany).not.toHaveBeenCalled();
  });
});

describe("term opt-out and reminders", () => {
  it("opting out records it and clears the reminder card; undo removes it", async () => {
    prismaMock.term.findUnique.mockResolvedValue({ code: "27W" });
    expect(await optOutOfClassTerm("ada", "t1", true)).toEqual({ code: "27W" });
    expect(prismaMock.memberClassTermOptOut.upsert).toHaveBeenCalledWith({
      where: { userId_termId: { userId: "ada", termId: "t1" } },
      create: { userId: "ada", termId: "t1" },
      update: {},
    });
    expect(prismaMock.notification.updateMany).toHaveBeenCalledWith({
      where: { recipientUserId: "ada", readAt: null, eventType: "class.add_reminder", termId: "t1" },
      data: { readAt: expect.any(Date) },
    });

    await optOutOfClassTerm("ada", "t1", false);
    expect(prismaMock.memberClassTermOptOut.deleteMany).toHaveBeenCalledWith({ where: { userId: "ada", termId: "t1" } });
  });

  it("rejects an unknown term", async () => {
    prismaMock.term.findUnique.mockResolvedValue(null);
    await expect(optOutOfClassTerm("ada", "nope", true)).rejects.toThrow("Term not found");
  });

  it("adding a class clears that term's add-classes reminder", async () => {
    await createClass(base);
    expect(prismaMock.notification.updateMany).toHaveBeenCalledWith({
      where: { recipientUserId: "ada", readAt: null, eventType: "class.add_reminder", termId: "t1" },
      data: { readAt: expect.any(Date) },
    });
  });
});

describe("toMemberClassDTO pending change", () => {
  it("carries the pending change and kept flag", () => {
    const row = {
      id: "c1", title: "T", periodCode: "10", meetings: null, location: null, storage: "Local",
      linkId: null, calendarId: null, termId: "t1", offeringCrn: null, subject: null, courseNumber: null, section: null,
    };
    expect(toMemberClassDTO(row, [])).toMatchObject({ pendingChange: null, kept: false });
    const meta = { xHour: null, level: null, sectionType: null, sectionDates: null };
    const change = { pendingChange: { kinds: ["room" as const], summary: "s", offeringFingerprint: "f" }, kept: false, ...meta };
    expect(toMemberClassDTO(row, [], change).pendingChange).toEqual(change.pendingChange);
    expect(toMemberClassDTO(row, [], { pendingChange: null, kept: true, ...meta }).kept).toBe(true);
  });

  it("carries the section's level, type and own dates", () => {
    const row = {
      id: "c1", title: "T", periodCode: null, meetings: [], location: null, storage: "Local",
      linkId: null, calendarId: null, termId: "t1", offeringCrn: "1", subject: null, courseNumber: null, section: null,
    };
    expect(toMemberClassDTO(row, [])).toMatchObject({ level: null, sectionType: null, sectionDates: null });
    const dto = toMemberClassDTO(row, [], {
      pendingChange: null,
      kept: false,
      xHour: null,
      level: "Grad",
      sectionType: "Seminar",
      sectionDates: { startDate: "2027-01-11", endDate: "2027-03-05" },
    });
    expect(dto).toMatchObject({ level: "Grad", sectionType: "Seminar", sectionDates: { startDate: "2027-01-11", endDate: "2027-03-05" } });
  });
});

describe("sectionDatesIfDifferent", () => {
  const term = { startDate: new Date("2027-01-05T00:00:00.000Z"), endDate: new Date("2027-03-16T00:00:00.000Z") };

  it("is null when the section runs the whole term (Dartmouth sends Eastern midnight)", () => {
    expect(
      sectionDatesIfDifferent(
        { startDate: new Date("2027-01-05T05:00:00Z"), endDate: new Date("2027-03-16T04:00:00Z") },
        term,
      ),
    ).toBeNull();
  });

  it("returns the section's Eastern dates when they differ", () => {
    expect(
      sectionDatesIfDifferent(
        { startDate: new Date("2027-01-11T05:00:00Z"), endDate: new Date("2027-03-05T05:00:00Z") },
        term,
      ),
    ).toEqual({ startDate: "2027-01-11", endDate: "2027-03-05" });
  });

  it("is null when the section has no dates", () => {
    expect(sectionDatesIfDifferent({ startDate: null, endDate: null }, term)).toBeNull();
  });
});

describe("setClassXHour", () => {
  const main = { kind: "main", days: [1, 3, 5], startMin: 610, endMin: 675 };
  const xhour = { kind: "xhour", days: [4], startMin: 735, endMin: 785 };
  const row = {
    id: "c1", userId: "ada", termId: "t1", title: "COSC 52 Full-Stack Web Development", subject: "COSC", courseNumber: "052",
    periodCode: "10", location: "Kemeny 008", offeringCrn: null, storage: "Google", linkId: "L1", calendarId: "classes-cal",
    meetings: [main], googleEventIds: ["e-main"],
  };

  it("only touches the member's own class", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue(null);
    await expect(setClassXHour("grace", "c1", true)).rejects.toThrow("Class not found");
    expect(prismaMock.memberClass.findFirst).toHaveBeenCalledWith({ where: { id: "c1", userId: "grace" } });
  });

  it("adds only the X-hour event, leaving the lecture event alone", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue(row);
    await setClassXHour("ada", "c1", true);
    expect(gcal.patchGoogleCalendarEvent).not.toHaveBeenCalled();
    expect(gcal.deleteGoogleCalendarEvent).not.toHaveBeenCalled();
    expect(gcal.createGoogleCalendarEvent).toHaveBeenCalledTimes(1);
    expect(gcal.createGoogleCalendarEvent.mock.calls[0][0]).toMatchObject({
      linkId: "L1", calendarId: "classes-cal", summary: "COSC 52 · X-hour", description: "COSC 52 Full-Stack Web Development", location: "Kemeny 008",
    });
    expect(gcal.createGoogleCalendarEvent.mock.calls[0][0].recurrenceRule).toMatch(/BYDAY=TH/);
    expect(prismaMock.memberClass.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { meetings: [main, expect.objectContaining({ kind: "xhour", days: [4] })], googleEventIds: ["e-main", "ev1"] },
    });
    expect(markCalendarChanged).toHaveBeenCalledWith("ada");
  });

  it("uses the section's own X-hour and room from the timetable", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue({ ...row, periodCode: null, offeringCrn: "12345" });
    prismaMock.courseOffering.findUnique.mockResolvedValue({ sessions: [sess(), xsess] });
    await setClassXHour("ada", "c1", true);
    expect(gcal.createGoogleCalendarEvent.mock.calls[0][0].location).toBe("Kemeny 009");
  });

  it("removes only the X-hour event", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue({ ...row, meetings: [main, xhour], googleEventIds: ["e-main", "e-x"] });
    await setClassXHour("ada", "c1", false);
    expect(gcal.deleteGoogleCalendarEvent.mock.calls.map((c) => c[0])).toEqual([{ linkId: "L1", calendarId: "classes-cal", eventId: "e-x" }]);
    expect(gcal.createGoogleCalendarEvent).not.toHaveBeenCalled();
    expect(prismaMock.memberClass.update).toHaveBeenCalledWith({ where: { id: "c1" }, data: { meetings: [main], googleEventIds: ["e-main"] } });
  });

  it("does nothing when the X-hour is already in the asked state", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue(row);
    await setClassXHour("ada", "c1", false);
    expect(prismaMock.memberClass.update).not.toHaveBeenCalled();
    expect(gcal.deleteGoogleCalendarEvent).not.toHaveBeenCalled();
  });

  it("rejects a class with no X-hour", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue({ ...row, periodCode: null });
    await expect(setClassXHour("ada", "c1", true)).rejects.toThrow("This class has no X-hour.");
    expect(prismaMock.memberClass.update).not.toHaveBeenCalled();
  });

  it("only updates the row for a DALI-only class", async () => {
    prismaMock.memberClass.findFirst.mockResolvedValue({ ...row, storage: "Local", linkId: null, calendarId: null, googleEventIds: [] });
    await setClassXHour("ada", "c1", true);
    expect(gcal.createGoogleCalendarEvent).not.toHaveBeenCalled();
    expect(prismaMock.memberClass.update.mock.calls[0][0].data.googleEventIds).toEqual([]);
  });
});

describe("toMemberClassDTO xHour", () => {
  const row = {
    id: "c1", title: "T", periodCode: "10", meetings: [], location: null, storage: "Local",
    linkId: null, calendarId: null, termId: "t1", offeringCrn: null, subject: null, courseNumber: null, section: null,
  };

  it("offers the period's X-hour when it isn't on the calendar", () => {
    expect(toMemberClassDTO(row, []).xHour).toMatchObject({ kind: "xhour", days: [4], startMin: 735 });
  });

  it("prefers the stored X-hour, then the section's", () => {
    const stored = { kind: "xhour", days: [2], startMin: 1, endMin: 2 };
    expect(toMemberClassDTO({ ...row, meetings: [stored] }, []).xHour).toEqual(stored);
    const fromSection = { kind: "xhour" as const, days: [3], startMin: 5, endMin: 6 };
    const change = { pendingChange: null, kept: false, xHour: fromSection, level: null, sectionType: null, sectionDates: null };
    expect(toMemberClassDTO(row, [], change).xHour).toEqual(fromSection);
  });

  it("is null for a custom class", () => {
    expect(toMemberClassDTO({ ...row, periodCode: null }, []).xHour).toBeNull();
  });
});
