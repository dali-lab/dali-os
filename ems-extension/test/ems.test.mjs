import { test } from "node:test";
import assert from "node:assert/strict";
import "../lib/ems.js";

const E = globalThis.EmsApi;

function response({ status = 200, body, type = "application/json; charset=utf-8", redirected = false, url = "https://x/web/ServerApi.aspx/M" }) {
  return {
    ok: status >= 200 && status < 300,
    status,
    redirected,
    url,
    headers: { get: (k) => (k.toLowerCase() === "content-type" ? type : null) },
    json: async () => {
      if (body === undefined) throw new SyntaxError("bad json");
      return body;
    },
  };
}

const client = (res, calls = [], token = "tok") =>
  E.createEmsClient({
    getToken: () => token,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return typeof res === "function" ? res() : res;
    },
  });

const CAPTURED_SEARCH = {
  Availability: [
    {
      RoomId: 6845, DaysAvailable: 2, RoomCode: "B12",
      RoomDescription: "Engineer and Comp Science Ctr B12 Conference Room",
      BuildingId: 428, BuildingDescription: "Engineer and Comp Science Ctr", Capacity: 12,
      RoomTypeDescription: "Conference Room", Floor: "Sub Basement Level 1", RecordType: 1,
      DefaultSetupTypeId: 9, AvailableSetupTypes: "9,12", Alert: "", ShowAlert: false, PromptForBillingReference: false,
    },
    { RoomId: 4636, DaysAvailable: 1, RoomDescription: "Cummings 105 ", Capacity: 18, RoomTypeDescription: "Classroom", RecordType: 2, DefaultSetupTypeId: 0, AvailableSetupTypes: "14,3", ShowAlert: true, Alert: "Reserved primarily for Thayer events" },
    { RoomId: 1, RoomDescription: "Main Corridor", Capacity: 200, RoomTypeDescription: "Public Corridor", RecordType: 1 },
    { RoomId: 2, RoomDescription: "Tiny room", Capacity: 4, RoomTypeDescription: "Office", RecordType: 1 },
  ],
  Conflict: [
    { RoomID: 4636, Date: "2027-01-15T00:00:00", UnavailableReasonFlag: 0, UnavailableMessage: "The location you selected is not available for all of your dates" },
  ],
  FloorMaps: null,
};

test("call posts JSON with the CSRF token and parses d twice", async () => {
  const calls = [];
  const out = await client(response({ body: { d: JSON.stringify({ hello: 1 }) } }), calls).call("GetAvailabilityList", { a: 1 });
  assert.deepEqual(out, { hello: 1 });
  assert.equal(calls[0].url, "/web/ServerApi.aspx/GetAvailabilityList");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.credentials, "same-origin");
  assert.equal(calls[0].init.headers["dea-CSRFToken"], "tok");
  assert.equal(calls[0].init.headers["X-Requested-With"], "XMLHttpRequest");
  assert.equal(calls[0].init.body, JSON.stringify({ a: 1 }));
});

test("call accepts a d that is already an object", async () => {
  assert.deepEqual(await client(response({ body: { d: { ok: true } } })).call("M", {}), { ok: true });
});

test("no CSRF token, a login redirect, an HTML page or a 401 all mean signed out", async () => {
  const cases = [
    client(response({ body: { d: "{}" } }), [], null),
    client(response({ body: { d: "{}" }, redirected: true, url: "https://x/web/Login.aspx" })),
    client(response({ body: undefined, type: "text/html" })),
    client(response({ status: 401, body: {} })),
  ];
  for (const c of cases) {
    await assert.rejects(c.call("M", {}), (err) => err.signedOut === true);
  }
});

test("a server error shows EMS's message", async () => {
  await assert.rejects(client(response({ status: 500, body: { Message: "Invalid template" } })).call("M", {}), /EMS: Invalid template/);
  await assert.rejects(client(response({ status: 500, body: {} })).call("M", {}), /EMS returned an error \(500\)/);
});

test("a network failure says EMS is unreachable", async () => {
  const c = E.createEmsClient({ getToken: () => "t", fetchImpl: async () => { throw new TypeError("x"); } });
  await assert.rejects(c.call("M", {}), /Couldn't reach EMS/);
});

test("a body without d can't be read", async () => {
  await assert.rejects(client(response({ body: { nope: 1 } })).call("M", {}), /can't read/);
});

test("groupSlots groups by start and end only, largest slot first", () => {
  const slots = E.groupSlots([
    { sessionId: "a", date: "2027-01-17", start: "16:00", end: "17:30" },
    { sessionId: "b", date: "2027-01-10", start: "16:00", end: "17:30" },
    { sessionId: "c", date: "2027-01-23", start: "14:00", end: "15:30" },
    { sessionId: "d", date: "2027-02-03", start: "16:00", end: "17:30" },
  ]);
  assert.deepEqual(slots, [
    { key: "16:00|17:30", start: "16:00", end: "17:30", dates: ["2027-01-10", "2027-01-17", "2027-02-03"], sessionIds: ["a", "b", "d"] },
    { key: "14:00|15:30", start: "14:00", end: "15:30", dates: ["2027-01-23"], sessionIds: ["c"] },
  ]);
});

test("searchBody matches the captured GetAvailabilityList payload", () => {
  const body = E.searchBody(
    { templateId: 71, timeZoneId: 61 },
    { start: "08:00", end: "09:00", dates: ["2027-01-15", "2027-01-21"] },
    { headcount: 8 },
  );
  assert.deepEqual(body.searchData, {
    TemplateId: 71,
    Start: "2027-01-15 08:00:00",
    End: "2027-01-15 09:00:00",
    Dates: ["2027-01-15 00:00:00", "2027-01-21 00:00:00"],
    DatesGmt: null,
    TimeZoneId: 61,
    FilterType: 2,
    IsPam: false,
    BookingId: -1,
    IsVCEdit: false,
    RoomName: null,
    FavoritesOnly: false,
    PageMode: null,
    Cart: [],
  });
  assert.deepEqual(body.filterData.filters.map((f) => [f.filterName, f.value]), [
    ["Locations", "-1"],
    ["SetupTypes", "-1"],
    ["Features", "-1"],
    ["Capacity", 8],
  ]);
  assert.equal(body.includeFloorMaps, false);
  assert.equal(body.existingReservationId, -1);
  assert.equal(E.searchBody({ templateId: 1, timeZoneId: 1 }, { start: "1:00", end: "2:00", dates: ["2027-01-01"] }, { headcount: 0, buildingId: 428 }).filterData.filters[0].value, "428");
});

test("parseAvailability reads the captured search response", () => {
  const rooms = E.parseAvailability(CAPTURED_SEARCH, ["2027-01-15", "2027-01-21"], { headcount: 8 });
  assert.equal(rooms.length, 2, "drops corridors and rooms under the headcount");
  const [b12, cummings] = rooms;
  assert.deepEqual(b12, {
    roomId: 6845,
    name: "Engineer and Comp Science Ctr B12 Conference Room",
    code: "B12",
    buildingId: 428,
    building: "Engineer and Comp Science Ctr",
    capacity: 12,
    type: "Conference Room",
    floor: "Sub Basement Level 1",
    recordType: 1,
    needsApproval: false,
    setupTypeId: 9,
    alert: "",
    charges: false,
    freeDates: ["2027-01-15", "2027-01-21"],
    busyDates: [],
    freeForAll: true,
  });
  assert.equal(cummings.name, "Cummings 105");
  assert.equal(cummings.needsApproval, true);
  assert.equal(cummings.setupTypeId, 14, "falls back to the first available setup type");
  assert.equal(cummings.alert, "Reserved primarily for Thayer events");
  assert.deepEqual(cummings.freeDates, ["2027-01-21"]);
  assert.deepEqual(cummings.busyDates, ["2027-01-15"]);
  assert.equal(cummings.freeForAll, false);
});

test("parseAvailability rejects a result without rooms", () => {
  assert.throws(() => E.parseAvailability({}, []), /can't read/);
});

test("searchSlot runs one search for the slot and parses it", async () => {
  const calls = [];
  const c = client(response({ body: { d: JSON.stringify(CAPTURED_SEARCH) } }), calls);
  const slot = { start: "08:00", end: "09:00", dates: ["2027-01-15", "2027-01-21"], sessionIds: ["a", "b"] };
  const { rooms } = await E.searchSlot(c, { templateId: 71, timeZoneId: 61 }, slot, { headcount: 10 });
  assert.equal(calls.length, 1);
  assert.equal(JSON.parse(calls[0].init.body).searchData.Dates.length, 2);
  assert.deepEqual(rooms.map((r) => r.roomId), [6845, 4636]);
});

const CONTEXT = {
  templateRules: {
    Id: 71,
    TimeZoneId: 61,
    MinuteBias: -300,
    EventTypes: [{ Id: 67, Description: "Conference" }],
    SetupTypes: [{ Id: 9, Description: "Conference" }],
    Facilities: [
      { Id: 428, Description: "Engineer and Comp Science Ctr" },
      { Id: 101, Description: "Cummings Hall" },
    ],
    MaxBookings: 25,
    MaxDays: 365,
    FirstAllowedBookingDate: "2026-12-14T00:00:00",
    LastAllowedBookingDate: "/Date(1811995200000)/",
    ReserveStatus: 1,
    RequestStatus: 2,
    ReservationsRequireContactPhone: true,
    ReservationsRequireContactEmail: false,
  },
  groups: [{ GroupId: 1001, GroupName: "Example Group", ContactsRequired: true }],
  modelTemplateId: 71,
};

test("parseTemplateRules turns the page's template into the extension's config", () => {
  assert.deepEqual(E.parseTemplateRules(CONTEXT), {
    ok: true,
    templateId: 71,
    timeZoneId: 61,
    minuteBias: -300,
    eventTypes: [{ id: 67, label: "Conference" }],
    conferenceEventTypeId: 67,
    setupTypes: [{ id: 9, label: "Conference" }],
    defaultSetupTypeId: 9,
    buildings: [
      { id: 428, label: "Engineer and Comp Science Ctr" },
      { id: 101, label: "Cummings Hall" },
    ],
    maxBookings: 25,
    maxDays: 365,
    firstDate: "2026-12-14",
    lastDate: "2027-06-03",
    reserveStatus: 1,
    requestStatus: 2,
    requireContactPhone: true,
    requireContactEmail: false,
    groups: [{ id: 1001, name: "Example Group", contactsRequired: true }],
  });
});

test("parseTemplateRules asks for a template when there isn't one", () => {
  assert.deepEqual(E.parseTemplateRules(null), { ok: false, reason: "noTemplate" });
  assert.deepEqual(E.parseTemplateRules({ templateRules: null }), { ok: false, reason: "noTemplate" });
  assert.deepEqual(E.parseTemplateRules({ templateRules: { ...CONTEXT.templateRules, Id: 0 }, modelTemplateId: 71 }), { ok: false, reason: "noTemplate" });
  assert.deepEqual(E.parseTemplateRules({ templateRules: { ...CONTEXT.templateRules, TimeZoneId: 0 } }), { ok: false, reason: "noTimeZone" });
});

test("parseTemplateRules falls back to the page model's template id", () => {
  const { Id, ...rest } = CONTEXT.templateRules;
  assert.equal(E.parseTemplateRules({ templateRules: rest, modelTemplateId: 72 }).templateId, 72);
});

test("parseTemplateRules tolerates missing lists, other date formats and no Conference type", () => {
  const c = E.parseTemplateRules({
    templateRules: { Id: 71, TimeZoneId: 61, EventTypes: [{ Id: 5, Description: "Meeting" }], FirstAllowedBookingDate: "1/5/2027", Facilities: [{ Description: "No id" }] },
  });
  assert.equal(c.conferenceEventTypeId, null);
  assert.equal(c.firstDate, "2027-01-05");
  assert.equal(c.lastDate, null);
  assert.deepEqual(c.buildings, []);
  assert.deepEqual(c.setupTypes, []);
  assert.equal(c.defaultSetupTypeId, null);
  assert.deepEqual(c.groups, []);
});

test("splitByWindow keeps sessions inside the booking dates and flags MaxBookings", () => {
  const sessions = ["2026-12-10", "2026-12-14", "2027-01-05", "2027-07-01"].map((date) => ({ date }));
  const { inWindow, outside, overLimit } = E.splitByWindow(sessions, { firstDate: "2026-12-14", lastDate: "2027-06-03", maxBookings: 1 });
  assert.deepEqual(inWindow.map((s) => s.date), ["2026-12-14", "2027-01-05"]);
  assert.deepEqual(outside.map((s) => s.date), ["2026-12-10", "2027-07-01"]);
  assert.equal(overLimit, 1);
  assert.equal(E.splitByWindow(sessions, { firstDate: null, lastDate: null, maxBookings: 25 }).inWindow.length, 4);
  assert.equal(E.splitByWindow(sessions, { firstDate: null, lastDate: null, maxBookings: null }).overLimit, null);
});

test("RecordType 1 is a reserve (confirmed) and 2 a request (pending)", () => {
  assert.equal(E.approvalStatusFor(1), "confirmed");
  assert.equal(E.approvalStatusFor(2), "pending");
  assert.equal(E.approvalStatusFor(3), null);
});

test("an expired EMS session says to refresh and sign in", async () => {
  await assert.rejects(client(response({ body: undefined, type: "text/html" })).call("M", {}), /EMS session expired, refresh the EMS page and sign in/);
});

test("parseAvailability falls back to the template's first setup type", () => {
  const [room] = E.parseAvailability({ Availability: [{ RoomId: 3, Capacity: 10, RoomTypeDescription: "Classroom", DefaultSetupTypeId: 0, AvailableSetupTypes: "" }] }, ["2027-01-15"], { defaultSetupTypeId: 9 });
  assert.equal(room.setupTypeId, 9);
});
