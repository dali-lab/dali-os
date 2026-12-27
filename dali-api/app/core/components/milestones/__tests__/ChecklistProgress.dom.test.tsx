// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ChecklistProgress } from "../ChecklistProgress";

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
});

function render(projects: Parameters<typeof ChecklistProgress>[0]["projects"]) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<ChecklistProgress projects={projects} />));
}

const arm = { id: "p3", name: "Arm", done: 0, total: 2, missing: ["File issues", "Fix one"] };
const map = { id: "p1", name: "Map", done: 1, total: 2, missing: ["Fix one"] };
const wiki = { id: "p2", name: "Wiki", done: 2, total: 2, missing: [] };

const trigger = () => document.querySelector<HTMLButtonElement>("[data-project-progress]")!;
function openList() {
  act(() => trigger().focus());
  return document.querySelector<HTMLElement>("[data-project-list]")!;
}

describe("ChecklistProgress", () => {
  it("sums up how many projects are done, with no list until hovered", () => {
    render([arm, map, wiki]);
    expect(trigger().textContent).toBe("1 of 3 projects done");
    expect(trigger().querySelector('svg[data-state="done"]')).toBeNull();
    expect(document.querySelector("[data-project-list]")).toBeNull();
  });

  it("turns green when every project is done", () => {
    render([wiki]);
    expect(trigger().textContent).toBe("1 of 1 project done");
    expect(trigger().querySelector('svg[data-state="done"]')).not.toBeNull();
  });

  it("lists finished projects first, each with a count and no item names", () => {
    render([arm, map, wiki]);
    const list = openList();
    const rows = [...list.querySelectorAll<HTMLElement>("[data-project]")];
    expect(rows.map((r) => r.getAttribute("data-project"))).toEqual(["p2", "p3", "p1"]);
    expect(rows.map((r) => r.textContent)).toEqual(["Wiki2/2", "Arm0/2", "Map1/2"]);
    expect(list.textContent).not.toContain("Not ticked");
    expect(list.textContent).not.toContain("File issues");
  });

  it("shows nothing with no projects", () => {
    render([]);
    expect(document.querySelector("[data-project-progress]")).toBeNull();
  });
});
