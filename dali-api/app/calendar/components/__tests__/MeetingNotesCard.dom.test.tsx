// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { MeetingNotesCard, rowCaption } from "~/calendar/components/MeetingNotesCard";
import type { NotesStream, StreamRow } from "~/calendar/lib/notes-stream";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row = (over: Partial<StreamRow> = {}): StreamRow => ({
  originalStart: "2026-01-12T15:00:00.000Z",
  startIso: "2026-01-12T15:00:00.000Z",
  kind: "past",
  soon: false,
  noteId: null,
  preview: null,
  ...over,
});

const stream = (over: Partial<NotesStream> = {}): NotesStream => ({
  notebook: { id: "nb1", title: "Onboarding check-in", path: "General › Meetings › Onboarding check-in" },
  audience: {
    sentence: "Only these 3 people can open them.",
    people: [
      { id: "u1", name: "Ada Lovelace" },
      { id: "u2", name: "Grace Hopper" },
      { id: "u3", name: "Lin Wu" },
    ],
    total: 3,
    showFaces: true,
  },
  rows: [
    row({ kind: "upcoming", soon: true }),
    row({ originalStart: "2026-01-05T15:00:00.000Z", startIso: "2026-01-05T15:00:00.000Z", noteId: "n1", preview: "Onboarding plan" }),
    row({ originalStart: "2025-12-15T15:00:00.000Z", startIso: "2025-12-15T15:00:00.000Z", kind: "cancelled" }),
  ],
  earlierCount: 0,
  showingEarlier: false,
  ...over,
});

let container: HTMLDivElement;
let root: Root | undefined;
const posts: FormData[] = [];

async function mount(props: Partial<React.ComponentProps<typeof MeetingNotesCard>> = {}) {
  const onChange = vi.fn();
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () =>
        createElement(MeetingNotesCard, {
          stream: stream(),
          meetingId: "m1",
          meetingTitle: "Onboarding check-in",
          canChange: true,
          onChange,
          keepsNotes: true,
          canStart: true,
          earlierHref: "?earlier=1",
          ...props,
        }),
    },
    {
      path: "/calendar",
      action: async ({ request }) => {
        posts.push(await request.formData());
        return { ok: true };
      },
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const mounted = root;
  await act(async () => mounted.render(createElement(Stub, { initialEntries: ["/"] })));
  await act(async () => {});
  return { onChange };
}

afterEach(() => {
  if (!root) return;
  act(() => root!.unmount());
  container.remove();
  root = undefined;
  posts.length = 0;
});

const rows = () => Array.from(container.querySelectorAll("ul li")).filter((li) => li.textContent?.match(/[A-Z][a-z]{2} \d/));
const text = (el: Element) => el.textContent ?? "";
const named = (label: string) =>
  Array.from(container.querySelectorAll<HTMLElement>("a, button")).find((e) => e.textContent === label);

describe("rowCaption", () => {
  it("says what each kind of week holds", () => {
    expect(rowCaption(row({ kind: "upcoming", soon: true }))).toBe("This week, not started");
    expect(rowCaption(row({ kind: "upcoming", soon: false }))).toBe("Coming up, not started");
    expect(rowCaption(row({ noteId: "n", preview: "Plan" }))).toBe("Plan");
    expect(rowCaption(row({ noteId: "n" }))).toBe("Notes started");
    expect(rowCaption(row())).toBe("No notes");
    expect(rowCaption(row({ kind: "cancelled" }))).toBe("Cancelled, no notes");
    expect(rowCaption(row({ kind: "cancelled", noteId: "n" }))).toBe("Cancelled, notes kept");
    expect(rowCaption(row({ kind: "cancelled", noteId: "n", preview: "Plan" }))).toBe("Cancelled. Plan");
  });
});

describe("MeetingNotesCard", () => {
  it("shows who can open the notes and where they are filed", async () => {
    await mount();
    expect(container.textContent).toContain("Only these 3 people can open them.");
    expect(container.querySelector("[aria-label='People who can open the notes']")).toBeTruthy();
    const path = named("General › Meetings › Onboarding check-in") as HTMLAnchorElement;
    expect(path.getAttribute("href")).toBe("/documents/nb1");
  });

  it("lists weeks newest first with an action for each that has one", async () => {
    await mount();
    const [next, past, cancelled] = rows();
    expect(text(next!)).toContain("Jan 12");
    expect(text(next!)).toContain("This week, not started");
    expect(text(next!)).toContain("Start notes");
    expect(text(past!)).toContain("Onboarding plan");
    expect((past!.querySelector("a") as HTMLAnchorElement).getAttribute("href")).toBe("/documents/n1");
    expect(text(cancelled!)).toContain("Cancelled, no notes");
    expect(cancelled!.querySelector("a, button")).toBeNull();
  });

  it("strikes a cancelled week through but keeps Open for its note", async () => {
    await mount({ stream: stream({ rows: [row({ kind: "cancelled", noteId: "n9", preview: null })] }) });
    expect(rows()[0]!.querySelector("span")!.className).toContain("line-through");
    expect(named("Open")!.getAttribute("href")).toBe("/documents/n9");
    expect(container.textContent).toContain("Cancelled, notes kept");
  });

  it("starts the week's notes on the occurrence when the meeting keeps notes", async () => {
    await mount();
    await act(async () => named("Start notes")!.click());
    await act(async () => {});
    expect(Object.fromEntries(posts[0]!)).toEqual({
      intent: "add-meeting-note",
      meetingId: "m1",
      occurrence: "2026-01-12T15:00:00.000Z",
    });
  });

  it("offers no Start notes to someone who cannot start them", async () => {
    await mount({ canStart: false });
    expect(named("Start notes")).toBeUndefined();
    expect(named("Open")).toBeTruthy();
  });

  it("shows Change only to those who can change the notebook", async () => {
    const { onChange } = await mount();
    await act(async () => named("Change")!.click());
    expect(onChange).toHaveBeenCalledTimes(1);
    act(() => root!.unmount());
    container.remove();
    await mount({ canChange: false });
    expect(named("Change")).toBeUndefined();
  });

  it("hides faces when everyone in the lab can open the notes", async () => {
    await mount({
      stream: stream({
        audience: { sentence: "Everyone in the lab can open them.", people: [], total: 3, showFaces: false },
      }),
    });
    expect(container.querySelector("[aria-label='People who can open the notes']")).toBeNull();
    expect(container.textContent).toContain("Everyone in the lab can open them.");
  });

  it("offers earlier weeks only when some are hidden", async () => {
    await mount({ stream: stream({ earlierCount: 4 }) });
    expect(named("Show earlier")!.getAttribute("href")).toBe("/?earlier=1");
    act(() => root!.unmount());
    container.remove();
    await mount({ stream: stream({ earlierCount: 4 }), earlierHref: null });
    expect(named("Show earlier")).toBeUndefined();
  });

  it("shows a one-off as a single row", async () => {
    await mount({ stream: stream({ rows: [row({ noteId: "n1", preview: "Kickoff" })] }) });
    expect(rows()).toHaveLength(1);
  });

  it("draws no list and no audience for a meeting with nothing yet", async () => {
    await mount({ stream: stream({ rows: [], notebook: null, audience: null }) });
    expect(container.querySelector("ul")).toBeNull();
    expect(container.textContent).toBe("NotesChange");
  });
});
