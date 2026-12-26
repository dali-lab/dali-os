// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { X } from "lucide-react";
import { DialogProvider } from "~/components/ui/dialog";
import { splitStageControls, StageActions, type StageActionsApplication } from "../StageActions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function mount(application: StageActionsApplication) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(
        MemoryRouter,
        null,
        createElement(
          DialogProvider,
          null,
          createElement(StageActions, { application, canEdit: true, onOpenSchedule: () => {}, onChanged: () => {} }),
        ),
      ),
    ),
  );
}

const button = (text: string) =>
  Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent === text);

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("StageActions promotion wording", () => {
  it("offers to reopen the project for an accepted return", async () => {
    await mount({
      id: "a1",
      stage: "Accepted",
      resultingProjectId: null,
      continuesProject: { id: "old", name: "Research Computing Dashboard" },
    });
    expect(button("Create project")).toBeUndefined();
    await act(async () => button("Reopen project")!.click());
    expect(document.body.textContent).toContain("Reopen Research Computing Dashboard?");
  });

  it("still creates a project for a fresh accepted application", async () => {
    await mount({ id: "a2", stage: "Accepted", resultingProjectId: null, continuesProject: null });
    expect(button("Reopen project")).toBeUndefined();
    await act(async () => button("Create project")!.click());
    expect(document.body.textContent).toContain("Create a project from this application?");
  });
});

describe("StageActions by stage", () => {
  const labels = async (stage: StageActionsApplication["stage"]) => {
    await mount({ id: "a3", stage, resultingProjectId: null, continuesProject: null });
    return Array.from(container.querySelectorAll("button")).map((b) => b.textContent);
  };

  it("offers every choice in an interview, with Accept last", async () => {
    expect(await labels("Interview")).toEqual(["Reject", "Request more info", "Move to deciding", "Accept"]);
  });

  it("opens and closes the form for the button clicked", async () => {
    await labels("Deciding");
    await act(async () => button("Request more info")!.click());
    expect(container.textContent).toContain("What do we need from them?");
    await act(async () => button("Request more info")!.click());
    expect(container.textContent).not.toContain("What do we need from them?");
  });

  it("offers nothing once a rejection is made", async () => {
    expect(await labels("Rejected")).toEqual([]);
  });
});

describe("splitStageControls", () => {
  it("keeps the decision in the row and sends the rest to the page menu", () => {
    const control = (key: string, extra = {}) => ({ key, label: key, icon: X, onClick: () => {}, ...extra });
    const { row, menu } = splitStageControls([
      control("reject", { tone: "danger" }),
      control("learn-more"),
      control("deciding", { pending: true }),
      control("accept", { primary: true }),
    ]);
    expect(row.map((c) => c.key)).toEqual(["reject", "accept"]);
    expect(menu.map((m) => [m.key, m.group, m.disabled])).toEqual([
      ["learn-more", "contents", undefined],
      ["deciding", "contents", true],
    ]);
  });
});
