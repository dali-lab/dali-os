import { describe, it, expect } from "vitest";
import { calendarAccess, calendarLinkErrorMessage, visibleLayers } from "~/calendar/lib/calendar-access";
import { DEFAULT_LAYER_VISIBILITY } from "~/calendar/lib/layers";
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

describe("visibleLayers", () => {
  const logged = { ...DEFAULT_LAYER_VISIBILITY, logged: true };

  it("turns off a saved timesheet layer for someone who can't log time", () => {
    expect(visibleLayers(logged, { canBookRooms: false, canLogTime: false }).logged).toBe(false);
  });

  it("leaves the saved layers alone for someone who can log time", () => {
    expect(visibleLayers(logged, { canBookRooms: true, canLogTime: true })).toBe(logged);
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
