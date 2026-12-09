// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FeatureFlagsProvider } from "~/components/FeatureFlags";
import type { GroupOption } from "~/calendar/lib/types";
import type { DefaultNotebookResult } from "~/calendar/components/meeting-note";
import {
  MeetingNoteFields,
  useMeetingNote,
  meetingNotePayload,
  meetingNoteValid,
  inviteOf,
} from "~/calendar/components/MeetingNoteFields";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Controller = ReturnType<typeof useMeetingNote>;
type Suggest = NonNullable<Parameters<typeof MeetingNoteFields>[0]["suggest"]>;

const group = (over: Partial<GroupOption> & { id: string; name: string }): GroupOption => ({
  memberIds: [],
  projectId: null,
  systemKey: null,
  ...over,
});
const coreGroup = group({ id: "g-core", name: "Core", systemKey: "core", memberIds: ["a", "b"] });
const atlasGroup = group({ id: "g-atlas", name: "Atlas", projectId: "p1", memberIds: ["a", "b", "c"] });

const suggestOf = (over: Partial<Suggest> = {}): Suggest => ({
  attendeeIds: ["a", "b", "c"],
  groups: [coreGroup, atlasGroup],
  invitedGroups: [],
  scopeGroupId: null,
  viewerId: "org",
  ...over,
});

const people = [
  { id: "org", name: "Olive Organizer" },
  { id: "a", name: "Ada Lovelace", photoUrl: "https://img.test/ada.jpg" },
  { id: "b", name: "Grace Hopper" },
];

const NEW_DEFAULT: DefaultNotebookResult = { kind: "new", notebook: null, newPath: "General ▸ Meetings" };
const SERIES_DEFAULT: DefaultNotebookResult = {
  kind: "series",
  notebook: { id: "nb1", title: "Weekly", path: "General ▸ Meetings ▸ Weekly" },
  newPath: "General ▸ Meetings",
};

let container: HTMLDivElement;
let root: Root;
let controller: Controller;
let defaultResult: DefaultNotebookResult;
let listRows: Record<string, unknown>[];
const fetchMock = vi.fn();

function Harness({
  surface = "create",
  flagOn = true,
  suggest,
  guestCount = 0,
  meetingTitle = "Weekly sync",
  meetingId,
}: {
  surface?: "create" | "note" | "edit";
  flagOn?: boolean;
  suggest?: Suggest;
  guestCount?: number;
  meetingTitle?: string;
  meetingId?: string;
}): ReactNode {
  const note = useMeetingNote();
  controller = note;
  return createElement(FeatureFlagsProvider, {
    flags: { "meeting-notes-simple-filing": flagOn },
    children: createElement(MeetingNoteFields, {
      note,
      surface,
      fieldClass: "",
      labelClass: "",
      meetingTitle,
      meetingId,
      suggest,
      people,
      guestCount,
    }),
  });
}

async function mount(props: Parameters<typeof Harness>[0] = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Harness, props)));
}

beforeEach(() => {
  defaultResult = NEW_DEFAULT;
  listRows = [];
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () => (String(url).startsWith("/api/notebooks/default") ? defaultResult : { notebooks: listRows }),
  }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const checkbox = (label: string) =>
  Array.from(container.querySelectorAll("label"))
    .find((l) => l.textContent?.startsWith(label))
    ?.querySelector("input") as HTMLInputElement | undefined;
const click = (el: Element | undefined | null) => act(async () => (el as HTMLElement).click());
const button = (text: string) =>
  Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.trim() === text);
const text = () => container.textContent ?? "";
const enable = () => click(checkbox("Meeting notes"));
const defaultCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).startsWith("/api/notebooks/default"));
const radio = (label: string) =>
  Array.from(document.body.querySelectorAll("label"))
    .find((l) => l.textContent?.includes(label))
    ?.querySelector("input") as HTMLInputElement | undefined;

describe("with the flag off", () => {
  it("keeps today's form", async () => {
    await mount({ flagOn: false });

    expect(checkbox("Meeting note")).toBeTruthy();
    expect(checkbox("Meeting notes")).toBeUndefined();
    expect(text()).toContain("One shared note per meeting, kept in a notebook.");
  });
});

describe("the create form with the flag on", () => {
  it("asks one thing and says what the notes are", async () => {
    await mount({ suggest: suggestOf() });

    expect(checkbox("Meeting notes")!.checked).toBe(false);
    expect(text()).toContain("A page each week, on this meeting and in Drive.");
    expect(checkbox("Whiteboard")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("drops the history default, the suggestion chips, the folder picker and the name and template fields", async () => {
    await mount({ suggest: suggestOf({ invitedGroups: [atlasGroup] }) });
    await enable();

    expect(container.querySelector("ul[aria-label='Suggested notebooks']")).toBeNull();
    expect(button("Pick a notebook")).toBeUndefined();
    expect(button("Change folder")).toBeUndefined();
    expect(container.querySelector("#meeting-notebook-name")).toBeNull();
    expect(text()).not.toContain("Template");
  });

  it("starts a new General notebook that only the people invited can open, named for the meeting", async () => {
    await mount({ suggest: suggestOf() });
    await enable();

    expect(controller.state.place).toMatchObject({ kind: "new", title: "Weekly sync", space: { label: "General" } });
    expect(controller.state.audience).toBe("invitees");
    expect(text()).toContain("Only these 4 people can open them.");
    expect(text()).toContain("Saved in General › Meetings.");
    expect(meetingNoteValid(controller.state)).toBe(true);
  });

  it("counts guests in the people who can open it", async () => {
    await mount({ suggest: suggestOf(), guestCount: 2 });
    await enable();

    expect(text()).toContain("Only these 6 people can open them.");
  });

  it("draws a face for each invited person it can name", async () => {
    await mount({ suggest: suggestOf() });
    await enable();

    const faces = container.querySelector("ul[aria-label='People who can open the notes']")!;
    expect(Array.from(faces.querySelectorAll("li")).map((li) => li.getAttribute("title") ?? li.textContent)).toEqual([
      "Olive Organizer",
      "Ada Lovelace",
      "Grace Hopper",
      "+1",
    ]);
  });

  it("draws a member's photo in their face and initials for the rest", async () => {
    await mount({ suggest: suggestOf() });
    await enable();

    const faces = container.querySelector("ul[aria-label='People who can open the notes']")!;
    expect(Array.from(faces.querySelectorAll("img")).map((i) => i.getAttribute("src"))).toEqual(["https://img.test/ada.jpg"]);
  });

  it("names the project team for a project invite, and files in that project", async () => {
    await mount({ suggest: suggestOf({ invitedGroups: [atlasGroup] }), guestCount: 1 });
    await enable();

    expect(text()).toContain("The Atlas team and 1 guest can open them.");
    expect(controller.state.place).toMatchObject({ space: { workspaceType: "Project", workspaceId: "p1" } });
    expect(defaultCalls()[0]![0]).toContain("projectId=p1");
  });

  it("shows the project's own path, and Core's path, from the server's preview", async () => {
    defaultResult = { kind: "new", notebook: null, newPath: "Projects ▸ Atlas ▸ Meetings" };
    await mount({ suggest: suggestOf({ invitedGroups: [atlasGroup] }) });
    await enable();
    expect(text()).toContain("Saved in Atlas › Meetings.");
    expect(text()).not.toContain("General");

    act(() => root.unmount());
    container.remove();
    defaultResult = { kind: "new", notebook: null, newPath: "Core" };
    await mount({ suggest: suggestOf({ invitedGroups: [coreGroup] }) });
    await enable();
    expect(text()).toContain("Saved in Core.");
  });

  it("says Core can open them for a Core invite", async () => {
    await mount({ suggest: suggestOf({ invitedGroups: [coreGroup] }) });
    await enable();

    expect(text()).toContain("Core can open them.");
    expect(meetingNotePayload(controller.state, inviteOf([coreGroup]))).toMatchObject({ isCoreMeeting: true });
  });

  it("follows the invite when it changes to a project", async () => {
    await mount({ suggest: suggestOf() });
    await enable();
    expect(text()).toContain("Only these 4 people");

    await act(async () => root.render(createElement(Harness, { suggest: suggestOf({ invitedGroups: [atlasGroup] }) })));

    expect(text()).toContain("The Atlas team can open them.");
  });

  it("starts on the meeting's own notebook when it has one", async () => {
    defaultResult = SERIES_DEFAULT;
    await mount({ suggest: suggestOf(), meetingId: "m1" });
    await enable();

    expect(controller.state.place).toMatchObject({ kind: "existing", notebook: { id: "nb1" } });
    expect(text()).toContain("Saved in General › Meetings › Weekly.");
  });

  it("sends the audience with the new notebook, and nothing for a project", async () => {
    await mount({ suggest: suggestOf() });
    await enable();
    expect(meetingNotePayload(controller.state, inviteOf([]))).toMatchObject({
      note: true,
      notebook: { title: "Weekly sync", audience: "invitees" },
    });
  });

  it("shows an error and no sentence when the default cannot be read", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    await mount({ suggest: suggestOf() });
    await enable();

    expect(text()).toContain("Couldn't work out where the notes go.");
    expect(text()).not.toContain("can open them");
  });

  it("shows nothing below the checkbox when it is off", async () => {
    await mount({ suggest: suggestOf() });

    expect(container.querySelector("[data-testid='note-audience']")).toBeNull();
  });

  it("leaves the whiteboard text as it was", async () => {
    await mount({ suggest: suggestOf() });
    expect(text()).toContain("Saved in General › Meetings.");
    await enable();
    expect(text()).toContain("Open to the same people as the notes.");
  });
});

describe("Change", () => {
  async function openChange() {
    await mount({ suggest: suggestOf() });
    await enable();
    await click(button("Change"));
  }

  it("offers a new notebook or an existing one, and the audience for General", async () => {
    await openChange();

    expect(radio("A new notebook for this meeting")!.checked).toBe(true);
    expect(radio("Add to a notebook that already exists")!.checked).toBe(false);
    expect(document.body.textContent).toContain("General › Meetings");
    expect(button("Only the people invited")).toBeTruthy();
    expect(document.body.textContent).toContain(
      "People added to the invite later can open it too. People removed can't open it any more.",
    );
  });

  it("makes the notebook open to the lab when that is chosen", async () => {
    await openChange();
    await click(button("Everyone in the lab"));

    expect(controller.state.audience).toBe("lab");
    expect(text()).toContain("Everyone in the lab can open them.");
    expect(container.querySelector("ul[aria-label='People who can open the notes']")).toBeNull();
    expect(meetingNotePayload(controller.state, inviteOf([])).notebook).toMatchObject({ audience: "lab" });
  });

  it("lists only notebooks the viewer can file into, with who can open each", async () => {
    listRows = [
      { id: "nb9", title: "Retro", path: "General ▸ Meetings", workspaceType: "Lab", workspaceId: null, parentPageId: "f", tabCount: 2, lastNoteAt: null, suggested: false, who: "invited" },
    ];
    await openChange();
    await click(radio("Add to a notebook that already exists"));
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));

    const listing = fetchMock.mock.calls.map(([u]) => String(u)).find((u) => u.startsWith("/api/notebooks?"))!;
    expect(new URLSearchParams(listing.split("?")[1]).get("fileable")).toBe("1");
    expect(document.body.textContent).toContain("Only people it is shared with can open it");
    expect(button("Only the people invited")).toBeUndefined();
  });

  it("files into the notebook picked from the list and says who can open it", async () => {
    listRows = [
      { id: "nb9", title: "Retro", path: "General ▸ Meetings", workspaceType: "Lab", workspaceId: null, parentPageId: "f", tabCount: 2, lastNoteAt: null, suggested: false, who: "lab" },
    ];
    await openChange();
    await click(radio("Add to a notebook that already exists"));
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    await click(Array.from(document.body.querySelectorAll("li button")).find((b) => b.textContent?.includes("Retro")));

    expect(controller.state.place).toMatchObject({ kind: "existing", notebook: { id: "nb9", who: "lab" } });
    expect(text()).toContain("Everyone in the lab can open them.");
    expect(text()).toContain("Saved in General › Meetings.");
    expect(meetingNotePayload(controller.state, inviteOf([])).notebook).toEqual({ existingId: "nb9" });
  });

  it("goes back to a new notebook and keeps it through later invite changes", async () => {
    defaultResult = SERIES_DEFAULT;
    await mount({ suggest: suggestOf(), meetingId: "m1" });
    await enable();
    await click(button("Change"));

    await click(radio("A new notebook for this meeting"));

    expect(controller.state.place).toMatchObject({ kind: "new" });
    await act(async () => root.render(createElement(Harness, { suggest: suggestOf({ invitedGroups: [atlasGroup] }), meetingId: "m1" })));
    expect(controller.state.place).toMatchObject({ kind: "new", space: { workspaceType: "Project" } });
  });
});

describe("the note surface", () => {
  it("shows who can open the notes without the checkboxes", async () => {
    await mount({ surface: "note", suggest: suggestOf(), meetingId: "m1" });
    await act(async () => controller.setEnabled(true));

    expect(checkbox("Meeting notes")).toBeUndefined();
    expect(checkbox("Whiteboard")).toBeUndefined();
    expect(text()).toContain("Only these 4 people can open them.");
  });
});

describe("the edit surface", () => {
  it("keeps today's notebook field", async () => {
    await mount({ surface: "edit", suggest: suggestOf(), meetingId: "m1" });

    expect(text()).toContain("Meeting note");
    expect(container.querySelector("[data-testid='note-audience']")).toBeNull();
  });
});
