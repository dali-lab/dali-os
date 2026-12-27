import { test } from "node:test";
import assert from "node:assert/strict";
import "../lib/booking.js";

const B = globalThis.EmsBooking;
const config = { templateId: 71, timeZoneId: 61, minuteBias: -300, requireContactPhone: true, requireContactEmail: true };
const step = { roomId: 4640, start: "08:00", end: "09:00", dates: ["2026-12-25", "2027-01-01"], sessionIds: ["s1", "s2"] };

const available = (date, over = {}) => ({
  Date: `${date}T00:00:00`,
  LocalStart: `${date}T08:00:00`,
  LocalEnd: `${date}T09:00:00`,
  GmtStart: `${date}T13:00:00`,
  GmtEnd: `${date}T14:00:00`,
  RoomId: 4640,
  Available: 1,
  RecordType: 1,
  RoomType: 1,
  DefaultSetupTypeId: 9,
  UnavailableReason: 0,
  ...over,
});

test("cart check body matches the captured AddToCartCheck", () => {
  assert.deepEqual(B.cartCheckBody(config, step, { headcount: 8, setupTypeId: 9 }), {
    roomId: 4640,
    attendance: "8",
    setupTypeId: 9,
    searchData: {
      TemplateId: 71,
      Start: "2026-12-25 08:00:00",
      End: "2026-12-25 09:00:00",
      Dates: ["2026-12-25 00:00:00", "2027-01-01 00:00:00"],
      DatesGmt: ["2026-12-25 00:00:00", "2027-01-01 00:00:00"],
      TimeZoneId: 61,
      FilterType: 2,
      IsPam: false,
      BookingId: -1,
      IsVCEdit: false,
      RoomName: null,
      FavoritesOnly: false,
      PageMode: "InitialRequest",
      Cart: [],
    },
  });
});

test("a clean cart check gives one cartBookings entry per date, with EMS's GMT times", () => {
  const result = { Data: { AvailableDates: [available("2026-12-25"), available("2027-01-01")], Holidays: [] }, UnavailableMessages: [] };
  const check = B.parseCartCheck(result, step, { config, headcount: 8, setupTypeId: 5 });
  assert.equal(check.ok, true);
  assert.deepEqual(check.unavailableDates, []);
  assert.deepEqual(check.bookings[1], {
    sessionId: "s2",
    entry: {
      RoomId: 4640,
      Date: "2027-01-01 00:00:00",
      Start: "2027-01-01 08:00:00",
      End: "2027-01-01 09:00:00",
      TimeZoneId: "61",
      SetupCount: "8",
      SetupTypeId: 9,
      RoomType: 1,
      RecordType: 1,
      TempRoomDescription: "",
      IsHost: false,
      GmtStart: "2027-01-01 13:00:00",
      GmtEnd: "2027-01-01 14:00:00",
    },
  });
});

test("a taken or missing date and EMS's messages fail the check, keeping the dates that passed", () => {
  const result = {
    Data: { AvailableDates: [available("2026-12-25", { Available: 0, UnavailableReason: 3 })], Holidays: [{ Date: "2027-01-01T00:00:00" }] },
    UnavailableMessages: ["Cummings 208 is booked on 12/25/2026.", { Message: "Holiday" }],
  };
  const check = B.parseCartCheck(result, step, { config, headcount: 8, setupTypeId: 9 });
  assert.equal(check.ok, false);
  assert.deepEqual(check.bookings, []);
  assert.deepEqual(check.unavailableDates, ["2026-12-25", "2027-01-01"]);
  assert.deepEqual(check.messages, ["Cummings 208 is booked on 12/25/2026.", "Holiday"]);
  assert.deepEqual(check.holidays, ["2027-01-01"]);
});

test("setup type falls back to the room's when EMS's date has none", () => {
  const result = { Data: { AvailableDates: [available("2026-12-25", { DefaultSetupTypeId: 0 }), available("2027-01-01")] }, UnavailableMessages: [] };
  assert.equal(B.parseCartCheck(result, step, { config, headcount: 8, setupTypeId: 5 }).bookings[0].entry.SetupTypeId, 5);
});

const bookingsFor = (dates, over = {}) =>
  dates.map((date, i) => ({
    sessionId: `s${i + 1}`,
    entry: { RoomId: 4640, Date: `${date} 00:00:00`, Start: `${date} 08:00:00`, End: `${date} 09:00:00`, GmtStart: `${date} 13:00:00`, RecordType: 1, ...over },
  }));

test("one room at one time on several dates is the captured Random recurrence", () => {
  const r = B.recurrenceFor(bookingsFor(["2026-12-25", "2027-01-01"]));
  assert.equal(r.known, true);
  assert.deepEqual(r.value, {
    RecurrenceType: "random",
    Recurrences: [
      { Start: "2026-12-25 08:00:00", End: "2026-12-25 09:00:00" },
      { Start: "2027-01-01 08:00:00", End: "2027-01-01 09:00:00" },
    ],
    RandomDates: ["2026-12-25", "2027-01-01"],
    EndDate: "2027-01-01T13:00:00.000Z",
    DateType: "enddate",
  });
});

const NO_RECURRENCE = {
  RecurrenceType: "daily",
  Recurrences: [],
  RandomDates: [],
  EndDate: "2026-12-25T05:00:00.000Z",
  DateType: "enddate",
  DailyCount: 1,
  DailyType: "everydays",
  DateCount: 1,
  WeeklyCount: 1,
  WeeklyDays: [],
  MonthlyType: "everymonths",
  MonthlyDay: 18,
  MonthlyCount: 1,
  MonthlyWeek: "1",
  MonthlyWeekDay: "0",
  MonthlyWeekDayCount: 1,
  IsoStartOfWeek: 7,
};
const dec18 = new Date(2026, 11, 18, 22, 0);

test("two rooms or times go in one reservation with EMS's no-recurrence default, as captured", () => {
  const twoTimes = [
    ...bookingsFor(["2026-12-25", "2027-01-01"]),
    ...bookingsFor(["2026-12-29"], { Start: "2026-12-29 19:00:00", End: "2026-12-29 20:30:00", GmtStart: "2026-12-30 00:00:00" }),
  ];
  assert.deepEqual(B.recurrenceFor(twoTimes, dec18), { known: true, value: NO_RECURRENCE });
  const twoRooms = [...bookingsFor(["2026-12-25"]), ...bookingsFor(["2027-01-01"], { RoomId: 5200 })];
  assert.deepEqual(B.recurrenceFor(twoRooms, dec18).value, NO_RECURRENCE);
});

test("one date uses the no-recurrence default", () => {
  assert.deepEqual(B.recurrenceFor(bookingsFor(["2026-12-25"]), dec18), { known: true, value: NO_RECURRENCE });
});

test("the default's end date is local midnight of the first date, after daylight saving too", () => {
  const summer = bookingsFor(["2027-06-03"], { GmtStart: "2027-06-03 12:00:00" });
  assert.equal(B.recurrenceFor(summer, dec18).value.EndDate, "2027-06-03T04:00:00.000Z");
});

test("save body with two times keeps every booking in the cart", () => {
  const twoTimes = [...bookingsFor(["2026-12-25"]), ...bookingsFor(["2027-01-01"], { Start: "2027-01-01 19:00:00", End: "2027-01-01 20:00:00", GmtStart: "2027-01-02 00:00:00" })];
  const body = B.saveBody(config, twoTimes, details);
  assert.equal(body.cartBookings.length, 2);
  assert.equal(body.recurrences.RecurrenceType, "daily");
});

const details = { eventName: "DALI: Intro to React", eventTypeId: 67, groupId: 1001, contactName: "Doe, Sam", phone: "603-555-0100", email: "sam@example.edu" };

test("save body carries the cart, the details and the recurrence", () => {
  const bookings = bookingsFor(["2026-12-25", "2027-01-01"]);
  const body = B.saveBody(config, bookings, details);
  assert.equal(body.templateId, 71);
  assert.equal(body.reservationId, -1);
  assert.equal(body.pageMode, "InitialRequest");
  assert.deepEqual(body.cartBookings, bookings.map((b) => b.entry));
  assert.equal(body.reservationDetails.EventName, "DALI: Intro to React");
  assert.equal(body.reservationDetails.PamSubject, "DALI: Intro to React");
  assert.equal(body.reservationDetails.EventTypeId, 67);
  assert.equal(body.reservationDetails.GroupId, 1001);
  assert.equal(body.reservationDetails.FirstContactName, "Doe, Sam");
  assert.equal(body.reservationDetails.FirstPhoneOne, "603-555-0100");
  assert.equal(body.reservationDetails.FirstEmail, "sam@example.edu");
  assert.equal(body.reservationDetails.TimezoneId, 61);
  assert.equal(body.recurrences.RecurrenceType, "random");
  assert.equal(body.tzMinuteBias, -300);
});

test("details problems list what the template requires", () => {
  assert.deepEqual(B.detailsProblems(details, config), []);
  const empty = { eventName: " ", eventTypeId: null, groupId: null, contactName: "", phone: "", email: "" };
  assert.deepEqual(B.detailsProblems(empty, config), [
    "Add an event name.",
    "Pick an event type.",
    "Pick a group.",
    "Add a contact name.",
    "Add a contact phone.",
    "Add a contact email.",
  ]);
  assert.deepEqual(B.detailsProblems({ ...details, phone: "", email: "" }, { ...config, requireContactPhone: false, requireContactEmail: false }), []);
});

test("a failed save shows EMS's message", () => {
  const msg = "Complete all the required fields (highlighted on the Reservation Details tab).";
  assert.deepEqual(B.parseSaveResult({ Success: false, SuccessMessage: null, ErrorMessage: msg, JsonData: null }), { ok: false, error: msg });
  assert.deepEqual(B.parseSaveResult(null), { ok: false, error: "EMS didn't create the reservation." });
});

test("a successful save gives the reservation ID, the summary link and any warnings", () => {
  const SuccessMessage = JSON.stringify({
    ReservationId: 619612,
    ReservationSummaryLink: "ReservationSummary.aspx?data=abc",
    EmailError: true,
    PamError: false,
    ConferencingError: false,
    HasBookingConflict: true,
  });
  assert.deepEqual(B.parseSaveResult({ Success: true, SuccessMessage, ErrorMessage: null }), {
    ok: true,
    reservationId: 619612,
    summaryLink: "/web/ReservationSummary.aspx?data=abc",
    conflict: true,
    warnings: ["EMS couldn't send the confirmation email."],
  });
});

test("a success EMS sends without a readable ID still counts as created", () => {
  const saved = B.parseSaveResult({ Success: true, SuccessMessage: "not json" });
  assert.equal(saved.ok, true);
  assert.equal(saved.reservationId, null);
});

test("DALI save body maps each booking to its session, room and approval", () => {
  const bookings = [...bookingsFor(["2026-12-25"]), ...bookingsFor(["2027-01-01"], { RoomId: 5200, RecordType: 2 }).map((b) => ({ ...b, sessionId: "s2" }))];
  const body = B.daliSaveBody({ reservationId: 619612, summaryLink: "/web/ReservationSummary.aspx?data=abc" }, bookings, new Map([[4640, "Cummings 208"]]));
  assert.deepEqual(body, {
    emsReservationId: 619612,
    emsSummaryLink: "/web/ReservationSummary.aspx?data=abc",
    sessions: [
      { sessionId: "s1", emsRoomId: 4640, roomName: "Cummings 208", approvalStatus: "confirmed" },
      { sessionId: "s2", emsRoomId: 5200, roomName: "Room 5200", approvalStatus: "pending" },
    ],
  });
  assert.equal(B.daliSaveBody({ reservationId: 1, summaryLink: "/web/Other.aspx" }, bookings, new Map()).emsSummaryLink, null);
});

test("event type defaults to Lecture, then Conference, then the template's first type", () => {
  const types = (...labels) => labels.map((label, i) => ({ id: i + 10, label }));
  assert.deepEqual(B.defaultEventTypeId(types("Meeting", "Conference", "Lecture ")), { id: 12, preferred: true });
  assert.deepEqual(B.defaultEventTypeId(types("Meeting", "conference")), { id: 11, preferred: true });
  assert.deepEqual(B.defaultEventTypeId(types("Meeting", "Lecture Hall Event")), { id: 10, preferred: false });
  assert.deepEqual(B.defaultEventTypeId([]), { id: null, preferred: false });
});

test("contact name is Last, First, splitting a full name kept in the first name", () => {
  assert.equal(B.contactName({ firstName: "Sam", lastName: "Doe" }), "Doe, Sam");
  assert.equal(B.contactName({ firstName: "Sam Lee Doe", lastName: "" }), "Doe, Sam Lee");
  assert.equal(B.contactName({ firstName: "Sam", lastName: null }), "Sam");
  assert.equal(B.contactName(null), "");
});
