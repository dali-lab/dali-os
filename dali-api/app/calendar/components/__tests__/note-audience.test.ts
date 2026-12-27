import { describe, expect, it } from "vitest";
import {
  emptyMeetingNote,
  GENERAL_SPACE,
  CORE_SPACE,
  type MeetingNoteState,
  type NoteSpace,
} from "~/calendar/components/meeting-note";
import {
  displayPath,
  invitedPersonIds,
  noteAudienceSentence,
  noteAudienceShowsFaces,
  noteSavedIn,
} from "~/calendar/components/note-audience";

const project: NoteSpace = { workspaceType: "Project", workspaceId: "p1", label: "Atlas" };

const newIn = (space: NoteSpace, over: Partial<MeetingNoteState> = {}): MeetingNoteState => ({
  ...emptyMeetingNote,
  enabled: true,
  place: { kind: "new", title: "Sync", titleEdited: false, templatePageId: null, space },
  ...over,
});

const existing = (who?: "lab" | "project" | "core" | "invited"): MeetingNoteState => ({
  ...emptyMeetingNote,
  enabled: true,
  place: { kind: "existing", notebook: { id: "n1", title: "Weekly", path: "General ▸ Meetings", workspaceType: "Lab", workspaceId: null, who } },
});

const people = (peopleCount: number, guestCount = 0) => ({ peopleCount, guestCount });

describe("noteAudienceSentence", () => {
  it("is null until a notebook is chosen", () => {
    expect(noteAudienceSentence({ ...emptyMeetingNote, enabled: true }, people(3))).toBeNull();
  });

  it("counts the people invited and guests for a General notebook that is private by default", () => {
    expect(noteAudienceSentence(newIn(GENERAL_SPACE), people(3, 2))).toBe("Only these 5 people can open them.");
  });

  it("does not claim a count it does not have", () => {
    expect(noteAudienceSentence(newIn(GENERAL_SPACE), people(0))).toBe("Only the people invited can open them.");
  });

  it("does not pluralize a lone person", () => {
    expect(noteAudienceSentence(newIn(GENERAL_SPACE), people(1))).toBe("Only 1 person can open them.");
  });

  it("says everyone in the lab only when the organizer chose that", () => {
    expect(noteAudienceSentence(newIn(GENERAL_SPACE, { audience: "lab" }), people(3))).toBe("Everyone in the lab can open them.");
    expect(noteAudienceSentence(newIn(GENERAL_SPACE, { audience: "invitees" }), people(3))).toBe("Only these 3 people can open them.");
  });

  it("names the project team and counts guests for a project notebook", () => {
    expect(noteAudienceSentence(newIn(project), people(4, 0))).toBe("The Atlas team can open them.");
    expect(noteAudienceSentence(newIn(project), people(4, 1))).toBe("The Atlas team and 1 guest can open them.");
    expect(noteAudienceSentence(newIn(project), people(4, 3))).toBe("The Atlas team and 3 guests can open them.");
  });

  it("says Core for a Core notebook, whatever the audience", () => {
    expect(noteAudienceSentence(newIn(CORE_SPACE, { audience: "lab" }), people(4))).toBe("Core can open them.");
  });

  it.each([
    ["lab", "Everyone in the lab can open them."],
    ["project", "The project team can open them."],
    ["core", "Core can open them."],
    ["invited", "Only the people it is shared with and the people invited can open them."],
    [undefined, "People who can open that notebook can open them."],
  ] as const)("describes an existing notebook that %s", (who, sentence) => {
    expect(noteAudienceSentence(existing(who), people(3))).toBe(sentence);
  });
});

describe("noteAudienceShowsFaces", () => {
  it("hides faces when everyone in the lab can open the notes", () => {
    expect(noteAudienceShowsFaces(newIn(GENERAL_SPACE, { audience: "lab" }))).toBe(false);
    expect(noteAudienceShowsFaces(existing("lab"))).toBe(false);
  });

  it("shows faces otherwise, and nothing before a choice", () => {
    expect(noteAudienceShowsFaces(newIn(GENERAL_SPACE, { audience: "invitees" }))).toBe(true);
    expect(noteAudienceShowsFaces(newIn(project, { audience: "lab" }))).toBe(true);
    expect(noteAudienceShowsFaces(existing("invited"))).toBe(true);
    expect(noteAudienceShowsFaces(emptyMeetingNote)).toBe(false);
  });
});

describe("noteSavedIn", () => {
  it("prefers a chosen folder, then the server's path, then the space", () => {
    expect(noteSavedIn(newIn(GENERAL_SPACE, { newPath: "General ▸ Meetings" }))).toBe("General › Meetings");
    expect(noteSavedIn(newIn(GENERAL_SPACE))).toBe("General");
    expect(noteSavedIn(existing())).toBe("General › Meetings");
    expect(noteSavedIn(emptyMeetingNote)).toBeNull();
  });

  it("leads a project's path with the project, not the Projects space", () => {
    expect(noteSavedIn(newIn(project, { newPath: "Projects ▸ Atlas ▸ Meetings" }))).toBe("Atlas › Meetings");
    expect(displayPath("Projects ▸ Atlas ▸ Meetings ▸ Weekly")).toBe("Atlas › Meetings › Weekly");
  });

  it("shows the Core path as the server gave it", () => {
    expect(noteSavedIn(newIn(CORE_SPACE, { newPath: "Core ▸ Meetings" }))).toBe("Core › Meetings");
    expect(noteSavedIn(newIn(CORE_SPACE, { newPath: "Core" }))).toBe("Core");
  });
});

describe("invitedPersonIds", () => {
  it("lists the organizer first and each person once", () => {
    expect(invitedPersonIds("u1", ["u2", "u1", "u3", "u2"])).toEqual(["u1", "u2", "u3"]);
    expect(invitedPersonIds(undefined, ["u2"])).toEqual(["u2"]);
  });
});
