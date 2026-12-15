import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SOURCE = readFileSync(new URL("../lib/page-context.js", import.meta.url), "utf8");

function run(globals) {
  const posted = [];
  const listeners = [];
  const window = {
    ...globals,
    location: { origin: "https://dartmouth.emscloudservice.com" },
    postMessage: (data, origin) => posted.push({ data, origin }),
    addEventListener: (type, fn) => listeners.push(fn),
  };
  window.window = window;
  vm.runInContext(SOURCE, vm.createContext({ window, JSON }));
  const request = () => listeners.forEach((fn) => fn({ source: window, data: { source: "dali-ems-content", type: "context-request" } }));
  return { posted, request, window };
}

const observable = (v) => () => v;

const RULES = {
  Id: 71,
  TimeZoneId: 61,
  TimeZones: [{ MinuteBias: -300, Description: "Eastern" }],
  EventTypes: [{ Id: 67, Description: "Conference", Nested: { secret: 1 } }],
  SetupTypes: [{ Id: 9, Description: "Conference" }],
  Facilities: [{ Id: 428, Description: "ECSC" }, { Id: 101, Description: "Cummings" }],
  MaxBookings: 25,
  MaxDays: 365,
  FirstAllowedBookingDate: "2026-12-14T00:00:00",
  LastAllowedBookingDate: "2027-06-03T00:00:00",
  ReserveStatus: 1,
  RequestStatus: 2,
  Parameters: { ReservationsRequireContactPhone: true, ReservationsRequireContactEmail: false, Other: "x" },
  Unlisted: "should not pass",
};

test("posts only the listed template fields and bookable groups on load", () => {
  const { posted } = run({
    templateRules: RULES,
    groups: [
      { GroupId: 0, GroupName: "(select)", ContactsRequired: false },
      { GroupId: 1001, GroupName: "Example Group", ContactsRequired: true, Email: "group@example.edu" },
    ],
    roomRequestModel: { templateId: observable(71), other: "x" },
  });
  assert.equal(posted.length, 1);
  assert.equal(posted[0].origin, "https://dartmouth.emscloudservice.com");
  assert.equal(posted[0].data.source, "dali-ems-page");
  assert.deepEqual(posted[0].data.context, {
    templateRules: {
      Id: 71,
      TimeZoneId: 61,
      MinuteBias: -300,
      EventTypes: [{ Id: 67, Description: "Conference" }],
      SetupTypes: [{ Id: 9, Description: "Conference" }],
      Facilities: [{ Id: 428, Description: "ECSC" }, { Id: 101, Description: "Cummings" }],
      MaxBookings: 25,
      MaxDays: 365,
      FirstAllowedBookingDate: "2026-12-14T00:00:00",
      LastAllowedBookingDate: "2027-06-03T00:00:00",
      ReserveStatus: 1,
      RequestStatus: 2,
      ReservationsRequireContactPhone: true,
      ReservationsRequireContactEmail: false,
    },
    groups: [{ GroupId: 1001, GroupName: "Example Group", ContactsRequired: true }],
    modelTemplateId: 71,
  });
});

test("posts again when the content script asks, with the current template", () => {
  const p = run({ templateRules: { ...RULES, Id: 0 } });
  p.window.templateRules = RULES;
  p.request();
  assert.equal(p.posted.length, 2);
  assert.equal(p.posted[0].data.context.templateRules.Id, 0);
  assert.equal(p.posted[1].data.context.templateRules.Id, 71);
});

test("posts an empty context on pages without a template", () => {
  const { posted } = run({});
  assert.deepEqual(posted[0].data.context, { templateRules: null, groups: [], modelTemplateId: null });
});
