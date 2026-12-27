import { describe, expect, it, vi } from "vitest";
import { restrictedLine, ruleLine, seriesOfferOf } from "~/components/notebooks/note-meeting-info";

vi.setSystemTime(new Date("2026-10-25T16:00:00Z"));

describe("restrictedLine", () => {
  it("counts the people who can open it", () => {
    expect(restrictedLine(6)).toBe("Only these 6 people can open it.");
    expect(restrictedLine(1)).toBe("Only 1 person can open it.");
  });
});

describe("ruleLine", () => {
  const rule = { meetingId: "m1", notebookTitle: "Weekly notes", setByName: "Ada Lovelace", setAt: "2026-09-20T12:00:00.000Z", canStop: true };

  it("says who set it and when", () => {
    expect(ruleLine(rule)).toBe("New pages go to Weekly notes. Set by Ada Lovelace on Sep 20.");
  });

  it("names only the notebook when the choice was not recorded", () => {
    expect(ruleLine({ ...rule, setByName: null, setAt: null })).toBe("New pages go to Weekly notes.");
    expect(ruleLine({ ...rule, setAt: null })).toBe("New pages go to Weekly notes.");
  });
});

describe("seriesOfferOf", () => {
  it("reads the offer a move answers with", () => {
    expect(
      seriesOfferOf({
        ok: true,
        seriesOffer: { meetingId: "m1", meetingTitle: "Sync", notebookId: "nb1", notebookTitle: "Notes", occurrenceStart: "2026-09-10T15:00:00.000Z" },
      }),
    ).toEqual({ meetingId: "m1", meetingTitle: "Sync", notebookId: "nb1", notebookTitle: "Notes", occurrenceStart: "2026-09-10T15:00:00.000Z" });
  });

  it("fills in what a thin offer leaves out", () => {
    expect(seriesOfferOf({ seriesOffer: { meetingId: "m1", notebookId: "nb1" } })).toEqual({
      meetingId: "m1",
      meetingTitle: null,
      notebookId: "nb1",
      notebookTitle: "that notebook",
      occurrenceStart: null,
    });
  });

  it("is null when there is no offer or a malformed one", () => {
    expect(seriesOfferOf(undefined)).toBeNull();
    expect(seriesOfferOf({ ok: true })).toBeNull();
    expect(seriesOfferOf({ seriesOffer: { meetingId: "m1" } })).toBeNull();
    expect(seriesOfferOf({ seriesOffer: { notebookId: "nb1" } })).toBeNull();
  });
});
