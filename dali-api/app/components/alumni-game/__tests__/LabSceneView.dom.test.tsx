// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../scene", () => ({
  createLabScene: () => ({
    destroy() {},
    setPaused() {},
    setMarker() {},
    setRemotePlayers() {},
    getPosition: () => ({ x: 0, y: 0 }),
    clearHighlight() {},
  }),
}));
vi.mock("../pixel-avatar", async (orig) => ({
  ...(await orig<typeof import("../pixel-avatar")>()),
  buildAvatarSprite: vi.fn(async () => ({})),
}));

import { LabSceneView } from "../LabSceneView";
import { DEFAULT_AVATAR } from "../pixel-avatar";
import { QUEST_FIELDS, type QuestProfile } from "~/alumni/lib/quest";

let root: Root;
let container: HTMLDivElement;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function mount(next: string | null, extra: Record<string, unknown> = {}) {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: false })));
  const profile = Object.fromEntries(QUEST_FIELDS.map((f) => [f.key, "x"])) as QuestProfile;
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: createElement(LabSceneView, {
          avatar: DEFAULT_AVATAR,
          playerName: "Ada",
          profile,
          questCtx: {} as never,
          questAccepted: true,
          userId: "u1",
          chatLog: [{ from: "tim", text: "hi" }],
          next,
          ...extra,
        }),
      },
    ],
    { initialEntries: ["/"] },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  await act(async () => {
    root = createRoot(container);
    root.render(createElement(RouterProvider, { router }));
  });
  return router;
}

const take = () => {
  const seen: unknown[] = [];
  const handler = (e: Event) => {
    e.preventDefault();
    seen.push((e as CustomEvent).detail);
  };
  window.addEventListener("dali:pixel-transition", handler);
  return { seen, stop: () => window.removeEventListener("dali:pixel-transition", handler) };
};

describe("lab scene exits", () => {
  it("leaves through the pixel transition from Leave the lab, to the page the alum was heading to", async () => {
    const t = take();
    await mount("/projects");
    await act(async () => {
      [...container.querySelectorAll("a")].find((a) => a.textContent?.includes("Leave the lab"))!.click();
    });
    t.stop();
    expect(t.seen).toEqual([expect.objectContaining({ kind: "leave", to: "/projects" })]);
  });

  it("keeps the avatar maker one click away from inside the lab", async () => {
    await mount("/projects");
    const edit = [...container.querySelectorAll("a")].find((a) => a.textContent === "Edit avatar");
    expect(edit?.getAttribute("href")).toBe("/alumni/welcome?next=%2Fprojects");
  });
});
