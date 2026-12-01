import { describe, expect, it } from "vitest";
import { overlapsTerm, toOfferingOption } from "../progress-offerings";

const term = { startDate: new Date("2026-09-14T04:00:00Z"), endDate: new Date("2026-12-04T05:00:00Z") };
const at = (iso: string) => new Date(iso);

describe("toOfferingOption", () => {
  it("maps dates and sessions to Eastern days, earliest first", () => {
    const o = toOfferingOption(
      {
        id: "o1",
        title: "Intro to Design",
        type: "Miniseries",
        status: "Published",
        startsAt: at("2026-10-05T14:00:00Z"),
        endsAt: at("2026-11-21T02:00:00Z"),
        sessions: [{ datetime: at("2026-11-04T23:00:00Z") }, { datetime: at("2026-10-05T22:00:00Z") }],
      },
      term,
    );
    expect(o).toEqual({
      id: "o1",
      name: "Intro to Design",
      type: "Miniseries",
      status: "Published",
      startsOn: "2026-10-05",
      endsOn: "2026-11-20",
      sessions: ["2026-10-05", "2026-11-04"],
      thisTerm: true,
    });
  });
});

describe("overlapsTerm", () => {
  const row = (startsAt: string | null, endsAt: string | null, sessions: string[] = []) => ({
    startsAt: startsAt ? at(startsAt) : null,
    endsAt: endsAt ? at(endsAt) : null,
    sessions: sessions.map((datetime) => ({ datetime: at(datetime) })),
  });

  it("counts an offering that runs inside the term", () => {
    expect(overlapsTerm(row("2026-10-01T12:00:00Z", "2026-11-01T12:00:00Z"), term)).toBe(true);
  });

  it("counts an offering that starts before and ends inside the term", () => {
    expect(overlapsTerm(row("2026-08-01T12:00:00Z", "2026-09-20T12:00:00Z"), term)).toBe(true);
  });

  it("leaves out an offering in a later term", () => {
    expect(overlapsTerm(row("2027-01-10T12:00:00Z", "2027-02-20T12:00:00Z"), term)).toBe(false);
  });

  it("counts an undated draft so it can be linked", () => {
    expect(overlapsTerm(row(null, null), term)).toBe(true);
  });

  it("counts an offering with only a session in the term", () => {
    expect(overlapsTerm(row(null, null, ["2026-10-10T20:00:00Z"]), term)).toBe(true);
    expect(overlapsTerm(row(null, null, ["2027-02-10T20:00:00Z"]), term)).toBe(false);
  });

  it("counts everything when there is no current term", () => {
    expect(overlapsTerm(row("2030-01-01T12:00:00Z", "2030-02-01T12:00:00Z"), null)).toBe(true);
  });
});
