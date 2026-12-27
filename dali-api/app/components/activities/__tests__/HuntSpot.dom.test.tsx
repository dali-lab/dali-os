// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub, useFetcher } from "react-router";
import { ActivitiesProvider, OPEN_ACTIVITY_EVENT } from "~/components/activities/ActivitiesProvider";
import { HuntSpot, HuntSpotCard, SpotCodeWatcher } from "~/components/activities/HuntSpot";
import type { ActiveActivity } from "~/lib/activities";
import type { HuntSpotKey } from "~/activities/hunt-spots";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let codes: Record<string, string | null>;
let spotLoads: string[];

const hunt = (spots: HuntSpotKey[]): ActiveActivity => ({
  id: "h1",
  kind: "scavenger_hunt",
  name: "27W hunt",
  endsAt: "2027-01-13T01:00:00.000Z",
  overlay: { spots },
  progressLabel: null,
});

function SaveButton() {
  const f = useFetcher();
  return createElement(
    "button",
    { type: "button", "data-testid": "save", onClick: () => f.submit({ x: "1" }, { method: "post", action: "/save" }) },
    "Save",
  );
}

async function mount(activities: ActiveActivity[], child: React.ReactElement) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () =>
        createElement(ActivitiesProvider, {
          activities,
          children: [createElement("div", { key: "c" }, child), createElement(SaveButton, { key: "s" })],
        }),
    },
    { path: "/save", action: () => ({ ok: true }) },
    {
      path: "/api/activities/:id/spots/:spot",
      loader: ({ params }) => {
        spotLoads.push(params.spot!);
        return { code: codes[params.spot!] ?? null };
      },
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
  await act(async () => {});
}

const spotButton = () => container.querySelector<HTMLButtonElement>("[data-hunt-spot]");

beforeEach(() => {
  codes = {};
  spotLoads = [];
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

describe("SpotCodeWatcher", () => {
  it("survives a callback that returns the code it stores", async () => {
    codes["pixel-fridge"] = "COLD";
    const stored: { current: string | null } = { current: null };
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    await mount([hunt(["pixel-fridge"])], createElement(SpotCodeWatcher, { spot: "pixel-fridge", onCode: (code) => (stored.current = code) }));
    await act(async () => {});
    expect(stored.current).toBe("COLD");
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });
});

describe("HuntSpot", () => {
  it("renders nothing and fetches nothing when no hunt uses the spot", async () => {
    codes["gallery-albums"] = "ALBUM";
    await mount([hunt(["gallery-react"])], createElement(HuntSpot, { spot: "gallery-albums" }));
    expect(spotButton()).toBeNull();
    expect(spotLoads).toEqual([]);
  });

  it("shows a hidden spot as a quiet mark that opens to the code", async () => {
    codes["gallery-albums"] = "ALBUM";
    await mount([hunt(["gallery-albums"])], createElement(HuntSpot, { spot: "gallery-albums" }));
    const btn = spotButton()!;
    expect(btn.getAttribute("aria-label")).toBe("Something is hidden here");
    expect(btn.textContent).toBe("");
    await act(async () => btn.click());
    expect(document.body.textContent).toContain("ALBUM");
    expect(document.body.textContent).toContain("You found a hunt code.");
  });

  it("keeps a task spot empty until the server unlocks it, then rechecks after a save", async () => {
    await mount([hunt(["gallery-react"])], createElement(HuntSpot, { spot: "gallery-react" }));
    expect(spotButton()).toBeNull();
    expect(spotLoads).toEqual(["gallery-react"]);

    codes["gallery-react"] = "SMILE";
    await act(async () => container.querySelector<HTMLButtonElement>("[data-testid=save]")!.click());
    await act(async () => {});
    await act(async () => {});

    expect(spotLoads.length).toBeGreaterThan(1);
    const btn = spotButton()!;
    expect(btn.textContent).toContain("Code unlocked");
  });

  it("rechecks a locked task spot when the window regains focus", async () => {
    await mount([hunt(["calendar-checkin"])], createElement(HuntSpot, { spot: "calendar-checkin" }));
    expect(spotLoads).toEqual(["calendar-checkin"]);
    codes["calendar-checkin"] = "HERE";
    window.dispatchEvent(new Event("focus"));
    await act(async () => {});
    await act(async () => {});
    expect(spotButton()?.textContent).toContain("Code unlocked");
  });

  it("rechecks on the page's own event", async () => {
    await mount(
      [hunt(["drive-star"])],
      createElement(HuntSpot, { spot: "drive-star", recheckEvent: "test:starred" }),
    );
    codes["drive-star"] = "STAR";
    window.dispatchEvent(new Event("test:starred"));
    await act(async () => {});
    await act(async () => {});
    expect(spotButton()?.textContent).toContain("Code unlocked");
  });

  it("opens the hunt with the code filled in from Enter code", async () => {
    codes["gallery-albums"] = "ALBUM";
    const opened = vi.fn();
    window.addEventListener(OPEN_ACTIVITY_EVENT, (e) => opened((e as CustomEvent).detail));
    await mount([hunt(["gallery-albums"])], createElement(HuntSpot, { spot: "gallery-albums" }));
    await act(async () => spotButton()!.click());
    const enter = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent === "Enter code")!;
    await act(async () => enter.click());
    expect(opened).toHaveBeenCalledWith({ id: "h1", prefill: "ALBUM" });
  });
});

describe("HuntSpotCard", () => {
  it("shows the earned code inline", async () => {
    codes["journeys-module"] = "LEARN";
    await mount([hunt(["journeys-module"])], createElement(HuntSpotCard, { spot: "journeys-module" }));
    expect(container.textContent).toContain("LEARN");
    expect(container.textContent).toContain("Nice work. That unlocked a hunt code.");
  });

  it("renders nothing before the task is done", async () => {
    await mount([hunt(["journeys-module"])], createElement(HuntSpotCard, { spot: "journeys-module" }));
    expect(container.textContent).not.toContain("hunt code");
  });
});
