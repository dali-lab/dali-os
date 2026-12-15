// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { RolesSection } from "~/components/alumni-onboarding/RolesSection";
import type { ProjectRoleRow, RolesView } from "~/members/lib/legacy-roles.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const row = (over: Partial<ProjectRoleRow>): ProjectRoleRow => ({
  projectId: "p1",
  name: "Habitat",
  terms: ["22F"],
  domainId: null,
  role: null,
  editable: true,
  ...over,
});

async function mount(rows: ProjectRoleRow[]) {
  const roles: RolesView = {
    options: [
      { id: "d1", label: "Design" },
      { id: "d2", label: "Development" },
    ],
    selected: ["d1", "d2"],
    fixed: [],
    coreLine: null,
    rows,
  };
  const Stub = createRoutesStub([{ path: "/", loader: () => null, Component: () => createElement(RolesSection, { roles }) }]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
  await act(async () => {});
}

const picker = (name: string) => container.querySelector<HTMLElement>(`[aria-label="Your role on ${name}"]`)!;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("RolesSection project rows", () => {
  it("shows the placeholder, not Not sure, on a Legacy project with no role picked", async () => {
    await mount([row({})]);
    expect(picker("Habitat").textContent).toContain("Pick a role");
    expect(picker("Habitat").textContent).not.toContain("Not sure");
  });

  it("shows the picked role on a project the alum set", async () => {
    await mount([row({ domainId: "d2" })]);
    expect(picker("Habitat").textContent).toContain("Development");
  });

  it("keeps the recorded role visible on a project that is only partly Legacy", async () => {
    await mount([row({ terms: ["22F", "23W"], role: "Design" })]);
    expect(container.textContent).toContain("On record: Design");
    expect(picker("Habitat")).not.toBeNull();
  });

  it("shows a recorded role as plain text with no picker when nothing is Legacy", async () => {
    await mount([row({ role: "Design", editable: false })]);
    expect(container.textContent).toContain("Design");
    expect(container.textContent).not.toContain("On record");
    expect(container.querySelector('[aria-label="Your role on Habitat"]')).toBeNull();
  });
});
