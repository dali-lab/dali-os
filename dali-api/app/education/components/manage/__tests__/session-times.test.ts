import { expect, it } from "vitest";
import { addDays, formatDayLabel, localTimes, nextSessionDefaults, timeFromMinutes } from "../session-times";

const friday = { datetime: "2027-01-08T23:00:00Z", endsAt: "2027-01-09T00:30:00Z", location: "DALI Space" };

it("reads a session's day and hours in Eastern time, past midnight UTC", () => {
  expect(localTimes(friday)).toEqual({ date: "2027-01-08", start: "18:00", end: "19:30" });
});

it("leaves the end empty when there is none, or it falls on another day", () => {
  expect(localTimes({ ...friday, endsAt: null }).end).toBe("");
  expect(localTimes({ ...friday, endsAt: "2027-01-09T16:00:00Z" }).end).toBe("");
});

it("starts a new session a week after the latest one, at the same hours and place", () => {
  const earlier = { datetime: "2027-01-01T15:00:00Z", endsAt: "2027-01-01T16:00:00Z", location: "Elsewhere" };
  expect(nextSessionDefaults([friday, earlier])).toEqual({ date: "2027-01-15", start: "18:00", end: "19:30", location: "DALI Space" });
  expect(nextSessionDefaults([{ ...friday, endsAt: null, location: null }])).toMatchObject({ end: "19:00", location: "" });
});

it("keeps the clock time over a daylight saving change", () => {
  const march = { datetime: "2027-03-12T23:00:00Z", endsAt: "2027-03-13T00:00:00Z", location: null };
  expect(nextSessionDefaults([march])).toMatchObject({ date: "2027-03-19", start: "18:00", end: "19:00" });
});

it("offers this evening when there are no sessions, in Eastern time", () => {
  expect(nextSessionDefaults([], new Date("2027-01-09T03:00:00Z"))).toEqual({ date: "2027-01-08", start: "18:00", end: "19:00", location: "" });
});

it("moves days over a month's end and never leaves the day", () => {
  expect(addDays("2027-02-26", 7)).toBe("2027-03-05");
  expect(timeFromMinutes(25 * 60)).toBe("23:59");
  expect(formatDayLabel("2027-01-08")).toBe("Fri, Jan 8");
});
