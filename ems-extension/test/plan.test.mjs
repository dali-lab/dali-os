import { test } from "node:test";
import assert from "node:assert/strict";
import "../lib/plan.js";

const P = globalThis.EmsPlan;

const room = (roomId, over = {}) => ({
  roomId,
  name: `Room ${roomId}`,
  capacity: 12,
  needsApproval: false,
  alert: "",
  charges: false,
  freeDates: [],
  ...over,
});
const session = (sessionId, date, start = "13:00", end = "14:30") => ({ sessionId, date, start, end });

const WEEKLY = [session("s1", "2026-12-14"), session("s2", "2026-12-21"), session("s3", "2026-12-28")];
const slot = { start: "13:00", end: "14:30", dates: ["2026-12-14", "2026-12-21", "2026-12-28"] };
const ALL = slot.dates;

test("rank: reserve rooms beat request rooms, then no alert, then closest to the headcount", () => {
  const a = room(1, { capacity: 30 });
  const b = room(2, { capacity: 12, needsApproval: true });
  const c = room(3, { capacity: 12, alert: "Thayer events first" });
  const d = room(4, { capacity: 14 });
  const sorted = [a, b, c, d].sort((x, y) => P.rankScore(x, 11) - P.rankScore(y, 11)).map((r) => r.roomId);
  assert.deepEqual(sorted, [4, 1, 3, 2]);
});

test("starts with the room free for the most sessions, best ranked on a tie", () => {
  const plan = P.pickPlan({
    sessions: WEEKLY,
    headcount: 11,
    results: [{ slot, rooms: [room(1, { capacity: 40, freeDates: ALL }), room(2, { capacity: 12, freeDates: ALL }), room(3, { freeDates: ["2026-12-14"] })] }],
  });
  assert.deepEqual(plan.ranked.map((r) => [r.room.roomId, r.free.length]), [[2, 3], [1, 3], [3, 1]]);
  assert.deepEqual(plan.picks, [2]);
  assert.deepEqual(plan.assign, { s1: 2, s2: 2, s3: 2 });
  assert.deepEqual(plan.leftover, []);
  assert.deepEqual(plan.cartGroups, [{ roomId: 2, start: "13:00", end: "14:30", sessionIds: ["s1", "s2", "s3"], dates: ALL }]);
});

test("covering more sessions beats a better fit", () => {
  const plan = P.pickPlan({
    sessions: WEEKLY,
    headcount: 11,
    results: [{ slot, rooms: [room(1, { capacity: 12, freeDates: ["2026-12-14", "2026-12-21"] }), room(2, { capacity: 60, freeDates: ALL })] }],
  });
  assert.deepEqual(plan.picks, [2]);
});

test("each session goes to the first picked room free for it; the rest are leftover", () => {
  const results = [
    {
      slot,
      rooms: [room(1, { freeDates: ["2026-12-14", "2026-12-21"] }), room(2, { freeDates: ["2026-12-21", "2026-12-28"] }), room(3, { freeDates: [] })],
    },
  ];
  const first = P.pickPlan({ sessions: WEEKLY, headcount: 11, results });
  assert.deepEqual(first.picks, [1]);
  assert.deepEqual(first.leftover, ["s3"]);
  const both = P.pickPlan({ sessions: WEEKLY, headcount: 11, results, picks: [1, 2] });
  assert.deepEqual(both.assign, { s1: 1, s2: 1, s3: 2 });
  assert.deepEqual(both.leftover, []);
  assert.equal(both.cartGroups.length, 2);
  const reversed = P.pickPlan({ sessions: WEEKLY, headcount: 11, results, picks: [2, 1] });
  assert.deepEqual(reversed.assign, { s1: 1, s2: 2, s3: 2 });
});

test("no picks means every session is leftover", () => {
  const plan = P.pickPlan({ sessions: WEEKLY, headcount: 11, picks: [], results: [{ slot, rooms: [room(1, { freeDates: ALL })] }] });
  assert.deepEqual(plan.leftover, ["s1", "s2", "s3"]);
  assert.deepEqual(plan.cartGroups, []);
});

test("rooms that charge a fee aren't the starting pick but can be picked", () => {
  const results = [{ slot, rooms: [room(1, { freeDates: ALL, charges: true }), room(2, { freeDates: ["2026-12-14"] })] }];
  assert.deepEqual(P.pickPlan({ sessions: WEEKLY, headcount: 11, results }).picks, [2]);
  assert.deepEqual(P.pickPlan({ sessions: WEEKLY, headcount: 11, results, picks: [1] }).leftover, []);
});

test("picks that no longer fit the filters drop out", () => {
  const results = [{ slot, rooms: [room(1, { capacity: 10, freeDates: ALL }), room(2, { capacity: 20, freeDates: ALL })] }];
  const plan = P.pickPlan({ sessions: WEEKLY, results, headcount: 15, picks: [1, 2] });
  assert.deepEqual(plan.picks, [2]);
});

test("headcount and building filter the rooms EMS already returned", () => {
  const results = [
    {
      slot,
      rooms: [
        room(1, { capacity: 10, buildingId: 428, freeDates: ALL }),
        room(2, { capacity: 20, buildingId: 428, freeDates: ALL }),
        room(3, { capacity: 25, buildingId: 101, freeDates: ALL }),
      ],
    },
  ];
  assert.deepEqual(P.rankRooms(WEEKLY, results, { headcount: 15 }).map((r) => r.room.roomId), [2, 3]);
  assert.deepEqual(P.rankRooms(WEEKLY, results, { headcount: 15, buildingId: 101 }).map((r) => r.room.roomId), [3]);
});

test("rooms free for no session aren't offered", () => {
  const ranked = P.rankRooms(WEEKLY, [{ slot, rooms: [room(1, { freeDates: [] }), room(2, { freeDates: ["2026-12-28"] })] }]);
  assert.deepEqual(ranked.map((r) => r.room.roomId), [2]);
});

test("suggestions fill the leftover sessions first, most filled first", () => {
  const results = [
    {
      slot,
      rooms: [
        room(1, { freeDates: ["2026-12-14"] }),
        room(2, { freeDates: ["2026-12-14", "2026-12-21"] }),
        room(3, { freeDates: ["2026-12-21", "2026-12-28"] }),
        room(4, { freeDates: ["2026-12-28"] }),
      ],
    },
  ];
  const plan = P.pickPlan({ sessions: WEEKLY, headcount: 11, results, picks: [2] });
  assert.deepEqual(plan.leftover, ["s3"]);
  assert.deepEqual(P.suggestions(plan).map((r) => [r.room.roomId, r.fills]), [[3, ["s3"]], [4, ["s3"]]]);
});

test("suggestions list every other room once all sessions are covered, or every room with no picks", () => {
  const results = [{ slot, rooms: [room(1, { freeDates: ALL }), room(2, { freeDates: ["2026-12-14"] })] }];
  const covered = P.pickPlan({ sessions: WEEKLY, headcount: 11, results });
  assert.deepEqual(P.suggestions(covered).map((r) => [r.room.roomId, r.fills.length]), [[2, 1]]);
  const none = P.pickPlan({ sessions: WEEKLY, headcount: 11, results, picks: [] });
  assert.deepEqual(P.suggestions(none).map((r) => r.room.roomId), [1, 2]);
});

test("mixed times: each slot's results only count for that slot's sessions", () => {
  const sessions = [...WEEKLY, session("x", "2026-12-23", "15:00", "16:30")];
  const plan = P.pickPlan({
    sessions,
    headcount: 11,
    picks: [1, 2],
    results: [
      { slot, rooms: [room(1, { freeDates: ALL })] },
      { slot: { start: "15:00", end: "16:30", dates: ["2026-12-23"] }, rooms: [room(2, { freeDates: ["2026-12-23"] })] },
    ],
  });
  assert.deepEqual(plan.assign, { s1: 1, s2: 1, s3: 1, x: 2 });
});

test("without Recurrence every session is its own cart step", () => {
  const plan = P.pickPlan({ sessions: WEEKLY, headcount: 11, recurrence: false, results: [{ slot, rooms: [room(1, { freeDates: ALL })] }] });
  assert.deepEqual(plan.cartGroups.map((g) => g.sessionIds), [["s1"], ["s2"], ["s3"]]);
});

test("same room at two times is two cart steps", () => {
  const groups = P.cartGroups([session("a", "2026-12-14"), session("b", "2026-12-15", "15:00", "16:00")], { a: 1, b: 1 });
  assert.equal(groups.length, 2);
});

test("detectPattern finds the usual days and time and flags exceptions", () => {
  const sessions = [
    session("a", "2027-01-11"),
    session("b", "2027-01-13"),
    session("c", "2027-01-18"),
    session("d", "2027-01-20"),
    session("e", "2027-01-22"),
    session("f", "2027-01-25", "15:00", "16:30"),
  ];
  const p = P.detectPattern(sessions);
  assert.deepEqual(p.dayLabels, ["Mon", "Wed"]);
  assert.equal(p.start, "13:00");
  assert.equal(p.end, "14:30");
  assert.deepEqual(p.exceptions, ["e", "f"]);
});

test("detectPattern with one session or none", () => {
  assert.deepEqual(P.detectPattern([session("a", "2027-06-02")]).dayLabels, ["Wed"]);
  assert.deepEqual(P.detectPattern([]).exceptions, []);
});

test("rank: ECSC wins when everything else is close", () => {
  const ecsc = room(1, { capacity: 16, building: "Engineer and Comp Science Ctr", name: "ECSC B12" });
  const other = room(2, { capacity: 12, building: "Cummings Hall", name: "Cummings 208" });
  const far = room(3, { capacity: 30, building: "Engineer and Comp Science Ctr", name: "ECSC 007" });
  const sorted = [far, other, ecsc].sort((x, y) => P.rankScore(x, 11) - P.rankScore(y, 11)).map((r) => r.roomId);
  assert.deepEqual(sorted, [1, 2, 3]);
});

test("building options come from the results, labeled by their rooms' first word", () => {
  const results = [
    {
      slot,
      rooms: [
        room(1, { name: "ECSC B12 Conference Room", building: "Engineer and Comp Science Ctr", buildingId: 428 }),
        room(2, { name: "ECSC 007", building: "Engineer and Comp Science Ctr", buildingId: 428 }),
        room(3, { name: "Cummings 208", building: "Cummings Hall", buildingId: 101 }),
        room(4, { name: "005", building: "MacLean", buildingId: 7 }),
      ],
    },
  ];
  assert.deepEqual(P.buildingOptions(results), [
    { id: 101, name: "Cummings Hall", label: "Cummings" },
    { id: 428, name: "Engineer and Comp Science Ctr", label: "ECSC" },
    { id: 7, name: "MacLean", label: "MacLean" },
  ]);
});

test("building label prefers a word from the building's name on a tie", () => {
  const results = [
    {
      slot,
      rooms: [
        room(1, { name: "Rauner Special Collections", building: "Cummings Hall", buildingId: 101 }),
        room(2, { name: "Cummings 208", building: "Cummings Hall", buildingId: 101 }),
      ],
    },
  ];
  assert.equal(P.buildingOptions(results)[0].label, "Cummings");
});

test("a building whose rooms don't start with a word is labeled by its initials", () => {
  const results = [{ slot, rooms: [room(1, { name: "005", building: "Engineer and Comp Science Ctr", buildingId: 428 }), room(2, { name: "12", building: "Baker Library", buildingId: 9 })] }];
  assert.deepEqual(P.buildingOptions(results).map((b) => b.label), ["Baker Library", "ECSC"]);
});

test("room type filters the rooms, and its options come from the results", () => {
  const results = [{ slot, rooms: [room(1, { type: "Classroom", freeDates: ALL }), room(2, { type: "Conference Room", freeDates: ALL }), room(3, { type: "", freeDates: ALL })] }];
  assert.deepEqual(P.roomTypeOptions(results), ["Classroom", "Conference Room"]);
  assert.deepEqual(P.rankRooms(WEEKLY, results, { roomType: "Conference Room" }).map((r) => r.room.roomId), [2]);
  assert.deepEqual(P.pickPlan({ sessions: WEEKLY, results, headcount: 11, roomType: "Classroom" }).picks, [1]);
});

test("rooms named after their building get its initials, and card names are shortened", () => {
  const ecsc = { building: "Engineer and Comp Science Ctr", buildingId: 428 };
  const results = [{ slot, rooms: [room(1, { name: "Engineer and Comp Science Ctr 035", ...ecsc }), room(2, { name: "Engineer and Comp Science Ctr B12", ...ecsc })] }];
  assert.deepEqual(P.buildingOptions(results).map((b) => b.label), ["ECSC"]);
  assert.equal(P.shortRoomName({ name: "Engineer and Comp Science Ctr B12", ...ecsc }, "ECSC"), "ECSC B12");
  assert.equal(P.shortRoomName({ name: "MacLean ESC MB26", building: "MacLean Engineering Sciences Center" }, "MacLean"), "MacLean ESC MB26");
  assert.equal(P.shortRoomName({ name: "Engineer and Comp Science Ctr", ...ecsc }, "ECSC"), "Engineer and Comp Science Ctr");
});
