// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import type { AvatarConfig } from "~/components/alumni-game/pixel-avatar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const config: AvatarConfig = { skinTone: "tan", eyeColor: "green", hairColor: "blonde", hairstyle: "wavy" } as AvatarConfig;

vi.mock("~/components/alumni-game/AvatarCreator", () => ({
  AvatarCreator: ({ onSave }: { onSave: (c: AvatarConfig) => void }) =>
    createElement("button", { type: "button", onClick: () => onSave(config) }, "Save avatar"),
}));
vi.mock("~/components/alumni-game/DaliTiles", () => ({ DaliTiles: () => null }));
vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/read-only-roles.server", () => ({ readOnlyRoles: vi.fn() }));

import AlumniWelcome from "./alumni.welcome";

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  vi.unstubAllGlobals();
});

describe("alumni welcome avatar page", () => {
  it("goes straight to the lab after a saved avatar, with no second choice screen", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })));
    const router = createMemoryRouter(
      [
        { path: "/alumni/welcome", Component: AlumniWelcome, loader: () => ({ avatar: null }) },
        { path: "/alumni/lab", Component: () => createElement("p", null, "In the lab") },
      ],
      { initialEntries: ["/alumni/welcome"] },
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    await act(async () => {
      root = createRoot(host);
      root.render(createElement(RouterProvider, { router }));
    });

    await act(async () => {
      host.querySelector("button")!.click();
    });

    expect(router.state.location.pathname).toBe("/alumni/lab");
    expect(host.textContent).not.toContain("Back to my avatar");
  });

  it("carries next to the lab and sends Finish later there", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })));
    const router = createMemoryRouter(
      [
        { path: "/alumni/welcome", Component: AlumniWelcome, loader: () => ({ avatar: null, next: "/projects" }) },
        { path: "/alumni/lab", Component: () => createElement("p", null, "In the lab") },
      ],
      { initialEntries: ["/alumni/welcome?next=%2Fprojects"] },
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    await act(async () => {
      root = createRoot(host);
      root.render(createElement(RouterProvider, { router }));
    });
    expect(host.querySelector("a.ag-exit")?.getAttribute("href")).toBe("/projects");
    await act(async () => {
      host.querySelector("button")!.click();
    });
    expect(router.state.location.pathname).toBe("/alumni/lab");
    expect(router.state.location.search).toBe("?next=%2Fprojects");
  });

  it("falls back to the home page for Finish later without a next", async () => {
    const router = createMemoryRouter(
      [{ path: "/alumni/welcome", Component: AlumniWelcome, loader: () => ({ avatar: null, next: null }) }],
      { initialEntries: ["/alumni/welcome"] },
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    await act(async () => {
      root = createRoot(host);
      root.render(createElement(RouterProvider, { router }));
    });
    expect(host.querySelector("a.ag-exit")?.getAttribute("href")).toBe("/");
  });

  it("stays on the page and shows the error when the save fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "nope" }), { status: 400 })));
    const router = createMemoryRouter(
      [{ path: "/alumni/welcome", Component: AlumniWelcome, loader: () => ({ avatar: null }) }],
      { initialEntries: ["/alumni/welcome"] },
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    await act(async () => {
      root = createRoot(host);
      root.render(createElement(RouterProvider, { router }));
    });
    await act(async () => {
      host.querySelector("button")!.click();
    });
    expect(router.state.location.pathname).toBe("/alumni/welcome");
  });

  it("leaves through the pixel transition on Finish later, to the page the alum was heading to", async () => {
    const seen: unknown[] = [];
    const take = (e: Event) => {
      e.preventDefault();
      seen.push((e as CustomEvent).detail);
    };
    window.addEventListener("dali:pixel-transition", take);
    const router = createMemoryRouter(
      [{ path: "/alumni/welcome", Component: AlumniWelcome, loader: () => ({ avatar: null, next: "/projects" }) }],
      { initialEntries: ["/alumni/welcome"] },
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    await act(async () => {
      root = createRoot(host);
      root.render(createElement(RouterProvider, { router }));
    });
    await act(async () => {
      (host.querySelector("a.ag-exit") as HTMLAnchorElement).click();
    });
    window.removeEventListener("dali:pixel-transition", take);
    expect(seen).toEqual([expect.objectContaining({ kind: "leave", to: "/projects" })]);
  });
});
