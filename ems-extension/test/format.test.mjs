import { test } from "node:test";
import assert from "node:assert/strict";
import "../lib/format.js";

const F = globalThis.EmsFormat;

test("time ranges share AM/PM when they can", () => {
  assert.equal(F.timeRange("13:00", "14:30"), "1pm to 2:30pm");
  assert.equal(F.timeRange("11:30", "13:00"), "11:30am to 1pm");
  assert.equal(F.timeRange("00:05", "00:50"), "12:05am to 12:50am");
});

test("day labels come from the date alone, not the browser's zone", () => {
  assert.equal(F.dayLabel("2027-01-15"), "Fri Jan 15");
  assert.equal(F.sessionWhen({ date: "2026-12-28", start: "13:00", end: "14:30" }), "Mon Dec 28, 1pm to 2:30pm");
});

test("today is the Eastern date", () => {
  assert.equal(F.todayYmd(new Date("2027-01-16T03:00:00Z")), "2027-01-15");
  assert.equal(F.todayYmd(new Date("2027-01-16T06:00:00Z")), "2027-01-16");
});

test("a session needs a room when it's upcoming and unbooked or denied", () => {
  const today = "2026-12-13";
  assert.equal(F.needsRoom({ date: "2026-12-14", emsApprovalStatus: null }, today), true);
  assert.equal(F.needsRoom({ date: "2026-12-13", emsApprovalStatus: "denied" }, today), true);
  assert.equal(F.needsRoom({ date: "2026-12-12", emsApprovalStatus: null }, today), false);
  assert.equal(F.needsRoom({ date: "2026-12-14", emsApprovalStatus: "pending" }, today), false);
});

test("offering options show sessions and what's left to book", () => {
  assert.equal(F.offeringOption({ title: "Figma", sessionCount: 1, unbookedCount: 1 }), "Figma · 1 session");
  assert.equal(F.offeringOption({ title: "React", sessionCount: 6, unbookedCount: 4 }), "React · 6 sessions · 4 to book");
});

test("the button shows only on Create A Reservation", () => {
  assert.equal(F.isReservationPage("DARTMOUTH Create A Reservation Zou, Joyce"), true);
  assert.equal(F.isReservationPage("My Reservations"), false);
  assert.equal(F.isReservationPage(undefined), false);
});

test("listDates shows up to three dates, then a count", () => {
  assert.equal(F.listDates([]), "");
  assert.equal(F.listDates(["2026-12-14", "2026-12-21"]), "Dec 14, Dec 21");
  assert.equal(F.listDates(["2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11"]), "Dec 14, Dec 21, Dec 28 +2");
});

test("patternLabel: a weekly pattern with exceptions, or dates that vary", () => {
  const s = (date, start = "13:00", end = "14:30") => ({ date, start, end });
  const weekly = [s("2026-12-14"), s("2026-12-21"), s("2026-12-28"), s("2027-01-06", "15:00", "16:00")];
  assert.equal(F.patternLabel(weekly, { dayLabels: ["Mon"], start: "13:00", end: "14:30", exceptions: ["x"] }), "Every Mon 1pm to 2:30pm · 1 exception");
  const varied = [s("2027-01-09", "14:00", "16:00"), s("2027-01-14", "18:00", "19:30"), s("2027-01-23", "10:00", "12:00")];
  assert.equal(F.patternLabel(varied, { dayLabels: ["Sat"], start: "10:00", end: "12:00", exceptions: ["a", "b"] }), "Dates vary · Jan 9 to Jan 23 · 3 different times");
  assert.equal(F.patternLabel([], { exceptions: [] }), "");
});

test("a session that ended earlier today no longer needs a room", () => {
  const now = F.nowStamp(new Date("2026-12-15T01:05:00Z"));
  assert.equal(now, "2026-12-14 20:05");
  assert.equal(F.needsRoom({ date: "2026-12-14", start: "13:00", end: "14:30", emsApprovalStatus: null }, now), false);
  assert.equal(F.needsRoom({ date: "2026-12-14", start: "20:00", end: "21:00", emsApprovalStatus: null }, now), true);
  assert.equal(F.needsRoom({ date: "2026-12-15", start: "09:00", end: "10:00", emsApprovalStatus: null }, now), true);
});
