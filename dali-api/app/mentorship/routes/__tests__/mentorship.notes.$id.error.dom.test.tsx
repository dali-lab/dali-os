// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isNonMember: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/user-pages.server", () => ({ recordRouteVisit: vi.fn() }));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn() }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn() }));
vi.mock("../../lib/visibility", () => ({ canViewMentorship: vi.fn(), canViewMentorNote: vi.fn() }));
vi.mock("../../lib/warnings.server", () => ({ canWarnMember: vi.fn(), warningsFlagOn: vi.fn() }));
vi.mock("../../lib/pair-notebook.server", () => ({ ensureMentorNotePage: vi.fn() }));
vi.mock("../../lib/note-body.server", () => ({ readMentorNoteBlocks: vi.fn() }));
vi.mock("../../components/MentorNoteView", () => ({ MentorNoteView: () => createElement("div", null, "note view") }));

const { default: MentorNoteEditor } = await import("../mentorship.notes.$id");

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

async function renderWith(loaderData: unknown) {
  const Stub = createRoutesStub([{ path: "/mentorship/notes/:id", Component: MentorNoteEditor, loader: () => loaderData }]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(createElement(Stub, { initialEntries: ["/mentorship/notes/n1?overlay"] }));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return container;
}

describe("mentor note page opened at its pop-up URL", () => {
  it("says the note can't be opened instead of crashing", async () => {
    const el = await renderWith({ id: "n1", error: "forbidden" });
    expect(el.querySelector('[role="alert"]')?.textContent).toBe("You can't open this note.");
    expect(el.textContent).not.toContain("note view");
  });

  it("says a missing note no longer exists", async () => {
    const el = await renderWith({ id: "n1", error: "missing" });
    expect(el.querySelector('[role="alert"]')?.textContent).toBe("This note no longer exists.");
  });
});
