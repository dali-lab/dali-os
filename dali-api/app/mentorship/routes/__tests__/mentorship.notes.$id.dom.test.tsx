// @vitest-environment jsdom
import { act } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { click, getButton, renderDom } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({}));
vi.mock("~/lib/login-next", () => ({}));
vi.mock("~/lib/photo", () => ({}));
vi.mock("~/lib/user-pages.server", () => ({}));
vi.mock("~/lib/pageAccess.server", () => ({}));
vi.mock("~/lib/collab-token.server", () => ({}));
vi.mock("../../lib/visibility", () => ({}));
vi.mock("../../lib/pair-notebook.server", () => ({}));
vi.mock("../../lib/note-body.server", () => ({}));
vi.mock("~/components/doc", () => ({ DocEditor: () => null }));

import MentorNoteEditor from "../mentorship.notes.$id";

it("does not carry one note's rating to the next note", async () => {
  const save = vi.fn(async (_url: string) => ({ ok: true }));
  vi.stubGlobal("fetch", save);
  const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
  const router = createMemoryRouter(
    [
      {
        path: "/mentorship/notes/:id",
        Component: MentorNoteEditor,
        loader: ({ params }) => ({
          id: params.id, vibe: null, canEdit: true, pageId: "p1", collabToken: null, userName: "Mo", contentJson: null,
          mentor: { firstName: "Mo", lastName: "" }, mentee: { firstName: "Ada", lastName: "" }, weekOfIso: "2026-10-05", weekNumber: 1,
        }),
      },
    ],
    { initialEntries: ["/mentorship/notes/n1"] },
  );
  const { container } = renderDom(<RouterProvider router={router} />);
  await settle();
  click(getButton(container, "Excellent"));
  await settle();
  await act(async () => void (await router.navigate("/mentorship/notes/n2")));
  expect(getButton(container, "Excellent").getAttribute("aria-pressed")).toBe("false");
  click(getButton(container, "Excellent"));
  await settle();
  expect(save.mock.calls.map(([url]) => url)).toEqual(["/api/mentorship/notes/n1", "/api/mentorship/notes/n2"]);
});
