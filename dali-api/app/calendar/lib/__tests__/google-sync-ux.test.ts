import { describe, expect, it } from "vitest";
import {
  describeContinuation,
  maybeDeletedUpdate,
  maybeDeletedVisible,
  summarizeGoogleUpdate,
  unreachableText,
  type ContinuationRow,
} from "~/calendar/lib/google-sync-ux";
import { updatedFromGoogleText } from "~/calendar/lib/google-sync-copy";
import { revokedLinkIds, tagRevokedLinks } from "~/calendar/lib/google-read-error";

const MONDAYS: ContinuationRow = {
  selectedAt: new Date("2026-09-14T19:00:00Z"),
  recurrenceRule: "FREQ=WEEKLY;BYDAY=MO;UNTIL=20270111T200000Z",
  durationMinutes: 60,
};
const TUESDAYS: ContinuationRow = {
  selectedAt: new Date("2027-01-12T15:30:00Z"),
  recurrenceRule: "FREQ=WEEKLY;BYDAY=TU",
  durationMinutes: 60,
};
const MONDAYS_AGAIN: ContinuationRow = { ...TUESDAYS, selectedAt: new Date("2027-01-18T20:00:00Z"), recurrenceRule: "FREQ=WEEKLY;BYDAY=MO" };

describe("describeContinuation", () => {
  it("names the new weekday and time on the parent", () => {
    expect(describeContinuation({ side: "parent", parent: MONDAYS, continuation: TUESDAYS, otherId: "c1" })).toEqual({
      id: "c1",
      linkLabel: "Open series",
      text: "Moved to Tuesdays at 10:30 AM from Jan 12.",
    });
  });

  it("names the old weekday, time and last meeting on the continuation", () => {
    expect(describeContinuation({ side: "continuation", parent: MONDAYS, continuation: TUESDAYS, otherId: "p1" })).toEqual({
      id: "p1",
      linkLabel: "Earlier weeks",
      text: "Until Jan 11 this met on Mondays at 3:00 PM.",
    });
  });

  it("joins several weekdays", () => {
    const mwf = { ...MONDAYS, recurrenceRule: "FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20270111T200000Z" };
    const note = describeContinuation({ side: "continuation", parent: mwf, continuation: TUESDAYS, otherId: "p1" });
    expect(note?.text).toBe("Until Jan 11 this met on Mondays, Wednesdays and Fridays at 3:00 PM.");
  });

  it("falls back when a split kept the same weekday and time", () => {
    const same = MONDAYS_AGAIN;
    expect(describeContinuation({ side: "parent", parent: MONDAYS, continuation: same, otherId: "c1" })?.text).toBe(
      "Continues as a new series from Jan 18.",
    );
    expect(describeContinuation({ side: "continuation", parent: MONDAYS, continuation: same, otherId: "p1" })?.text).toBe(
      "Continues an earlier series that ended Jan 11.",
    );
  });

  it("falls back when either side has no weekly rule", () => {
    const oneOff = { ...MONDAYS, recurrenceRule: null };
    expect(describeContinuation({ side: "parent", parent: oneOff, continuation: TUESDAYS, otherId: "c1" })?.text).toBe(
      "Continues as a new series from Jan 12.",
    );
    const biweekly = { ...TUESDAYS, recurrenceRule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=TU" };
    expect(describeContinuation({ side: "parent", parent: MONDAYS, continuation: biweekly, otherId: "c1" })?.text).toBe(
      "Continues as a new series from Jan 12.",
    );
  });

  it("uses the last real meeting before the cut when the parent has no UNTIL", () => {
    const open = { ...MONDAYS, recurrenceRule: "FREQ=WEEKLY;BYDAY=MO" };
    expect(describeContinuation({ side: "continuation", parent: open, continuation: TUESDAYS, otherId: "p1" })?.text).toBe(
      "Until Jan 11 this met on Mondays at 3:00 PM.",
    );
  });

  it("returns nothing when the continuation has no start", () => {
    expect(describeContinuation({ side: "parent", parent: MONDAYS, continuation: { ...TUESDAYS, selectedAt: null }, otherId: "c" })).toBeNull();
  });
});

describe("summarizeGoogleUpdate", () => {
  const now = new Date("2026-10-14T16:00:00Z");
  const at = (h: number) => new Date(now.getTime() - h * 3_600_000);
  const log = (kind: string, after: unknown, hoursAgo: number, runId = "r1") => ({ kind, after, runId, createdAt: at(hoursAgo) });

  it("names a time change", () => {
    expect(summarizeGoogleUpdate([log("restart_in_place", {}, 2)], now)).toEqual({ what: "Time", at: at(2) });
    expect(summarizeGoogleUpdate([log("exception", { overrideStart: "x", cancelled: false }, 2)], now)?.what).toBe("Time");
    expect(summarizeGoogleUpdate([log("fields", { recurrenceRule: "FREQ=DAILY" }, 2)], now)?.what).toBe("Time");
  });

  it("names a title or guest change", () => {
    expect(summarizeGoogleUpdate([log("fields", { title: "New" }, 1)], now)?.what).toBe("Title");
    expect(summarizeGoogleUpdate([log("guests", {}, 1)], now)?.what).toBe("Guests");
  });

  it("says plainly updated when one run changed several things", () => {
    const logs = [log("fields", { title: "New" }, 1), log("restart_in_place", {}, 1)];
    expect(summarizeGoogleUpdate(logs, now)).toEqual({ what: null, at: at(1) });
  });

  it("only describes the most recent run", () => {
    const logs = [log("fields", { title: "New" }, 1, "new"), log("restart_in_place", {}, 30, "old")];
    expect(summarizeGoogleUpdate(logs, now)?.what).toBe("Title");
  });

  it("ignores old writes and writes that are not edits", () => {
    expect(summarizeGoogleUpdate([log("restart_in_place", {}, 24 * 8)], now)).toBeNull();
    expect(summarizeGoogleUpdate([log("cancel", {}, 1), log("reopen", {}, 1), log("continue", {}, 1)], now)).toBeNull();
    expect(summarizeGoogleUpdate([log("exception", { cancelled: true }, 1), log("fields", { googleOrganizerEmail: "a@b.c" }, 1)], now)).toBeNull();
  });

  it("builds the line", () => {
    expect(updatedFromGoogleText("Time", "2h ago")).toBe("Time updated from Google Calendar 2h ago");
    expect(updatedFromGoogleText(null, "2h ago")).toBe("Updated from Google Calendar 2h ago");
  });
});

describe("unreachableText", () => {
  it("waits for three failed reads", () => {
    expect(unreachableText({ failures: 2, canAct: true, viewerOwnsRevokedLink: true })).toBeNull();
  });

  it("shows nothing to people who cannot act", () => {
    expect(unreachableText({ failures: 5, canAct: false, viewerOwnsRevokedLink: true })).toBeNull();
  });

  it("offers a reconnect when the viewer's own link was revoked", () => {
    expect(unreachableText({ failures: 3, canAct: true, viewerOwnsRevokedLink: true })).toEqual({
      kind: "reconnect",
      text: "DALI OS can't reach this meeting in Google Calendar, so changes made there aren't showing up.",
    });
  });

  it("explains a likely move otherwise", () => {
    expect(unreachableText({ failures: 3, canAct: true, viewerOwnsRevokedLink: false })).toEqual({
      kind: "other",
      text: "DALI OS can't reach this meeting in Google Calendar. It may have been moved to a calendar your account can't open.",
    });
  });
});

describe("maybeDeletedVisible", () => {
  const base = { isOrganizer: true, status: "Confirmed", flaggedAt: new Date("2026-10-14T10:00:00Z"), dismissedAt: null };

  it("shows to the organizer when flagged", () => {
    expect(maybeDeletedVisible(base)).toBe(true);
  });

  it("hides for everyone else, cancelled meetings and unflagged meetings", () => {
    expect(maybeDeletedVisible({ ...base, isOrganizer: false })).toBe(false);
    expect(maybeDeletedVisible({ ...base, status: "Cancelled" })).toBe(false);
    expect(maybeDeletedVisible({ ...base, flaggedAt: null })).toBe(false);
  });

  it("stays hidden after a dismissal until it is flagged again", () => {
    const dismissed = new Date("2026-10-14T11:00:00Z");
    expect(maybeDeletedVisible({ ...base, dismissedAt: dismissed })).toBe(false);
    expect(maybeDeletedVisible({ ...base, flaggedAt: new Date("2026-10-15T00:00:00Z"), dismissedAt: dismissed })).toBe(true);
  });
});

describe("maybeDeletedUpdate", () => {
  const now = new Date("2026-10-14T16:00:00Z");
  const earlier = new Date("2026-10-14T10:00:00Z");

  it("stamps a new flag and keeps the first stamp while flagged", () => {
    expect(maybeDeletedUpdate(null, true, true, now)).toEqual({ googleMaybeDeletedAt: now });
    expect(maybeDeletedUpdate(earlier, true, true, now)).toEqual({});
  });

  it("clears the flag when a good read no longer raises it", () => {
    expect(maybeDeletedUpdate(earlier, true, false, now)).toEqual({ googleMaybeDeletedAt: null });
  });

  it("leaves the flag alone when the read failed", () => {
    expect(maybeDeletedUpdate(earlier, false, false, now)).toEqual({});
    expect(maybeDeletedUpdate(null, true, false, now)).toEqual({});
  });
});

describe("revoked link tags", () => {
  it("round-trips link ids and keeps the message", () => {
    const tagged = tagRevokedLinks("Google token refresh failed (400)", ["a", "b", "a"]);
    expect(tagged).toBe("link_revoked:a,b|Google token refresh failed (400)");
    expect(revokedLinkIds(tagged)).toEqual(["a", "b"]);
  });

  it("leaves other errors untagged", () => {
    expect(tagRevokedLinks("slow down", [])).toBe("slow down");
    expect(revokedLinkIds("slow down")).toEqual([]);
    expect(revokedLinkIds(null)).toEqual([]);
  });
});
