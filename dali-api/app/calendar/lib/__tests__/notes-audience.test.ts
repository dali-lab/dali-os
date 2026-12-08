import { describe, expect, it } from "vitest";
import {
  guestChangeBody,
  guestChangeNotesLine,
  guestChanges,
  joinNames,
  notesAudienceSentence,
  notesStayLine,
} from "~/calendar/lib/notes-audience";

describe("notesAudienceSentence", () => {
  it("says the lab can open notes filed lab-wide", () => {
    expect(notesAudienceSentence({ who: "lab", guests: 0, people: 5 })).toBe("Everyone in the lab can open them.");
  });

  it("names the project team and the guests outside it", () => {
    expect(notesAudienceSentence({ who: "project", projectName: "Atlas", guests: 2, people: 4 })).toBe(
      "The Atlas team and 2 guests can open them.",
    );
    expect(notesAudienceSentence({ who: "project", projectName: "Atlas", guests: 1, people: 4 })).toBe(
      "The Atlas team and 1 guest can open them.",
    );
    expect(notesAudienceSentence({ who: "project", projectName: "Atlas", guests: 0, people: 4 })).toBe(
      "The Atlas team can open them.",
    );
  });

  it("says Core, with guests when some were let in", () => {
    expect(notesAudienceSentence({ who: "core", guests: 0, people: 3 })).toBe("Core can open them.");
    expect(notesAudienceSentence({ who: "core", guests: 2, people: 3 })).toBe("Core and 2 guests can open them.");
  });

  it("counts the people when only the invited can open them", () => {
    expect(notesAudienceSentence({ who: "invited", guests: 0, people: 3 })).toBe("Only these 3 people can open them.");
    expect(notesAudienceSentence({ who: "invited", guests: 0, people: 1 })).toBe("Only 1 person can open them.");
  });
});

describe("notesStayLine", () => {
  it("counts the pages and says where they stay", () => {
    expect(notesStayLine(6, "General › Meetings")).toBe(
      "The 6 pages of notes stay in General › Meetings, open to the same people.",
    );
    expect(notesStayLine(1, "General › Meetings")).toBe(
      "The page of notes stays in General › Meetings, open to the same people.",
    );
  });
});

describe("guest change copy", () => {
  it("joins names with commas and an and", () => {
    expect(joinNames(["Ada"])).toBe("Ada");
    expect(joinNames(["Ada", "Lin"])).toBe("Ada and Lin");
    expect(joinNames(["Ada", "Lin", "Mei"])).toBe("Ada, Lin and Mei");
  });

  it("names who is added and removed from every week", () => {
    expect(guestChangeBody({ added: ["Mei Chen"], removed: ["Lin Wu"], meetingTitle: "Sync", everyWeek: true })).toBe(
      "Adds Mei Chen and removes Lin Wu from every week of Sync.",
    );
    expect(guestChangeBody({ added: ["Mei Chen"], removed: [], meetingTitle: "Sync", everyWeek: false })).toBe(
      "Adds Mei Chen to Sync.",
    );
    expect(guestChangeBody({ added: [], removed: ["Lin Wu"], meetingTitle: "Sync", everyWeek: true })).toBe(
      "Removes Lin Wu from every week of Sync.",
    );
  });

  it("says what each side can do with the notes", () => {
    expect(guestChangeNotesLine(["Mei Chen"], ["Lin Wu"])).toBe(
      "Mei Chen can open the notes, earlier pages included. Lin Wu can't open them through this meeting any more.",
    );
    expect(guestChangeNotesLine(["Mei Chen"], [])).toBe("Mei Chen can open the notes, earlier pages included.");
    expect(guestChangeNotesLine([], ["Lin Wu"])).toBe("Lin Wu can't open the notes through this meeting any more.");
  });

  it("diffs the invited lists", () => {
    expect(guestChanges(["a", "b"], ["b", "c"])).toEqual({ added: ["c"], removed: ["a"] });
    expect(guestChanges(["a"], ["a"])).toEqual({ added: [], removed: [] });
  });
});
