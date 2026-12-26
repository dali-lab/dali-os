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

import GradeAssignment, { handle } from "../education.manage.assignments.$assignmentId";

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

const submission = (id: string, submittedAt: string | null) => ({
  id, student: { firstName: "Riley", lastName: "Okonkwo" }, submittedAt, gradedAt: null, score: null, grade: null, files: [], link: null, textContent: null,
});
async function show(submissions: unknown[]) {
  const data = { assignment: { id: "a1", title: "Counter", dueAt: null, points: 10 }, submissions, collabToken: null, userName: "Ada" };
  const Stub = createRoutesStub([{ path: "/", Component: GradeAssignment, loader: () => data, HydrateFallback: () => null }]);
  await act(async () => root.render(<Stub initialEntries={["/"]} />));
  await act(async () => {});
}

it("counts only work that was handed in, and still lists what was opened", async () => {
  await show([submission("s1", null), submission("s2", "2026-01-05T15:00:00Z")]);
  expect(host.querySelector("header")!.textContent).toContain("1 handed in");
  expect(host.textContent).toContain("Not submitted");
});

it("leads back to the course as its instructor", () => {
  const trail = handle.breadcrumbTrail({ offeringId: "o1", offeringTitle: "Intro", assignment: { title: "Counter" } } as never)!;
  expect(trail.slice(1).map((c) => ("to" in c ? c.to : undefined))).toEqual(["/education/o1?as=manage", "/education/o1?as=manage&tab=curriculum", undefined]);
});

it("stacks each grading label above its field", async () => {
  await show([submission("s1", null)]);
  for (const name of ["score", "grade"]) {
    const label = host.querySelector(`input[name="${name}"]`)?.closest("label");
    expect(label?.className.split(" ")).toEqual(expect.arrayContaining(["flex", "flex-col"]));
  }
});
