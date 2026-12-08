import { describe, expect, it } from "vitest";
import {
  CORE_SPACE,
  GENERAL_SPACE,
  HISTORY_REASON,
  SERIES_REASON,
  clearPlace,
  defaultNotebookQueryString,
  emptyMeetingNote,
  folderFilingOf,
  inviteOf,
  inviteSpaceOf,
  meetingNoteActive,
  meetingNotePayload,
  meetingNoteValid,
  notebookChoiceOf,
  pickerSpaceOf,
  spaceChoiceOf,
  placeLine,
  spaceOfGroup,
  withAudience,
  withDefault,
  withEnabled,
  withNewFolder,
  withNewForMeeting,
  withNewNotebook,
  withPickedNotebook,
  withPrefilledTitle,
  withSimpleDefault,
  withTemplate,
  withTitle,
  type DefaultNotebookResult,
  type MeetingNoteState,
  type NoteSpace,
  type PlaceNotebook,
} from "~/calendar/components/meeting-note";

const labNb: PlaceNotebook = { id: "nb1", title: "Weekly", path: "General ▸ Meetings", workspaceType: "Lab", workspaceId: null };
const projectNb: PlaceNotebook = {
  id: "nb2",
  title: "Standup",
  path: "Projects ▸ Atlas ▸ Meetings",
  workspaceType: "Project",
  workspaceId: "p1",
};
const atlas: NoteSpace = { workspaceType: "Project", workspaceId: "p1", label: "Atlas" };
const lab: NoteSpace = GENERAL_SPACE;
const noInvite = inviteOf([]);

const on = (over: Partial<MeetingNoteState> = {}): MeetingNoteState => ({ ...emptyMeetingNote, enabled: true, ...over });
const existing = (nb: PlaceNotebook, over: Partial<MeetingNoteState> = {}) =>
  on({ place: { kind: "existing", notebook: nb }, ...over });
const fresh = (space: NoteSpace = lab, title = "Sync") => withNewNotebook(on(), space, title);

describe("validity", () => {
  it("accepts anything while notes are off", () => {
    expect(meetingNoteValid(emptyMeetingNote)).toBe(true);
    expect(meetingNoteValid({ ...emptyMeetingNote, whiteboard: true })).toBe(true);
  });

  it("needs a place once notes are on", () => {
    expect(meetingNoteValid(on())).toBe(false);
  });

  it("accepts an existing notebook", () => {
    expect(meetingNoteValid(existing(labNb))).toBe(true);
  });

  it("needs a name for a new notebook", () => {
    expect(meetingNoteValid(fresh(lab, "Sync"))).toBe(true);
    expect(meetingNoteValid(fresh(lab, ""))).toBe(false);
    expect(meetingNoteValid(fresh(lab, "   "))).toBe(false);
  });
});

describe("activity", () => {
  it("counts a note or a whiteboard", () => {
    expect(meetingNoteActive(emptyMeetingNote)).toBe(false);
    expect(meetingNoteActive(on())).toBe(true);
    expect(meetingNoteActive({ ...emptyMeetingNote, whiteboard: true })).toBe(true);
  });
});

describe("meetingNotePayload", () => {
  it("is empty with neither asset", () => {
    expect(meetingNotePayload(emptyMeetingNote, inviteOf([{ projectId: "p1", systemKey: null }]))).toEqual({});
  });

  it("sends an existing notebook by id", () => {
    expect(meetingNotePayload(existing(labNb), noInvite)).toEqual({
      note: true,
      whiteboard: false,
      notebook: { existingId: "nb1" },
    });
  });

  it("sends a new notebook's trimmed title and template", () => {
    const s = withTemplate(withNewNotebook(on(), lab, "  Sync  "), "t1");
    expect(meetingNotePayload(s, noInvite).notebook).toEqual({
      title: "Sync",
      templatePageId: "t1",
      space: { kind: "lab" },
    });
  });

  it("sends only the notebook choice, never places, links or locations", () => {
    const out = meetingNotePayload(fresh(), noInvite);
    expect(Object.keys(out).sort()).toEqual(["note", "notebook", "whiteboard"]);
    expect(Object.keys(out.notebook as object).sort()).toEqual(["space", "templatePageId", "title"]);
  });

  it("takes the project from a single invited group first", () => {
    const invite = inviteOf([{ projectId: "p9", systemKey: null }]);
    expect(meetingNotePayload(existing(projectNb), invite)).toMatchObject({ projectId: "p9" });
  });

  it("falls back to the picked notebook's project", () => {
    expect(meetingNotePayload(existing(projectNb), noInvite)).toMatchObject({ projectId: "p1" });
  });

  it("falls back to a new notebook's project space", () => {
    expect(meetingNotePayload(fresh(atlas), noInvite)).toMatchObject({ projectId: "p1" });
  });

  it("sends no project for the Lab or an unplaced default", () => {
    expect(meetingNotePayload(existing(labNb), noInvite)).not.toHaveProperty("projectId");
    expect(meetingNotePayload(fresh(lab), noInvite)).not.toHaveProperty("projectId");
    expect(
      meetingNotePayload(existing({ id: "d", title: "D", path: "x", workspaceType: null, workspaceId: null }), noInvite),
    ).not.toHaveProperty("projectId");
  });

  it("does not take a project from several invited groups", () => {
    const invite = inviteOf([
      { projectId: "p1", systemKey: null },
      { projectId: "p2", systemKey: null },
    ]);
    expect(invite.projectId).toBeNull();
  });

  it("flags a Core meeting only from the invite", () => {
    const core = inviteOf([{ projectId: null, systemKey: "core" }]);
    expect(meetingNotePayload(existing(labNb), core)).toMatchObject({ isCoreMeeting: true });
    expect(meetingNotePayload(existing(labNb), noInvite)).not.toHaveProperty("isCoreMeeting");
    expect(meetingNotePayload(fresh(), noInvite)).not.toHaveProperty("isCoreMeeting");
  });

  it("flags a Core meeting from a new notebook in the Core space, even with no Core group invited", () => {
    expect(meetingNotePayload(fresh(CORE_SPACE), noInvite)).toMatchObject({
      isCoreMeeting: true,
      notebook: { space: { kind: "core" } },
    });
  });

  it("does not flag Core for a new notebook in General or a project", () => {
    expect(meetingNotePayload(fresh(lab), noInvite)).not.toHaveProperty("isCoreMeeting");
    expect(meetingNotePayload(fresh(atlas), noInvite)).not.toHaveProperty("isCoreMeeting");
  });

  it("sends the project space a new notebook was started in", () => {
    expect(meetingNotePayload(fresh(atlas), noInvite)).toMatchObject({
      projectId: "p1",
      notebook: { space: { kind: "project", projectId: "p1" } },
    });
  });

  it("flags Core when it is one of several invited groups", () => {
    const invite = inviteOf([
      { projectId: "p1", systemKey: null },
      { projectId: null, systemKey: "core" },
    ]);
    expect(invite).toEqual({ projectId: null, coreInvited: true });
  });

  it("sends a whiteboard alone without a notebook", () => {
    expect(meetingNotePayload({ ...emptyMeetingNote, whiteboard: true }, noInvite)).toEqual({
      note: false,
      whiteboard: true,
    });
  });

  it("sends the notebook with a note enabled but no place only as the missing choice", () => {
    expect(meetingNotePayload(on(), noInvite)).toEqual({ note: true, whiteboard: false });
    expect(notebookChoiceOf(on())).toBeNull();
  });

  it("sends the notebook only while notes are enabled", () => {
    const s = { ...existing(labNb), enabled: false, whiteboard: true };
    expect(meetingNotePayload(s, noInvite)).toEqual({ note: false, whiteboard: true });
  });
});

describe("invite helpers", () => {
  it("names the space of a single project group", () => {
    expect(inviteSpaceOf([{ projectId: "p1", systemKey: null, name: "Atlas" }])).toEqual(atlas);
  });

  it("names Core for the Core group", () => {
    expect(inviteSpaceOf([{ projectId: null, systemKey: "core", name: "Core" }])).toEqual(CORE_SPACE);
    expect(CORE_SPACE.core).toBe(true);
  });

  it("falls back to General when the viewer cannot file in Core", () => {
    expect(inviteSpaceOf([{ projectId: null, systemKey: "core", name: "Core", canFile: false }])).toEqual(GENERAL_SPACE);
    expect(
      inviteSpaceOf([
        { projectId: null, systemKey: "core", name: "Core", canFile: false },
        { projectId: null, systemKey: null, name: "Everyone" },
      ]),
    ).toEqual(GENERAL_SPACE);
  });

  it("still names Core when another invited group is the one that is blocked", () => {
    expect(
      inviteSpaceOf([
        { projectId: null, systemKey: "core", name: "Core" },
        { projectId: "p2", systemKey: null, name: "Beta", canFile: false },
      ]),
    ).toEqual(CORE_SPACE);
  });

  it("falls back to General for a project the viewer is not on", () => {
    expect(inviteSpaceOf([{ projectId: "p1", systemKey: null, name: "Atlas", canFile: false }])).toEqual(GENERAL_SPACE);
  });

  it("does not offer a blocked project as the invite's project", () => {
    expect(inviteOf([{ projectId: "p1", systemKey: null, canFile: false }]).projectId).toBeNull();
    expect(inviteOf([{ projectId: "p1", systemKey: null, canFile: true }]).projectId).toBe("p1");
  });

  it("gives no space for a group the viewer cannot file in", () => {
    expect(spaceOfGroup({ projectId: "p1", systemKey: null, name: "Atlas", canFile: false })).toBeNull();
    expect(spaceOfGroup({ projectId: null, systemKey: "core", name: "Core", canFile: false })).toBeNull();
  });

  it("names General otherwise, never Lab", () => {
    expect(GENERAL_SPACE.label).toBe("General");
    expect(inviteSpaceOf([])).toEqual(lab);
    expect(inviteSpaceOf([{ projectId: null, systemKey: null, name: "Everyone" }])).toEqual(lab);
  });

  it("gives a group's space, or none for a plain group", () => {
    expect(spaceOfGroup({ projectId: "p1", systemKey: null, name: "Atlas" })).toEqual(atlas);
    expect(spaceOfGroup({ projectId: null, systemKey: "core", name: "Core" })).toEqual(CORE_SPACE);
    expect(spaceOfGroup({ projectId: null, systemKey: "offering:o1", name: "Studio" })).toBeNull();
  });
});

describe("space mapping", () => {
  it("maps each space to the choice the server files by", () => {
    expect(spaceChoiceOf(lab)).toEqual({ kind: "lab" });
    expect(spaceChoiceOf(CORE_SPACE)).toEqual({ kind: "core" });
    expect(spaceChoiceOf(atlas)).toEqual({ kind: "project", projectId: "p1" });
  });

  it("does not take the Core label for the Core space", () => {
    expect(spaceChoiceOf({ ...lab, label: "Core" })).toEqual({ kind: "lab" });
  });

  it("lists Core notebooks by their own workspace type, not the whole Lab", () => {
    expect(pickerSpaceOf(CORE_SPACE)).toEqual({ workspaceType: "Core", workspaceId: null });
    expect(pickerSpaceOf(lab)).toEqual({ workspaceType: "Lab", workspaceId: null });
    expect(pickerSpaceOf(atlas)).toEqual({ workspaceType: "Project", workspaceId: "p1" });
  });
});

describe("the place line", () => {
  it("reads title and path for an existing notebook", () => {
    expect(placeLine({ kind: "existing", notebook: projectNb })).toBe("Standup · Projects ▸ Atlas ▸ Meetings");
  });

  it("names a new notebook and its space", () => {
    expect(placeLine(fresh(atlas, " Sync ").place!)).toBe("New notebook “Sync” · Atlas");
  });
});

describe("state transitions", () => {
  it("clears the place and reason when notes are turned off", () => {
    const s = withEnabled(existing(labNb, { reason: "x", auto: true }), false);
    expect(s).toMatchObject({ enabled: false, place: null, reason: null, auto: false });
  });

  it("keeps the whiteboard through turning notes on and off", () => {
    expect(withEnabled({ ...emptyMeetingNote, whiteboard: true }, true).whiteboard).toBe(true);
    expect(withEnabled({ ...on(), whiteboard: true }, false).whiteboard).toBe(true);
  });

  it("picking a notebook replaces the place and marks it manual", () => {
    const s = withPickedNotebook(existing(labNb, { auto: true, reason: SERIES_REASON }), projectNb);
    expect(s).toMatchObject({ place: { kind: "existing", notebook: { id: "nb2" } }, reason: null, auto: false });
  });

  it("starts a new notebook with the given title and space", () => {
    expect(fresh(atlas, "Sync").place).toEqual({
      kind: "new",
      title: "Sync",
      titleEdited: false,
      templatePageId: null,
      space: atlas,
    });
  });

  it("clears a place", () => {
    expect(clearPlace(existing(labNb, { reason: "x" }))).toMatchObject({ place: null, reason: null, auto: false, dismissed: true });
  });

  it("ignores title and template edits without a new notebook", () => {
    const s = existing(labNb);
    expect(withTitle(s, "x")).toBe(s);
    expect(withTemplate(s, "t")).toBe(s);
    expect(withPrefilledTitle(s, "x")).toBe(s);
  });
});

describe("the new notebook's title", () => {
  it("follows the meeting title until edited", () => {
    let s = fresh(lab, "Sync");
    s = withPrefilledTitle(s, "Sync 2");
    expect(s.place).toMatchObject({ title: "Sync 2", titleEdited: false });
    s = withTitle(s, "Mine");
    expect(s.place).toMatchObject({ title: "Mine", titleEdited: true });
    s = withPrefilledTitle(s, "Sync 3");
    expect(s.place).toMatchObject({ title: "Mine" });
  });

  it("returns the same state when the title already matches", () => {
    const s = fresh(lab, "Sync");
    expect(withPrefilledTitle(s, "Sync")).toBe(s);
  });

  it("starts unedited again for the next new notebook", () => {
    const edited = withTitle(fresh(lab, "Sync"), "Mine");
    expect(withNewNotebook(edited, lab, "Fresh").place).toMatchObject({ title: "Fresh", titleEdited: false });
  });
});

describe("default seeding", () => {
  const nbRef = { id: "nb7", title: "Weekly", path: "General ▸ Meetings" };
  const def = (kind: DefaultNotebookResult["kind"], notebook: DefaultNotebookResult["notebook"] = nbRef): DefaultNotebookResult => ({
    kind,
    notebook,
    newPath: "General",
  });

  it("fills the place from the series notebook", () => {
    const s = withDefault(on(), def("series"));
    expect(s).toMatchObject({
      place: { kind: "existing", notebook: { id: "nb7", title: "Weekly", path: "General ▸ Meetings" } },
      reason: "this meeting's notebook",
      auto: true,
    });
    expect(SERIES_REASON).toBe("this meeting's notebook");
  });

  it("fills the place from the group's history", () => {
    expect(withDefault(on(), def("history"))).toMatchObject({ reason: "last used by this group", auto: true });
    expect(HISTORY_REASON).toBe("last used by this group");
  });

  it("fills the place from a mentorship pair notebook", () => {
    expect(withDefault(on(), def("pair"))).toMatchObject({ reason: "your mentee", auto: true });
  });

  it("leaves the place empty for a new default", () => {
    const s = on();
    expect(withDefault(s, def("new", null))).toBe(s);
  });

  it("never creates a notebook for a new default", () => {
    expect(withDefault(on(), def("new", null)).place).toBeNull();
  });

  it("does not replace a place the organizer picked", () => {
    const s = withPickedNotebook(on(), projectNb);
    expect(withDefault(s, def("series"))).toBe(s);
    const made = fresh();
    expect(withDefault(made, def("series"))).toBe(made);
  });

  it("replaces an auto-set place with a newer default", () => {
    const first = withDefault(on(), def("history"));
    const next = withDefault(first, def("series", { id: "nb8", title: "Other", path: "x" }));
    expect(next.place).toMatchObject({ notebook: { id: "nb8" } });
    expect(next.reason).toBe(SERIES_REASON);
  });

  it("drops an auto-set place when the default becomes new", () => {
    const first = withDefault(on(), def("history"));
    expect(withDefault(first, def("new", null))).toMatchObject({ place: null, reason: null, auto: false });
  });
});

describe("default query", () => {
  it("asks about a group invite", () => {
    const qs = new URLSearchParams(
      defaultNotebookQueryString({ meetingId: "m1", scopeGroupId: "g1", invite: { projectId: "p1", coreInvited: true } }),
    );
    expect(Object.fromEntries(qs)).toEqual({
      scopeType: "Group",
      groupId: "g1",
      meetingId: "m1",
      projectId: "p1",
      isCoreMeeting: "1",
    });
  });

  it("names the mentee on a 1:1", () => {
    const qs = new URLSearchParams(
      defaultNotebookQueryString({ scopeGroupId: null, invite: noInvite, pairMenteeId: "mia" }),
    );
    expect(Object.fromEntries(qs)).toEqual({ scopeType: "UserList", pairMenteeId: "mia" });
  });

  it("asks about a people list", () => {
    const qs = new URLSearchParams(defaultNotebookQueryString({ scopeGroupId: null, invite: noInvite }));
    expect(Object.fromEntries(qs)).toEqual({ scopeType: "UserList" });
  });
});


describe("removing the notebook", () => {
  const cleared = () => clearPlace(existing(labNb));

  it("keeps a default from filling the place back in", () => {
    const def: DefaultNotebookResult = { kind: "series", notebook: { id: "nb1", title: "W", path: "p" }, newPath: "x" };
    expect(withDefault(cleared(), def).place).toBeNull();
  });

  it("lets a pick, a new notebook or re-enabling start over", () => {
    expect(withPickedNotebook(cleared(), labNb).dismissed).toBe(false);
    expect(withNewNotebook(cleared(), lab, "T").dismissed).toBe(false);
    expect(withEnabled(withEnabled(cleared(), false), true).dismissed).toBe(false);
  });
});

describe("filing a new notebook in a folder", () => {
  const rows = {
    drives: [
      { id: "projects", label: "Projects" },
      { id: "lab", label: "Lab" },
      { id: "core", label: "Core", rootFolderId: "core-root" },
      { id: "education", label: "Education" },
      { id: "mine", label: "My Drive" },
    ],
    folders: [
      { id: "p1", driveId: "projects", parentId: null, title: "Atlas" },
      { id: "p1-m", driveId: "projects", parentId: "p1", title: "Meetings" },
      { id: "c1", driveId: "core", parentId: null, title: "Retros" },
      { id: "l1", driveId: "lab", parentId: null, title: "Design" },
      { id: "o1", driveId: "education", parentId: null, title: "CS 10" },
    ],
  };

  it("reads a project subfolder as that project and carries the folder and path", () => {
    expect(folderFilingOf({ driveId: "projects", folderId: "p1-m" }, rows)).toEqual({
      space: { workspaceType: "Project", workspaceId: "p1", label: "Atlas" },
      folder: { id: "p1-m", path: "Projects ▸ Atlas ▸ Meetings" },
    });
  });

  it("files a project's top level with no folder id", () => {
    expect(folderFilingOf({ driveId: "projects", folderId: "p1" }, rows)?.folder).toEqual({
      id: null,
      path: "Projects ▸ Atlas",
    });
  });

  it("reads a Core folder as Core, and Core's top level as its root folder", () => {
    expect(folderFilingOf({ driveId: "core", folderId: "c1" }, rows)).toMatchObject({
      space: CORE_SPACE,
      folder: { id: "c1", path: "Core ▸ Retros" },
    });
    expect(folderFilingOf({ driveId: "core", folderId: null }, rows)?.folder).toEqual({ id: "core-root", path: "Core" });
  });

  it("reads a Lab folder as General", () => {
    expect(folderFilingOf({ driveId: "lab", folderId: "l1" }, rows)).toMatchObject({
      space: GENERAL_SPACE,
      folder: { id: "l1" },
    });
  });

  it.each([
    ["the Lab drive itself", { driveId: "lab", folderId: null }],
    ["the bare Projects list", { driveId: "projects", folderId: null }],
    ["an education folder", { driveId: "education", folderId: "o1" }],
    ["My Drive", { driveId: "mine", folderId: null }],
  ])("refuses %s", (_n, dest) => {
    expect(folderFilingOf(dest, rows)).toBeNull();
  });

  const picked = () => {
    const filing = folderFilingOf({ driveId: "projects", folderId: "p1-m" }, rows)!;
    return withNewFolder(withTemplate(fresh(), "tpl"), filing);
  };

  it("sets the space, the folder and the row line", () => {
    const s = picked();
    expect(s.place).toMatchObject({ kind: "new", space: { label: "Atlas" }, folder: { id: "p1-m" } });
    expect(placeLine(s.place!)).toBe("New notebook “Sync” · Projects ▸ Atlas ▸ Meetings");
  });

  it("sends the folder and its derived project and Core flag", () => {
    expect(meetingNotePayload(picked(), noInvite)).toMatchObject({
      projectId: "p1",
      notebook: { folderPageId: "p1-m", space: { kind: "project", projectId: "p1" } },
    });
    const core = withNewFolder(fresh(), folderFilingOf({ driveId: "core", folderId: "c1" }, rows)!);
    expect(meetingNotePayload(core, noInvite)).toMatchObject({ isCoreMeeting: true, notebook: { folderPageId: "c1" } });
  });

  it("keeps the template inside the same space and drops it across spaces", () => {
    const sameSpace = withNewFolder(
      withTemplate(withNewNotebook(on(), atlas, "Sync"), "tpl"),
      folderFilingOf({ driveId: "projects", folderId: "p1-m" }, rows)!,
    );
    expect(sameSpace.place).toMatchObject({ templatePageId: "tpl" });
    expect(picked().place).toMatchObject({ templatePageId: null });
  });

  it("changes nothing for an existing notebook", () => {
    const s = existing(labNb);
    expect(withNewFolder(s, folderFilingOf({ driveId: "lab", folderId: "l1" }, rows)!)).toBe(s);
  });

  it("omits the folder from the payload until one is picked", () => {
    expect(notebookChoiceOf(fresh())).not.toHaveProperty("folderPageId");
  });
});

describe("simple filing", () => {
  const nbRef = { id: "nb7", title: "Weekly", path: "General ▸ Meetings" };
  const series: DefaultNotebookResult = { kind: "series", notebook: nbRef, newPath: "General ▸ Meetings" };
  const none: DefaultNotebookResult = { kind: "new", notebook: null, newPath: "General ▸ Meetings" };

  it("starts on the series notebook when the meeting has one", () => {
    expect(withSimpleDefault(on(), series, lab, "Sync")).toMatchObject({
      place: { kind: "existing", notebook: { id: "nb7" } },
      auto: true,
      audience: "invitees",
      newPath: "General ▸ Meetings",
    });
  });

  it("starts on a new notebook named for the meeting in the invite space", () => {
    const s = withSimpleDefault(on(), none, atlas, "Sync");
    expect(s.place).toMatchObject({ kind: "new", title: "Sync", space: atlas });
    expect(s).toMatchObject({ auto: true, audience: "invitees", newPath: "General ▸ Meetings" });
  });

  it("follows the invite to another space and keeps a title the organizer typed", () => {
    const first = withTitle(withSimpleDefault(on(), none, lab, "Sync"), "My name");
    const next = withSimpleDefault({ ...first, auto: true }, none, atlas, "Sync");
    expect(next.place).toMatchObject({ title: "My name", space: atlas });
  });

  it("keeps a template only within the same space", () => {
    const first = withTemplate(withSimpleDefault(on(), none, atlas, "Sync"), "tpl");
    expect(withSimpleDefault({ ...first, auto: true }, none, atlas, "Sync").place).toMatchObject({ templatePageId: "tpl" });
    expect(withSimpleDefault({ ...first, auto: true }, none, lab, "Sync").place).toMatchObject({ templatePageId: null });
  });

  it("leaves a notebook the organizer picked, and a dismissed one, alone", () => {
    const picked = withPickedNotebook(on(), projectNb);
    expect(withSimpleDefault(picked, series, lab, "Sync")).toBe(picked);
    const dismissed = clearPlace(on());
    expect(withSimpleDefault(dismissed, series, lab, "Sync")).toBe(dismissed);
  });

  it("ignores the series notebook once the organizer asked for a new one", () => {
    const chosen = withNewForMeeting(existing(labNb, { auto: true }), lab, "Sync");
    expect(chosen).toMatchObject({ auto: true, fresh: true, audience: "invitees" });
    expect(withSimpleDefault(chosen, series, lab, "Sync").place).toMatchObject({ kind: "new" });
  });

  it("remembers who can open a new General notebook", () => {
    expect(withAudience(on(), "lab").audience).toBe("lab");
    expect(withNewForMeeting(withAudience(on(), "lab"), lab, "Sync").audience).toBe("lab");
  });

  it("sends the audience for a General notebook only", () => {
    const general = withAudience(withNewForMeeting(on(), lab, "Sync"), "lab");
    expect(notebookChoiceOf(general)).toMatchObject({ title: "Sync", audience: "lab" });
    expect(notebookChoiceOf(withNewForMeeting(on(), atlas, "Sync"))).not.toHaveProperty("audience");
    expect(notebookChoiceOf(withNewForMeeting(on(), CORE_SPACE, "Core"))).not.toHaveProperty("audience");
    expect(notebookChoiceOf(existing(labNb, { audience: "lab" }))).toEqual({ existingId: "nb1" });
  });

  it("sends no audience until simple filing sets one", () => {
    expect(notebookChoiceOf(fresh())).not.toHaveProperty("audience");
  });
});
