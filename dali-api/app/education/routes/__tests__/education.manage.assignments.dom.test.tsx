// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/education/lib/access.server", () => ({ requireOfferingManager: vi.fn() }));
vi.mock("~/education/lib/assignments.server", () => ({}));
vi.mock("~/collab/read", () => ({ readDocAsBlocks: vi.fn() }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn() }));
vi.mock("~/components/doc", () => ({ DocEditor: () => null, countWords: () => 0 }));

import GradeAssignment from "../education.manage.assignments.$assignmentId";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it("stacks each grading label above its field", async () => {
  const data = {
    assignment: { id: "a1", title: "Counter", dueAt: null, points: 10 },
    submissions: [{ id: "s1", student: { firstName: "Riley", lastName: "Okonkwo" }, submittedAt: null, gradedAt: null, score: null, grade: null, files: [], link: null, textContent: null }],
    collabToken: null,
    userName: "Ada",
  };
  const Stub = createRoutesStub([{ path: "/", Component: GradeAssignment, loader: () => data, HydrateFallback: () => null }]);
  await act(async () => root.render(<Stub initialEntries={["/"]} />));
  await act(async () => {});
  for (const name of ["score", "grade"]) {
    const label = host.querySelector(`input[name="${name}"]`)?.closest("label");
    expect(label?.className.split(" ")).toEqual(expect.arrayContaining(["flex", "flex-col"]));
  }
});
