// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub, data } from "react-router";
import { MentorNoteOverlay } from "~/mentorship/components/MentorNoteOverlay";
import { cachedNoteText, loadNoteText } from "~/mentorship/lib/note-text";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mount(props: Record<string, unknown>, loader: () => unknown) {
  const Stub = createRoutesStub([
    { path: "/", Component: () => createElement(MentorNoteOverlay, { noteId: "n1", onClose: () => {}, ...props }) },
    { path: "/mentorship/notes/:id", loader },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
}

const note = {
  id: "n1",
  pageId: "p1",
  weekOfIso: "2026-11-02T00:00:00Z",
  weekNumber: 6,
  contentJson: null,
  vibe: "Good",
  mentor: { id: "m1", firstName: "Admin", lastName: "User" },
  mentee: { id: "u1", firstName: "Mira", lastName: "Chen" },
  projectName: "Proj",
  termCode: "26F",
  domainDisplay: "Eng",
  canEdit: false,
  canWarn: false,
  collabToken: null,
  userName: "Admin User",
};

describe("MentorNoteOverlay", () => {
  it("loads in the loaded note's shape, a vibe row over a three-line editor", async () => {
    await mount({}, () => new Promise(() => {}));
    const status = document.body.querySelector('[data-testid="note-loading"]')!;
    expect(status.querySelector('[role="status"]')!.textContent).toBe("Loading notes");
    expect(status.querySelector(".min-h-8")).not.toBeNull();
    expect(status.querySelector(".min-h-24")).not.toBeNull();
    const chips = [...status.querySelectorAll('[data-testid="vibe-placeholder"]')];
    expect(chips.map((c) => c.textContent)).toEqual(["Excellent", "Room for improvement", "Concerning"]);
    for (const c of chips) expect(c.className).toContain("invisible");
    expect(chips[0].parentElement!.className).toContain("flex-wrap");
    expect(status.parentElement!.className).not.toContain("min-h-36");
    expect(status.closest(".os-modal-card")!.className).not.toMatch(/(^|\s)h-\[85vh\]/);
  });

  it("shows the mentee and week its opener knows from the first frame, before the note loads", async () => {
    await mount({ initial: { title: "Mira Chen", week: "Week 6" } }, () => new Promise(() => {}));
    const card = document.body.querySelector(".os-modal-card")!;
    expect(card.querySelector("h2")!.textContent).toBe("Mira Chen");
    expect(card.textContent).toContain("Week 6");
    expect(card.textContent).not.toContain("Mentor notes");
  });

  it("shows one title, the week number, the vibe and the note, and nothing else", async () => {
    await mount({ next: { label: "Week 7", onClick: () => {} } }, () => note);
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    const card = document.body.querySelector(".os-modal-card")!;
    expect(card.querySelector("h2")!.textContent).toBe("Mira Chen");
    const text = card.textContent ?? "";
    expect(text).toContain("Week 6");
    expect(text).toContain("Excellent");
    expect(text).not.toMatch(/Nov 2|Author|Open in Drive|Vibe check/);
    expect(card.querySelector('[aria-label="Week 7"]')).not.toBeNull();
    expect(card.querySelector(".max-h-\\[60vh\\]")!.className).not.toMatch(/min-h/);
    expect([...card.querySelectorAll("button")].filter((b) => b.textContent === "Done")).toHaveLength(1);
  });

  it("drops the hover preview's saved text once the note closes, so the next hover shows the edits", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ contentJson: [] }) })));
    await loadNoteText("n1");
    await mount({}, () => note);
    expect(cachedNoteText("n1")).toBe("");
    act(() => root.render(null));
    expect(cachedNoteText("n1")).toBeNull();
    vi.unstubAllGlobals();
  });

  it("says so inline when the viewer can't open the note, instead of the page's error screen", async () => {
    await mount({}, () => data({ id: "n1", error: "forbidden" }, { status: 403 }));
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    const card = document.body.querySelector(".os-modal-card")!;
    expect(card.querySelector('[role="alert"]')?.textContent).toBe("You can't open this note.");
    expect(document.body.textContent).not.toMatch(/Error 403|Something went wrong/);
  });

  it("opens with focus on Done, and one Escape on a week arrow closes it even with the arrow's tooltip up", async () => {
    let closed = 0;
    await mount({ onClose: () => closed++, next: { label: "Week 7", onClick: () => {} } }, () => note);
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(document.activeElement?.textContent).toBe("Done");
    const arrow = document.body.querySelector<HTMLButtonElement>('[aria-label="Week 7"]')!;
    act(() => arrow.focus());
    act(() => {
      arrow.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(closed).toBeGreaterThanOrEqual(1);
  });

  it("keeps the last note up, dimmed, with the target week while an arrow loads the next one", async () => {
    let release: (v: unknown) => void = () => {};
    let calls = 0;
    const Host = () => {
      const [id, setId] = useState("n1");
      return createElement(MentorNoteOverlay, {
        noteId: id,
        onClose: () => {},
        next: id === "n1" ? { label: "Week 7", onClick: () => setId("n2") } : null,
      });
    };
    const Stub = createRoutesStub([
      { path: "/", Component: Host },
      {
        path: "/mentorship/notes/:id",
        loader: () => (calls++ === 0 ? note : new Promise((r) => (release = r))),
      },
    ]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    await act(async () => document.body.querySelector<HTMLButtonElement>('[aria-label="Week 7"]')!.click());
    const card = document.body.querySelector(".os-modal-card")!;
    expect(card.querySelector("h2")!.textContent).toBe("Mira Chen");
    expect(card.textContent).toContain("Week 7");
    expect(card.textContent).not.toContain("Loading notes");
    expect(card.querySelector('[aria-busy="true"]')).not.toBeNull();
    await act(async () => release({ ...note, id: "n2", weekNumber: 7 }));
  });
});
