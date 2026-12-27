// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ActivitiesProvider, openActivity } from "~/components/activities/ActivitiesProvider";
import { ActivityLauncher } from "~/components/activities/ActivityLauncher";
import type { ActiveActivity } from "~/lib/activities";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const HUNT: ActiveActivity = {
  id: "h1",
  kind: "scavenger_hunt",
  name: "27W hunt",
  endsAt: "2027-01-13T01:00:00.000Z",
  overlay: null,
  progressLabel: null,
};

const DATA = {
  activityId: "h1",
  name: "27W hunt",
  kind: "scavenger_hunt",
  active: true,
  currentUserId: "u1",
  nameByUserId: {},
  progress: {
    total: 1,
    found: 0,
    complete: false,
    foundCodeIds: [],
    instructionsUrl: null,
    hintMode: "free",
    clues: [
      { id: "k", label: "Kickoff", description: "You're here. Prove it.", found: false, foundByUserId: null, hint: null, cost: null, unlocksAt: null },
    ],
    team: null,
    teamless: false,
  },
  results: null,
  unlocks: { k: "HERE" },
};

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

describe("ActivityLauncher", () => {
  it("opens the hunt from a page with the code already typed in", async () => {
    const Stub = createRoutesStub([
      {
        path: "/",
        Component: () => createElement(ActivitiesProvider, { activities: [HUNT], children: createElement(ActivityLauncher) }),
      },
      { path: "/api/activities/:id", loader: () => DATA },
    ]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
    expect(document.querySelector("input[name=code]")).toBeNull();

    await act(async () => openActivity({ id: "h1", prefill: "ALBUM" }));
    await act(async () => {});

    expect(document.querySelector<HTMLInputElement>("input[name=code]")?.value).toBe("ALBUM");
  });

  it("lets a member use a code they unlocked somewhere else, like a scanned pass", async () => {
    const Stub = createRoutesStub([
      {
        path: "/",
        Component: () => createElement(ActivitiesProvider, { activities: [HUNT], children: createElement(ActivityLauncher) }),
      },
      { path: "/api/activities/:id", loader: () => DATA },
    ]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
    await act(async () => openActivity({ id: "h1" }));
    await act(async () => {});

    expect(document.body.textContent).toContain("You're here. Prove it.");
    const unlocked = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.includes("Code unlocked"))!;
    await act(async () => unlocked.click());
    expect(document.querySelector<HTMLInputElement>("input[name=code]")?.value).toBe("HERE");
  });
});
