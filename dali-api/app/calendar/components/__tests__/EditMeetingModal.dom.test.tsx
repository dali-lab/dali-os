// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const confirm = vi.fn();
const apply = vi.fn();
const toastError = vi.fn();
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: toastError }) }));
vi.mock("react-router", () => ({ useRevalidator: () => ({ revalidate: vi.fn() }) }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));
vi.mock("~/calendar/lib/useSeriesNotebook", () => ({ useSeriesNotebook: () => ({ apply }) }));
type ParticipantProps = { onChangeUsers: (ids: string[]) => void; onChangeGroups: (ids: string[]) => void };
let participantProps: ParticipantProps | null = null;
vi.mock("~/calendar/components/scheduling", () => ({
  ScheduleWeekGrid: () => null,
  ParticipantPicker: (props: ParticipantProps) => {
    participantProps = props;
    return null;
  },
  OptimalTimePills: () => null,
}));
vi.mock("~/rooms/components/RoomLocationField", () => ({ RoomLocationField: () => null }));
vi.mock("~/components/notebooks/use-note-templates", () => ({ useNoteTemplates: () => ({ templates: [] }) }));

type PickerProps = { newRow?: unknown; onPick: (nb: Record<string, unknown>) => void };
let pickerProps: PickerProps | null = null;
vi.mock("~/components/notebooks/NotebookPicker", () => ({
  NotebookPicker: (props: PickerProps) => {
    pickerProps = props;
    return null;
  },
}));

import { modalCardClass } from "~/components/os-chrome";

const { EditMeetingModal } = await import("~/calendar/components/EditMeetingModal");

const editContext = {
  viewer: { userId: "me", timezone: "America/New_York", workingHours: [], workingHoursEnabled: false },
  meeting: {
    id: "m1",
    title: "Weekly sync",
    startTime: "2026-10-20T14:00:00.000Z",
    durationMinutes: 60,
    recurrenceRule: "FREQ=WEEKLY",
    location: null,
    roomIds: [],
    description: null,
    scopeType: "Group",
    groupId: "g-atlas",
    participantUserIds: ["u1"],
    guestEmails: [],
    googleSynced: false,
    organizerId: "me",
    upcoming: true,
  },
  options: {
    users: [],
    groups: [{ id: "g-atlas", name: "Atlas", memberIds: ["u1"], projectId: "p1", systemKey: null }],
  },
};

const SERIES = {
  kind: "series",
  notebook: { id: "nb1", title: "Weekly", path: "Projects ▸ Atlas ▸ Meetings" },
  newPath: "x",
};

let container: HTMLDivElement;
let root: Root;
let defaultResult: unknown;
let contextExtra: Record<string, unknown> = {};
const fetchMock = vi.fn();

const updateCall = () => fetchMock.mock.calls.find((c) => String(c[0]) === "/api/scheduled-meetings/m1/update");
const button = (text: string) =>
  Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent === text) as HTMLButtonElement;
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const removeNotebook = () => click(document.body.querySelector("[aria-label='Remove notebook']")!);
const pickNotebook = (id: string) =>
  act(async () =>
    pickerProps!.onPick({ id, title: id, path: "General", workspaceType: "Lab", workspaceId: null, parentPageId: null }),
  );

async function openWith(extra: Record<string, unknown>) {
  act(() => root.unmount());
  container.remove();
  contextExtra = extra;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(EditMeetingModal, { meetingId: "m1", onClose: vi.fn() })));
  await act(async () => {});
}

beforeEach(async () => {
  contextExtra = {};
  pickerProps = null;
  defaultResult = SERIES;
  confirm.mockReset().mockResolvedValue(true);
  apply.mockReset().mockResolvedValue(true);
  toastError.mockReset();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) => {
    const u = String(url);
    if (u.endsWith("/edit-context")) return { ok: true, json: async () => ({ ...editContext, ...contextExtra }) };
    if (u.startsWith("/api/notebooks/default")) return { ok: true, json: async () => defaultResult };
    return { ok: true, json: async () => ({ ok: true }) };
  });
  vi.stubGlobal("fetch", fetchMock);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(EditMeetingModal, { meetingId: "m1", onClose: vi.fn() })));
  await act(async () => {});
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("is as wide as Create event while the guests' week shows, so no day is cut off", async () => {
  const card = () => document.querySelector(".os-modal-card")!;
  expect(card().className).toContain(modalCardClass("week"));
  await openWith({ meeting: { ...editContext.meeting, scopeType: "Custom", groupId: null, participantUserIds: [] } });
  expect(card().className).toContain(modalCardClass("medium"));
});

describe("EditMeetingModal notebook", () => {
  it("shows the current notebook with its reason", () => {
    expect(document.body.textContent).toContain("Meeting note");
    expect(document.body.textContent).toContain("Weekly · Projects ▸ Atlas ▸ Meetings");
    expect(document.body.textContent).toContain("this meeting's notebook");
  });

  it("offers only Remove on the notebook, then Search without a new-notebook row", async () => {
    expect(button("Change")).toBeUndefined();
    await removeNotebook();
    await click(button("Pick a notebook"));
    expect(pickerProps!.newRow).toBeUndefined();
  });

  it("saves without a question or a notebook call when the notebook is untouched", async () => {
    await click(button("Save changes"));
    expect(confirm).not.toHaveBeenCalled();
    expect(updateCall()).toBeTruthy();
    expect(apply).not.toHaveBeenCalled();
  });

  it("confirms, saves the meeting, then points future meetings at the new notebook", async () => {
    await removeNotebook();
    await click(button("Pick a notebook"));
    await pickNotebook("nb2");
    await click(button("Save changes"));
    expect(confirm).toHaveBeenCalledWith({
      title: "Change this meeting's notebook?",
      description: "Notes already taken stay where they are.",
      confirmLabel: "Change",
    });
    expect(updateCall()).toBeTruthy();
    expect(apply).toHaveBeenCalledWith("m1", "nb2", "future");
    expect(fetchMock.mock.invocationCallOrder[fetchMock.mock.calls.indexOf(updateCall()!)]).toBeLessThan(
      apply.mock.invocationCallOrder[0]!,
    );
  });

  it("changes nothing when the question is declined", async () => {
    confirm.mockResolvedValue(false);
    await removeNotebook();
    await click(button("Pick a notebook"));
    await pickNotebook("nb2");
    await click(button("Save changes"));
    expect(updateCall()).toBeUndefined();
    expect(apply).not.toHaveBeenCalled();
  });

  it("does not ask when the pick is the series' own notebook", async () => {
    await removeNotebook();
    await click(button("Pick a notebook"));
    await pickNotebook("nb1");
    await click(button("Save changes"));
    expect(confirm).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });

  it("unsets the series notebook when the X is used and the save is confirmed", async () => {
    await removeNotebook();
    await click(button("Save changes"));
    expect(confirm).toHaveBeenCalledWith({
      title: "Stop filing this meeting in a notebook?",
      description: "Notes already taken stay in it. Later meetings file by their usual rules.",
      confirmLabel: "Unset",
    });
    expect(apply).toHaveBeenCalledWith("m1", null, "future");
  });

  it("keeps the notebook when the unset question is declined", async () => {
    confirm.mockResolvedValue(false);
    await removeNotebook();
    await click(button("Save changes"));
    expect(updateCall()).toBeUndefined();
    expect(apply).not.toHaveBeenCalled();
  });

  it("does not show a guessed notebook as the meeting's own", async () => {
    act(() => root.unmount());
    container.remove();
    defaultResult = { kind: "history", notebook: { id: "nb9", title: "Guess", path: "General" }, newPath: "General" };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(EditMeetingModal, { meetingId: "m1", onClose: vi.fn() })));
    await act(async () => {});
    expect(document.body.textContent).not.toContain("Guess");
    expect(document.body.textContent).toContain("Pick where the notes go");
    await click(button("Save changes"));
    expect(apply).not.toHaveBeenCalled();
  });

  it("sets the notebook for a meeting that had none", async () => {
    act(() => root.unmount());
    container.remove();
    defaultResult = { kind: "new", notebook: null, newPath: "General" };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(EditMeetingModal, { meetingId: "m1", onClose: vi.fn() })));
    await act(async () => {});
    expect(document.body.textContent).toContain("Pick where the notes go");
    await click(button("Pick a notebook"));
    await pickNotebook("nb3");
    await click(button("Save changes"));
    expect(apply).toHaveBeenCalledWith("m1", "nb3", "future");
  });
});

describe("EditMeetingModal save", () => {
  it("warns when the Google event could not be updated", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      const u = String(url);
      if (u.endsWith("/edit-context")) return { ok: true, json: async () => editContext };
      if (u.startsWith("/api/notebooks/default")) return { ok: true, json: async () => defaultResult };
      return { ok: true, json: async () => ({ ok: true, gcalError: "Calendar is unreachable" }) };
    });
    await click(button("Save changes"));
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining("Calendar is unreachable"));
  });

  it("stays quiet when Google was updated", async () => {
    await click(button("Save changes"));
    expect(toastError).not.toHaveBeenCalled();
  });

  it("shows a form skeleton, not bare text, while the context loads", async () => {
    act(() => root.unmount());
    container.remove();
    fetchMock.mockImplementation(() => new Promise(() => {}));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(EditMeetingModal, { meetingId: "m1", onClose: vi.fn() })));
    expect(document.body.querySelector("[role='status'][aria-label='Loading meeting']")).toBeTruthy();
    expect(document.body.textContent).not.toContain("Loading…");
  });
});

describe("EditMeetingModal guest changes with notes", () => {
  const notes = { count: 6, path: "General › Meetings" };
  const people = [
    { id: "u1", firstName: "Lin", lastName: "Wu", daliEmail: null },
    { id: "u2", firstName: "Mei", lastName: "Chen", daliEmail: null },
  ];
  const withNotes = (over: Record<string, unknown> = {}) =>
    openWith({ notes, options: { ...editContext.options, users: people }, ...over });

  it("asks what happens to the notes before saving a guest change", async () => {
    await withNotes();
    await act(async () => participantProps!.onChangeUsers(["u2"]));
    await act(async () => participantProps!.onChangeGroups([]));
    await click(button("Save changes"));
    expect(confirm).toHaveBeenCalledTimes(1);
    const arg = confirm.mock.calls[0]![0];
    expect(arg).toMatchObject({ title: "Save guest changes?", confirmLabel: "Save", cancelLabel: "Keep guests" });
    const body = createElement("div", null, arg.description);
    await act(async () => root.render(body));
    expect(container.textContent).toContain("Adds Mei Chen and removes Lin Wu from every week of Weekly sync.");
    expect(container.textContent).toContain(
      "Mei Chen can open the notes, earlier pages included. Lin Wu can't open them through this meeting any more.",
    );
  });

  it("saves nothing when the question is declined", async () => {
    await withNotes();
    await act(async () => participantProps!.onChangeUsers(["u2"]));
    confirm.mockResolvedValue(false);
    await click(button("Save changes"));
    expect(updateCall()).toBeUndefined();
  });

  it("does not ask when the meeting has no notes", async () => {
    await withNotes({ notes: null });
    await act(async () => participantProps!.onChangeUsers(["u2"]));
    await click(button("Save changes"));
    expect(confirm).not.toHaveBeenCalled();
    expect(updateCall()).toBeTruthy();
  });

  it("does not ask when the guests did not change", async () => {
    await withNotes();
    await click(button("Save changes"));
    expect(confirm).not.toHaveBeenCalled();
    expect(updateCall()).toBeTruthy();
  });
});

describe("EditMeetingModal optional guests", () => {
  const people = [
    { id: "u1", firstName: "Lin", lastName: "Wu", daliEmail: null },
    { id: "u2", firstName: "Mei", lastName: "Chen", daliEmail: null },
  ];
  const open = () =>
    openWith({
      meeting: { ...editContext.meeting, scopeType: "UserList", groupId: null, participantUserIds: ["u1", "u2", "me"], optionalUserIds: ["u2"] },
      options: { ...editContext.options, users: people },
    });
  const sent = () => JSON.parse(updateCall()![1].body);

  it("lists each guest but the organizer with Optional on for optional ones, and saves the set", async () => {
    await open();
    expect(document.body.querySelector<HTMLInputElement>('[aria-label="Mei Chen is optional"]')!.checked).toBe(true);
    expect(document.body.querySelector('[aria-label="me is optional"]')).toBeNull();
    await click(document.body.querySelector('[aria-label="Lin Wu is optional"]')!);
    await click(button("Save changes"));
    expect(sent().optionalUserIds).toEqual(["u2", "u1"]);
  });

  it("drops a removed guest from the optional set it sends", async () => {
    await open();
    await act(async () => participantProps!.onChangeUsers(["u1", "me"]));
    await click(button("Save changes"));
    expect(sent().optionalUserIds).toEqual([]);
  });

  it("sends no optional set when the meeting doesn't report one", async () => {
    await click(button("Save changes"));
    expect(sent()).not.toHaveProperty("optionalUserIds");
  });
});

describe("EditMeetingModal on a Google-owned meeting", () => {
  const REASON = "This event belongs to another Google Calendar. Change it there.";

  it("shows why it can't be edited and offers no fields or save", async () => {
    await openWith({ meeting: { ...editContext.meeting, editLockedReason: REASON } });

    expect(document.body.textContent).toContain(REASON);
    expect(button("Save changes")).toBeUndefined();
    expect(document.body.querySelector("input")).toBeNull();
    expect(updateCall()).toBeUndefined();
  });

  it("keeps the full form for a meeting DALI owns", async () => {
    await openWith({ meeting: { ...editContext.meeting, editLockedReason: null } });

    expect(button("Save changes")).toBeTruthy();
  });
});
