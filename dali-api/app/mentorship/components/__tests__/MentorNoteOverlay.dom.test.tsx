// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoutesStub, data } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { click, renderDom } from "~/test-utils/render";
import { useAnyNoteOpen } from "../../lib/open-note";

vi.mock("~/components/doc", () => ({
  DocEditor: (p: { ariaLabel?: string }) => <div data-testid="editor" aria-label={p.ariaLabel} />,
}));

import { MentorNoteOverlay } from "../MentorNoteOverlay";

type Props = Partial<Parameters<typeof MentorNoteOverlay>[0]>;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));

const note = {
  id: "n1", pageId: "p1", weekOfIso: "2026-11-02T00:00:00Z", weekNumber: 6, contentJson: null, vibe: "Good",
  mentor: { id: "m1", firstName: "Admin", lastName: "User" },
  mentee: { id: "u1", firstName: "Mira", lastName: "Chen" },
  projectName: "Proj", termCode: "26F", domainDisplay: "Eng", canEdit: false, collabToken: null, userName: "Admin User",
};

async function mount(props: Props, loader: (a: { request: Request }) => unknown) {
  const Stub = createRoutesStub([
    { path: "/", Component: () => <MentorNoteOverlay noteId="n1" onClose={() => {}} variant="card" {...props} /> },
    { path: "/mentorship/notes/:id", loader: loader as never },
  ]);
  renderDom(<Stub initialEntries={["/"]} />);
  await settle();
  return document.querySelector<HTMLElement>("[role=dialog]")!;
}

describe("MentorNoteOverlay card", () => {
  it("shows the mentee and week its opener knows while the note loads", async () => {
    const card = await mount({ initial: { title: "Mira Chen", week: "Week 6" } }, () => new Promise(() => {}));
    expect(card.querySelector("h2")!.textContent).toBe("Mira Chen");
    expect(card.textContent).toContain("Week 6");
    expect(card.querySelector('[role="status"], [aria-busy]')).not.toBeNull();
  });

  it("shows the name, the week number, the vibe and the note, and nothing else", async () => {
    const card = await mount({ next: { label: "Week 7", onClick: () => {} } }, () => note);
    expect(card.querySelector("h2")!.textContent).toBe("Mira Chen");
    expect(card.textContent).toContain("Week 6");
    expect(card.textContent).toContain("Excellent");
    expect(card.textContent).not.toMatch(/Author|Open in Drive|Vibe check/);
    expect(card.querySelector('[data-testid="editor"]')!.getAttribute("aria-label")).toBe("Week note for Mira");
    expect(card.querySelector('[aria-label="Week 7"]')).not.toBeNull();
    expect(card.querySelector<HTMLButtonElement>('[aria-label="No earlier week"]')!.disabled).toBe(true);
  });

  it("names the week by its date when the note falls outside its term", async () => {
    const card = await mount({}, () => ({ ...note, weekNumber: null }));
    expect(card.textContent).toContain("Week of Nov 2");
  });

  it("offers the rating choices only to someone who can edit the note", async () => {
    const readOnly = await mount({}, () => ({ ...note, vibe: null }));
    expect(readOnly.textContent).toContain("No rating yet");
    expect(readOnly.querySelector("[aria-pressed]")).toBeNull();
  });

  it("marks the rating a mentor already gave as pressed", async () => {
    const card = await mount({}, () => ({ ...note, canEdit: true }));
    expect([...card.querySelectorAll('[aria-pressed="true"]')].map((b) => b.textContent)).toEqual(["Excellent"]);
  });

  it.each([
    ["card", "forbidden", 403, "You can't open this note."],
    ["card", "missing", 404, "This note no longer exists."],
    ["modal", "forbidden", 403, "You can't open this note."],
  ] as const)("says so inline in the %s when the note is %s", async (variant, error, status, words) => {
    const card = await mount({ variant }, () => data({ id: "n1", error }, { status }));
    expect(card.querySelector('[role="alert"]')?.textContent).toBe(words);
  });

  it("asks the notes loader for the pop-up form, so a refusal comes back as data", async () => {
    let url = "";
    await mount({}, ({ request }) => ((url = request.url), note));
    expect(new URL(url).searchParams.has("overlay")).toBe(true);
  });

  it("keeps the last note up with the target week while an arrow loads the next one", async () => {
    const Host = () => {
      const [id, setId] = useState("n1");
      return (
        <MentorNoteOverlay variant="card" noteId={id} onClose={() => {}} next={id === "n1" ? { label: "Week 7", onClick: () => setId("n2") } : null} />
      );
    };
    const Stub = createRoutesStub([
      { path: "/", Component: Host },
      { path: "/mentorship/notes/:id", loader: ({ params }) => (params.id === "n1" ? note : new Promise(() => {})) },
    ]);
    renderDom(<Stub initialEntries={["/"]} />);
    await settle();
    click(document.querySelector('[aria-label="Week 7"]')!);
    await settle();
    const card = document.querySelector("[role=dialog]")!;
    expect(card.querySelector("h2")!.textContent).toBe("Mira Chen");
    expect(card.textContent).toContain("Week 7");
    expect(card.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it("tells week cells a note is open only while one is", async () => {
    const seen: boolean[] = [];
    const Probe = () => (seen.push(useAnyNoteOpen()), null);
    const Host = () => {
      const [id, setId] = useState<string | null>("n1");
      return (
        <>
          <Probe />
          <MentorNoteOverlay variant="card" noteId={id} onClose={() => setId(null)} />
        </>
      );
    };
    const Stub = createRoutesStub([
      { path: "/", Component: Host },
      { path: "/mentorship/notes/:id", loader: () => note },
    ]);
    renderDom(<Stub initialEntries={["/"]} />);
    await settle();
    expect(seen.at(-1)).toBe(true);
    click(document.querySelector('[aria-label="Close notes"]')!);
    await settle();
    expect(seen.at(-1)).toBe(false);
  });
});
