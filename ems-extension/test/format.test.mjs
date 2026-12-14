import { test } from "node:test";
import assert from "node:assert/strict";
import "../lib/format.js";

const F = globalThis.EmsFormat;

test("time ranges share AM/PM when they can", () => {
  assert.equal(F.timeRange("13:00", "14:30"), "1 to 2:30 PM");
  assert.equal(F.timeRange("11:30", "13:00"), "11:30 AM to 1 PM");
  assert.equal(F.timeRange("00:05", "00:50"), "12:05 to 12:50 AM");
});

test("day labels come from the date alone, not the browser's zone", () => {
  assert.equal(F.dayLabel("2027-01-15"), "Fri Jan 15");
  assert.equal(F.sessionWhen({ date: "2026-12-28", start: "13:00", end: "14:30" }), "Mon Dec 28 · 1 to 2:30 PM");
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

test("session status reads the booking", () => {
  assert.deepEqual(F.sessionStatus({ date: "2026-12-01", emsApprovalStatus: null }, "2026-12-13"), { tone: "past", label: "Past" });
  assert.equal(F.sessionStatus({ date: "2026-12-01", emsApprovalStatus: "confirmed", roomName: "R" }, "2026-12-13").tone, "booked");
  assert.deepEqual(F.sessionStatus({ emsApprovalStatus: null }), { tone: "open", label: "Not booked" });
  assert.deepEqual(F.sessionStatus({ emsApprovalStatus: "confirmed", roomName: "ECSC B12" }), { tone: "booked", label: "Booked · ECSC B12" });
  assert.equal(F.sessionStatus({ emsApprovalStatus: "pending", roomName: "R" }).tone, "pending");
  assert.equal(F.sessionStatus({ emsApprovalStatus: "denied", roomName: "R" }).label, "Denied · R");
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
