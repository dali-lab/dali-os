import { describe, it, expect } from "vitest";
import { calendarAccess, calendarLinkErrorMessage, calendarTab } from "~/calendar/lib/calendar-access";
import type { RoleInstance } from "~/lib/roles";

const role = { assignmentType: "Instructor", roleRefId: "r1", label: "Instructor" } as unknown as RoleInstance;

describe("calendarAccess", () => {
  it("gives a lab member room booking and the timesheet", () => {
    expect(calendarAccess({ hasDirectory: true, myRoles: [] })).toEqual({ canBookRooms: true, canLogTime: true });
  });

  it("gives a non-member with no roles neither", () => {
    expect(calendarAccess({ hasDirectory: false, myRoles: [] })).toEqual({ canBookRooms: false, canLogTime: false });
  });

  it("keeps the timesheet for a non-member with a paid role, such as an outside instructor", () => {
    expect(calendarAccess({ hasDirectory: false, myRoles: [role] })).toEqual({ canBookRooms: false, canLogTime: true });
  });
});

describe("calendarTab", () => {
  it("opens the timesheet from its address, only for someone who can log time", () => {
    expect(calendarTab("timesheet", { canBookRooms: true, canLogTime: true })).toBe("timesheet");
    expect(calendarTab("timesheet", { canBookRooms: false, canLogTime: false })).toBe("calendar");
  });

  it("opens the calendar for no tab or an unknown one", () => {
    expect(calendarTab(null, { canBookRooms: true, canLogTime: true })).toBe("calendar");
    expect(calendarTab("schedule", { canBookRooms: true, canLogTime: true })).toBe("calendar");
  });
});

describe("calendarLinkErrorMessage", () => {
  it("explains when calendar connections aren't set up", () => {
    expect(calendarLinkErrorMessage("not_configured")).toMatch(/isn't available right now/);
  });

  it("falls back to a retry message for an unknown code", () => {
    expect(calendarLinkErrorMessage("toString")).toBe("Couldn't connect that Google account. Try again.");
  });
});
