import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  user: { findMany: vi.fn() },
  userEmail: { findMany: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma }));
vi.mock("~/lib/photo", () => ({
  resolvePhotoUrl: vi.fn(async (v: string | null) => (v ? `https://cdn.test/${v}` : null)),
}));
vi.mock("~/calendar/lib/general-calendar", () => ({
  isGeneralCalendarEvent: vi.fn((id: string) => id === "general@group.calendar.google.com"),
  generalCalendarName: vi.fn(() => "the DALI General Calendar"),
}));

import { resolvePhotoUrl } from "~/lib/photo";
import { eventPeopleEmails, loadAttendeePeople, organizerDisplayName } from "~/calendar/lib/attendee-people.server";
import { externalAttendees } from "~/calendar/lib/calendar-external.server";

const ada = {
  id: "u1",
  firstName: "Ada",
  lastName: "Lovelace",
  photoUrl: "uploads/ada.jpg",
  daliEmail: "ada.lovelace@dali.dartmouth.edu",
  dartmouthEmail: "ada.lovelace@dartmouth.edu",
  personalEmail: null,
  email: "ada.lovelace@dali.dartmouth.edu",
};

beforeEach(() => {
  vi.clearAllMocks();
  prisma.user.findMany.mockResolvedValue([]);
  prisma.userEmail.findMany.mockResolvedValue([]);
});

describe("eventPeopleEmails", () => {
  it("collects distinct lowercase addresses across organizers and guests", () => {
    expect(
      eventPeopleEmails([
        { organizerEmail: "Ada.Lovelace@dartmouth.edu", attendees: [{ email: "bo@example.com" }, {}] },
        { attendees: [{ email: "ada.lovelace@dartmouth.edu" }] },
      ]),
    ).toEqual(["ada.lovelace@dartmouth.edu", "bo@example.com"]);
  });
});

describe("loadAttendeePeople", () => {
  it("skips the database when there are no addresses", async () => {
    expect((await loadAttendeePeople([])).size).toBe(0);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it("matches on every address a member holds in one user query and one alias query", async () => {
    prisma.user.findMany.mockResolvedValue([ada]);
    const people = await loadAttendeePeople(["ada.lovelace@dartmouth.edu", "ada.lovelace@dali.dartmouth.edu", "bo@example.com"]);
    expect(prisma.user.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.userEmail.findMany).toHaveBeenCalledTimes(1);
    const or = prisma.user.findMany.mock.calls[0][0].where.OR;
    expect(or.map((c: Record<string, unknown>) => Object.keys(c)[0])).toEqual(["daliEmail", "dartmouthEmail", "personalEmail", "email"]);
    expect(people.get("ada.lovelace@dartmouth.edu")).toEqual({ name: "Ada Lovelace", photoUrl: "https://cdn.test/uploads/ada.jpg" });
    expect(people.get("ada.lovelace@dali.dartmouth.edu")?.name).toBe("Ada Lovelace");
    expect(people.has("bo@example.com")).toBe(false);
  });

  it("resolves each distinct member's photo once", async () => {
    prisma.user.findMany.mockResolvedValue([ada]);
    await loadAttendeePeople(["ada.lovelace@dartmouth.edu", "ada.lovelace@dali.dartmouth.edu"]);
    expect(resolvePhotoUrl).toHaveBeenCalledTimes(1);
  });

  it("matches an alias address through UserEmail", async () => {
    prisma.userEmail.findMany.mockResolvedValue([{ address: "ada.l.26@dartmouth.edu", user: ada }]);
    const people = await loadAttendeePeople(["ada.l.26@dartmouth.edu"]);
    expect(people.get("ada.l.26@dartmouth.edu")?.name).toBe("Ada Lovelace");
  });

  it("does not claim addresses nobody asked about", async () => {
    prisma.user.findMany.mockResolvedValue([ada]);
    const people = await loadAttendeePeople(["ada.lovelace@dartmouth.edu"]);
    expect([...people.keys()]).toEqual(["ada.lovelace@dartmouth.edu"]);
  });

  it("leaves a member with no name unmatched so the guest keeps Google's label", async () => {
    prisma.user.findMany.mockResolvedValue([{ ...ada, firstName: "", lastName: "" }]);
    expect((await loadAttendeePeople(["ada.lovelace@dartmouth.edu"])).size).toBe(0);
  });

  it("gives a member with no photo a null photoUrl", async () => {
    prisma.user.findMany.mockResolvedValue([{ ...ada, photoUrl: null }]);
    const people = await loadAttendeePeople(["ada.lovelace@dartmouth.edu"]);
    expect(people.get("ada.lovelace@dartmouth.edu")?.photoUrl).toBeNull();
  });
});

describe("externalAttendees", () => {
  const people = new Map([["ada.lovelace@dartmouth.edu", { name: "Ada Lovelace", photoUrl: "https://cdn.test/a.jpg" }]]);
  const guests = [
    { name: "ada.lovelace@dartmouth.edu", email: "Ada.Lovelace@dartmouth.edu", responseStatus: "accepted" as const, organizer: true },
    { name: "Bo Diddley", email: "bo@example.com", responseStatus: "needsAction" as const, optional: true },
    { name: "cy@example.com", email: "cy@example.com", responseStatus: "declined" as const },
    { name: "Guest", responseStatus: "tentative" as const },
  ];

  it("swaps a member's name and adds their photo, and keeps the address", () => {
    expect(externalAttendees(guests, people)?.[0]).toEqual({
      name: "Ada Lovelace",
      status: "Accepted",
      organizer: true,
      optional: undefined,
      email: "Ada.Lovelace@dartmouth.edu",
      photoUrl: "https://cdn.test/a.jpg",
    });
  });

  it("keeps Google's display name for a non-member and sets no photoUrl", () => {
    const bo = externalAttendees(guests, people)?.[1];
    expect(bo).toMatchObject({ name: "Bo Diddley", email: "bo@example.com", status: "Pending", optional: true });
    expect(bo).not.toHaveProperty("photoUrl");
  });

  it("leaves an email-only guest's address as the name rather than inventing one", () => {
    expect(externalAttendees(guests, people)?.[2]).toMatchObject({ name: "cy@example.com", email: "cy@example.com" });
  });

  it("omits email when Google gave none and works without a people map", () => {
    const last = externalAttendees(guests)?.[3];
    expect(last).toMatchObject({ name: "Guest", status: "Tentative" });
    expect(last).not.toHaveProperty("email");
    expect(externalAttendees(undefined, people)).toBeUndefined();
  });
});

describe("organizerDisplayName", () => {
  const people = new Map([["ada.lovelace@dartmouth.edu", { name: "Ada Lovelace", photoUrl: null }]]);

  it("uses the member's full name over Google's label", () => {
    expect(
      organizerDisplayName({ organizerName: "ada.lovelace@dartmouth.edu", organizerEmail: "ada.lovelace@dartmouth.edu", calendarId: "primary" }, people),
    ).toBe("Ada Lovelace");
  });

  it("names the general calendar from its feed when the calendar itself organizes", () => {
    expect(
      organizerDisplayName(
        { organizerName: "DALI General Calendar", organizerEmail: "general@group.calendar.google.com", calendarId: "general@group.calendar.google.com" },
        people,
      ),
    ).toBe("the DALI General Calendar");
  });

  it("keeps Google's label for a non-member, email or name", () => {
    expect(organizerDisplayName({ organizerName: "Bo Diddley", organizerEmail: "bo@example.com", calendarId: "primary" }, people)).toBe("Bo Diddley");
    expect(organizerDisplayName({ organizerName: undefined, calendarId: "primary" }, people)).toBeUndefined();
  });
});
