// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const confirm = vi.fn();
const submitBackground = vi.fn();
const fetcherSubmit = vi.fn();
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));
vi.mock("~/calendar/lib/background-submissions", () => ({ useSubmitBackground: () => submitBackground }));
vi.mock("react-router", () => ({
  useFetcher: () => ({
    state: "idle",
    data: null,
    submit: fetcherSubmit,
    Form: ({ children, ...props }: { children: ReactNode } & Record<string, unknown>) =>
      createElement("form", props, children),
  }),
}));
vi.mock("~/components/ui/floating/AnchoredCard", () => ({
  AnchoredCard: ({ children }: { children: ReactNode }) => createElement("div", null, children),
}));
vi.mock("~/components/ui/DateField", () => ({ DateField: () => null }));
vi.mock("~/components/ui/TimeField", () => ({ TimeField: () => null }));
vi.mock("~/components/ui/floating", () => ({ Select: () => null }));

type PickerProps = { onChangeUsers: (ids: string[]) => void };
let picker: PickerProps | null = null;
vi.mock("~/calendar/components/scheduling", () => ({
  ParticipantPicker: (props: PickerProps) => {
    picker = props;
    return null;
  },
}));

const { EventComposer } = await import("~/calendar/components/composer");

const data = {
  timezone: "America/New_York",
  myRoles: [],
  timeEntries: [],
  defaultEventDest: null,
  repeatTerms: [],
  calendarLinks: [
    {
      id: "l1",
      provider: "Google",
      externalEmail: "a@example.edu",
      displayName: null,
      subCalendars: [{ id: "c1", summary: "Work", primary: true, writable: true }],
    },
  ],
};

const event = (over: Record<string, unknown> = {}) => ({
  startIso: "2026-01-12T15:00:00.000Z",
  endIso: "2026-01-12T15:30:00.000Z",
  title: "Onboarding check-in",
  eventId: "e1",
  linkId: "l1",
  calendarId: "c1",
  writable: true,
  meeting: { meetingId: "m1", canInvite: true, occurrenceStart: "2026-01-12T15:00:00.000Z" },
  ...over,
});

const context = (notes: unknown) => ({
  notes,
  meeting: {
    scopeType: "UserList",
    groupId: null,
    participantUserIds: ["u1"],
    guestEmails: [],
    googleSynced: false,
  },
  options: {
    users: [
      { id: "u1", firstName: "Lin", lastName: "Wu", daliEmail: null },
      { id: "u2", firstName: "Mei", lastName: "Chen", daliEmail: null },
    ],
    groups: [],
  },
});

let container: HTMLDivElement;
let root: Root;

async function mount(ev: unknown, notes: unknown, access: { editable: boolean; message: string } | null = null) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({
      ok: true,
      json: async () => (String(url).includes("/edit-access") ? access : context(notes)),
    })),
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(EventComposer, {
        data: data as never,
        state: { mode: "edit", event: ev as never },
        onClose: vi.fn(),
      }),
    ),
  );
  await act(async () => {});
}

const button = (text: string) =>
  Array.from(container.querySelectorAll("button")).find((b) => b.textContent === text) as HTMLButtonElement;
const render = (node: ReactNode) => {
  const holder = document.createElement("div");
  document.body.appendChild(holder);
  const r = createRoot(holder);
  act(() => r.render(node));
  return { text: () => holder.textContent ?? "", done: () => act(() => r.unmount()) };
};

beforeEach(() => {
  confirm.mockReset().mockResolvedValue(true);
  submitBackground.mockReset();
  fetcherSubmit.mockReset();
  picker = null;
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("composer delete with notes", () => {
  const notes = { count: 6, path: "General › Meetings" };

  it("adds where the notes stay when a one-off meeting is cancelled", async () => {
    await mount(event(), notes);
    await act(async () => button("Delete").click());
    const arg = confirm.mock.calls[0]![0];
    const view = render(arg.description);
    expect(view.text()).toContain("The meeting is cancelled and guests are told. This can't be undone.");
    expect(view.text()).toContain("The 6 pages of notes stay in General › Meetings, open to the same people.");
    view.done();
    expect(submitBackground).toHaveBeenCalledWith("event-delete", expect.objectContaining({ scope: "all" }));
  });

  it("adds it to the series scopes too", async () => {
    await mount(event({ recurringEventId: "series1" }), notes);
    await act(async () => button("Delete").click());
    const view = render(confirm.mock.calls[0]![0].description);
    expect(view.text()).toContain("Only this occurrence is deleted. The rest of the series stays.");
    expect(view.text()).toContain("pages of notes stay in General › Meetings");
    view.done();
  });

  it("keeps the plain sentence when the meeting has no notes", async () => {
    await mount(event(), null);
    await act(async () => button("Delete").click());
    expect(confirm.mock.calls[0]![0].description).toBe(
      "The meeting is cancelled and guests are told. This can't be undone.",
    );
  });

  it("does not delete when the question is declined", async () => {
    confirm.mockResolvedValue(false);
    await mount(event(), notes);
    await act(async () => button("Delete").click());
    expect(submitBackground).not.toHaveBeenCalled();
  });
});

describe("composer guest changes with notes", () => {
  const notes = { count: 6, path: "General › Meetings" };
  const submit = () =>
    act(async () => {
      container.querySelector("form")!.requestSubmit();
    });

  it("asks before saving a guest change on a meeting with notes", async () => {
    await mount(event({ recurringEventId: "series1" }), notes);
    await act(async () => picker!.onChangeUsers(["u2"]));
    await submit();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0]![0].title).toBe("Save guest changes?");
    const view = render(confirm.mock.calls[0]![0].description);
    expect(view.text()).toContain("Adds Mei Chen and removes Lin Wu from Onboarding check-in.");
    view.done();
    expect(submitBackground).toHaveBeenCalledWith("event-update", expect.any(FormData));
  });

  it("saves nothing when declined", async () => {
    confirm.mockResolvedValue(false);
    await mount(event({ recurringEventId: "series1" }), notes);
    await act(async () => picker!.onChangeUsers(["u2"]));
    await submit();
    expect(submitBackground).not.toHaveBeenCalled();
    expect(fetcherSubmit).not.toHaveBeenCalled();
  });

  it("does not ask when the guests are unchanged", async () => {
    await mount(event({ recurringEventId: "series1" }), notes);
    await submit();
    expect(confirm).not.toHaveBeenCalled();
    expect(submitBackground).toHaveBeenCalledWith("event-update", expect.any(FormData));
  });

  it("does not ask when the meeting has no notes", async () => {
    await mount(event({ recurringEventId: "series1" }), null);
    await act(async () => picker!.onChangeUsers(["u2"]));
    await submit();
    expect(confirm).not.toHaveBeenCalled();
    expect(submitBackground).toHaveBeenCalled();
  });

  it("sends a whole-series edit through the form after the question", async () => {
    await mount(event({ recurringEventId: "series1" }), notes);
    await act(async () => button("All events").click());
    await act(async () => picker!.onChangeUsers(["u2"]));
    await submit();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(fetcherSubmit).toHaveBeenCalledWith(expect.any(FormData), { method: "post" });
    expect(submitBackground).not.toHaveBeenCalled();
    const view = render(confirm.mock.calls[0]![0].description);
    expect(view.text()).toContain("from every week of Onboarding check-in.");
    view.done();
  });
});

describe("composer on a tracked Google meeting", () => {
  const tracked = (over: Record<string, unknown> = {}) =>
    event({
      recurringEventId: "series1",
      iCalUID: "uid-1@google.com",
      meeting: { meetingId: "m1", canInvite: true, occurrenceStart: "2026-01-12T15:00:00.000Z", googleEventOrigin: "Tracked" },
      ...over,
    });

  const passThrough = (over: Record<string, unknown> = {}) =>
    tracked({
      meeting: {
        meetingId: "m1",
        canInvite: true,
        occurrenceStart: "2026-01-12T15:00:00.000Z",
        googleEventOrigin: "Tracked",
        trackedEdit: { message: "Time, title and guests come from Ada's Google Calendar. Ask Ada to change them." },
      },
      ...over,
    });

  it("disables saving, says why, and hides the this/following/all choice", async () => {
    await mount(tracked(), null);

    expect(button("Save changes").disabled).toBe(true);
    expect(container.textContent).toContain("Time, title and guests come from another Google Calendar.");
    expect(container.textContent).not.toContain("This & following");
  });

  it("offers only Stop tracking, always for the whole series", async () => {
    await mount(tracked(), null);
    confirm.mockResolvedValue(true);

    await act(async () => button("Stop tracking").click());

    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ confirmLabel: "Stop tracking" }));
    expect(submitBackground).toHaveBeenCalledWith(
      "event-delete",
      expect.objectContaining({ scope: "all", recurringEventId: "series1", iCalUID: "uid-1@google.com", stopTracking: "1" }),
    );
  });

  it("stays locked with the server's copy when passing through is on but the viewer can't edit in Google", async () => {
    await mount(passThrough(), null, {
      editable: false,
      message: "Time, title and guests come from the DALI General Calendar.",
    });

    expect(button("Save changes").disabled).toBe(true);
    expect(container.textContent).toContain("Time, title and guests come from the DALI General Calendar.");
    expect(container.textContent).not.toContain("Changes save to Google Calendar.");
    expect(container.textContent).not.toContain("This & following");
    expect(button("Stop tracking")).toBeTruthy();
  });

  it("shows neither line while the viewer's Google access is still loading", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () =>
      root.render(createElement(EventComposer, { data: data as never, state: { mode: "edit", event: passThrough() as never }, onClose: vi.fn() })),
    );

    expect(button("Save changes").disabled).toBe(true);
    expect(container.textContent).not.toContain("Time, title and guests come from");
    expect(container.textContent).not.toContain("Changes save to Google Calendar.");
  });

  it("unlocks editing with scopes and a muted save line when the viewer's Google account can edit", async () => {
    await mount(passThrough(), null, { editable: true, message: "" });

    expect(button("Save changes").disabled).toBe(false);
    expect(container.textContent).toContain("Changes save to Google Calendar.");
    expect(container.textContent).toContain("This & following");
    expect(container.textContent).not.toContain("Time, title and guests come from");
  });

  it("deletes through the scope when editable, and keeps Stop tracking as its own button", async () => {
    await mount(passThrough(), null, { editable: true, message: "" });

    await act(async () => button("Delete").click());
    expect(confirm.mock.calls[0]![0].confirmLabel).toBe("Delete");
    const del = submitBackground.mock.calls[0]![1] as Record<string, string>;
    expect(del.scope).toBe("this");
    expect(del.stopTracking).toBeUndefined();

    submitBackground.mockReset();
    confirm.mockClear();
    await act(async () => button("Stop tracking").click());
    expect(confirm.mock.calls[0]![0].confirmLabel).toBe("Stop tracking");
    expect(submitBackground).toHaveBeenCalledWith("event-delete", expect.objectContaining({ scope: "all", stopTracking: "1" }));
  });

  it("still saves a meeting DALI created", async () => {
    await mount(tracked({ meeting: { meetingId: "m1", canInvite: true, occurrenceStart: "2026-01-12T15:00:00.000Z", googleEventOrigin: "Created" } }), null);

    expect(button("Save changes").disabled).toBe(false);
    expect(container.textContent).toContain("This & following");
  });
});

describe("composer when a request fails", () => {
  it("says the guests did not load, and tries again on request", async () => {
    let up = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => (up ? { ok: true, json: async () => context(null) } : { ok: false, status: 500, json: async () => ({}) })),
    );
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () =>
      root.render(
        createElement(EventComposer, { data: data as never, state: { mode: "edit", event: event() as never }, onClose: vi.fn() }),
      ),
    );
    await act(async () => {});
    expect(container.querySelector("[role='alert']")?.textContent).toContain(
      "Couldn't load the guests, so this event can't be saved yet.",
    );
    expect(button("Save changes").disabled).toBe(true);

    up = true;
    await act(async () => button("Try again").click());
    await act(async () => {});
    expect(container.querySelector("[role='alert']")).toBeNull();
    expect(button("Save changes").disabled).toBe(false);
  });

  it("says why saving is off when the Google access check fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        String(url).includes("/edit-access")
          ? { ok: false, status: 502, json: async () => ({ error: "bad gateway" }) }
          : { ok: true, json: async () => context(null) },
      ),
    );
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const tracked = event({
      recurringEventId: "series1",
      meeting: {
        meetingId: "m1",
        canInvite: true,
        occurrenceStart: "2026-01-12T15:00:00.000Z",
        googleEventOrigin: "Tracked",
        trackedEdit: { message: "x" },
      },
    });
    await act(async () =>
      root.render(
        createElement(EventComposer, { data: data as never, state: { mode: "edit", event: tracked as never }, onClose: vi.fn() }),
      ),
    );
    await act(async () => {});
    expect(button("Save changes").disabled).toBe(true);
    expect(container.textContent).toContain("Time, title and guests come from another Google Calendar.");
  });
});
