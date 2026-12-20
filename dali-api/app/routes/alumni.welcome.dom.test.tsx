// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import type { AvatarConfig } from "~/components/alumni-game/pixel-avatar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const config: AvatarConfig = { skinTone: "tan", eyeColor: "green", hairColor: "blonde", hairstyle: "wavy" } as AvatarConfig;

vi.mock("~/components/alumni-game/GameAudio", () => ({ GameAudio: () => null }));

vi.mock("~/components/alumni-game/AvatarCreator", () => ({
  AvatarCreator: ({
    onSave,
    onBuy,
    coins,
    owned,
    error,
    title,
    exit,
    view,
    closetLink,
  }: {
    title?: string;
    exit?: ReactNode;
    view?: string;
    closetLink?: ReactNode;
    onSave: (c: AvatarConfig) => void;
    onBuy: (e: { id: string; label: string }) => void;
    coins: number;
    owned: string[];
    error?: string | null;
  }) =>
    createElement(
      "div",
      null,
      createElement("button", { type: "button", onClick: () => onSave(config) }, "Save avatar"),
      createElement("h1", null, title),
      exit,
      closetLink,
      createElement("p", { "data-view": view ?? "" }),
      createElement("button", { type: "button", onClick: () => onBuy({ id: "outfit:navy", label: "Navy" }) }, "Buy navy"),
      createElement("output", null, `${coins} coins, owns ${owned.join(",")}`),
      error ? createElement("p", null, error) : null,
    ),
}));
vi.mock("~/components/alumni-game/DaliTiles", () => ({ DaliTiles: () => null }));
vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/read-only-roles.server", () => ({ readOnlyRoles: vi.fn() }));
vi.mock("~/lib/pixel-lab-access.server", () => ({ canEnterPixelLab: vi.fn(async () => false) }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn(async () => false) }));

import AlumniWelcome, { loader } from "./alumni.welcome";
import AlumniCloset, { loader as closetLoader } from "./alumni.closet";
import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { canEnterPixelLab } from "~/lib/pixel-lab-access.server";
import { readOnlyRoles } from "~/lib/read-only-roles.server";
import { isFeatureEnabled } from "~/lib/feature-flags.server";

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  vi.unstubAllGlobals();
});

describe("alumni welcome loader", () => {
  it("sends someone who can't get into the pixel lab home", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
    vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMember: true, hasAlumniView: false } as never);
    const res = (await loader({ request: new Request("https://os.example/alumni/welcome") } as never)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/");
  });
});

describe("alumni welcome avatar page", () => {
  it("goes straight to the lab after a saved avatar, with no second choice screen", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })));
    const router = createMemoryRouter(
      [
        { path: "/alumni/welcome", Component: AlumniWelcome, loader: () => ({ avatar: null, coins: 20, owned: [] }) },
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

    expect(host.querySelector("main")?.classList.contains("ag-page-closet")).toBe(true);
    expect(host.querySelector("h1")?.textContent).toBe("DALI store");

    await act(async () => {
      [...host.querySelectorAll("button")].find((b) => b.textContent === "Save avatar")!.click();
    });

    expect(router.state.location.pathname).toBe("/alumni/lab");
    expect(host.textContent).not.toContain("Back to my avatar");
  });

  it("carries next to the lab and sends Finish later there", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })));
    const router = createMemoryRouter(
      [
        { path: "/alumni/welcome", Component: AlumniWelcome, loader: () => ({ avatar: null, next: "/projects", coins: 20, owned: [] }) },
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
    expect(host.querySelector("a.ag-closet-exit")?.getAttribute("href")).toBe("/projects");
    await act(async () => {
      [...host.querySelectorAll("button")].find((b) => b.textContent === "Save avatar")!.click();
    });
    expect(router.state.location.pathname).toBe("/alumni/lab");
    expect(router.state.location.search).toBe("?next=%2Fprojects");
  });

  it("falls back to the home page for Finish later without a next", async () => {
    const router = createMemoryRouter(
      [{ path: "/alumni/welcome", Component: AlumniWelcome, loader: () => ({ avatar: null, next: null, coins: 20, owned: [] }) }],
      { initialEntries: ["/alumni/welcome"] },
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    await act(async () => {
      root = createRoot(host);
      root.render(createElement(RouterProvider, { router }));
    });
    expect(host.querySelector("a.ag-closet-exit")?.getAttribute("href")).toBe("/");
  });

  it("sends an alum who already made an avatar back to the lab instead of finishing later", async () => {
    const avatar = { skinTone: "fair", eyeColor: "brown", hairColor: "black", hairstyle: "bob", outfit: "dali", item: "none" };
    const router = createMemoryRouter(
      [{ path: "/alumni/welcome", Component: AlumniWelcome, loader: () => ({ avatar, next: "/projects", coins: 20, owned: [] }) }],
      { initialEntries: ["/alumni/welcome?next=%2Fprojects"] },
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    await act(async () => {
      root = createRoot(host);
      root.render(createElement(RouterProvider, { router }));
    });
    const exit = host.querySelector("a.ag-closet-exit")!;
    expect(exit.getAttribute("href")).toBe("/alumni/lab?next=%2Fprojects");
    expect(exit.textContent).toContain("Back to the lab");
    expect(host.textContent).not.toContain("Finish later");
  });

  it("stays on the page and shows the error when the save fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "nope" }), { status: 400 })));
    const router = createMemoryRouter(
      [{ path: "/alumni/welcome", Component: AlumniWelcome, loader: () => ({ avatar: null, coins: 20, owned: [] }) }],
      { initialEntries: ["/alumni/welcome"] },
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    await act(async () => {
      root = createRoot(host);
      root.render(createElement(RouterProvider, { router }));
    });
    await act(async () => {
      [...host.querySelectorAll("button")].find((b) => b.textContent === "Save avatar")!.click();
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
      [{ path: "/alumni/welcome", Component: AlumniWelcome, loader: () => ({ avatar: null, next: "/projects", coins: 20, owned: [] }) }],
      { initialEntries: ["/alumni/welcome"] },
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    await act(async () => {
      root = createRoot(host);
      root.render(createElement(RouterProvider, { router }));
    });
    await act(async () => {
      (host.querySelector("a.ag-closet-exit") as HTMLAnchorElement).click();
    });
    window.removeEventListener("dali:pixel-transition", take);
    expect(seen).toEqual([expect.objectContaining({ kind: "leave", to: "/projects" })]);
  });
});

describe("alumni welcome store", () => {
  async function open() {
    const router = createMemoryRouter(
      [{ path: "/alumni/welcome", Component: AlumniWelcome, loader: () => ({ avatar: config, coins: 20, owned: [] }) }],
      { initialEntries: ["/alumni/welcome"] },
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    await act(async () => {
      root = createRoot(host);
      root.render(createElement(RouterProvider, { router }));
    });
    return host;
  }
  const buyButton = (host: HTMLElement) => [...host.querySelectorAll("button")].find((b) => b.textContent === "Buy navy")!;

  it("buys through the store route and shows the new balance", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, coins: 10, owned: ["outfit:navy"] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const host = await open();
    expect(host.querySelector("output")?.textContent).toBe("20 coins, owns ");
    await act(async () => buyButton(host).click());
    expect(fetchMock).toHaveBeenCalledWith("/api/alumni-game/store", expect.objectContaining({ body: JSON.stringify({ item: "outfit:navy" }) }));
    expect(host.querySelector("output")?.textContent).toBe("10 coins, owns outfit:navy");
  });

  it("shows the store's reason when a purchase fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Not enough coins yet.", coins: 4, owned: [] }), { status: 400 })));
    const host = await open();
    await act(async () => buyButton(host).click());
    expect(host.textContent).toContain("Not enough coins yet.");
    expect(host.querySelector("output")?.textContent).toBe("4 coins, owns ");
  });
});

describe("closet", () => {
  const avatar = { skinTone: "fair", eyeColor: "brown", hairColor: "black", hairstyle: "bob", outfit: "dali", items: [] };

  async function show(path: string, Component: () => ReactNode, data: object) {
    const router = createMemoryRouter([{ path: path.split("?")[0], Component, loader: () => data }], { initialEntries: [path] });
    const host = document.createElement("div");
    document.body.appendChild(host);
    await act(async () => {
      root = createRoot(host);
      root.render(createElement(RouterProvider, { router }));
    });
    return host;
  }

  it("links the store to the closet once there's an avatar", async () => {
    const host = await show("/alumni/welcome?next=%2Fprojects", AlumniWelcome, { avatar, next: "/projects", coins: 20, owned: [] });
    const link = host.querySelector("a.ag-closet-switch")!;
    expect(link.textContent).toBe("Go to my closet");
    expect(link.getAttribute("href")).toBe("/alumni/closet?next=%2Fprojects");
    expect(host.querySelector("[data-view]")?.getAttribute("data-view")).toBe("store");
    expect(host.querySelector("main")?.className).toContain("ag-page-store");
  });

  it("has no closet link before an avatar exists", async () => {
    const host = await show("/alumni/welcome", AlumniWelcome, { avatar: null, coins: 20, owned: [] });
    expect(host.querySelector("a.ag-closet-switch")).toBeNull();
  });

  it("opens the closet view with a way back to the store", async () => {
    const host = await show("/alumni/closet", AlumniCloset, { avatar, coins: 20, owned: [] });
    expect(host.querySelector("h1")?.textContent).toBe("My closet");
    expect(host.querySelector("[data-view]")?.getAttribute("data-view")).toBe("closet");
    expect(host.querySelector("main")?.className).toContain("ag-page-closet");
    const link = host.querySelector("a.ag-closet-switch")!;
    expect(link.textContent).toBe("Go to the store");
    expect(link.getAttribute("href")).toBe("/alumni/welcome");
  });

  it("sends someone with no avatar yet to the store to make one", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
    vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMember: true, hasAlumniView: true } as never);
    vi.mocked(canEnterPixelLab).mockResolvedValue(true);
    Object.assign(prisma, { pixelAvatar: { findUnique: vi.fn(async () => null) } });
    const res = (await closetLoader({ request: new Request("https://os.example/alumni/closet?next=%2Fprojects") } as never)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/alumni/welcome?next=%2Fprojects");
  });

  it("loads the saved look with its accessories for someone who has one", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
    vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMember: true, hasAlumniView: true } as never);
    vi.mocked(canEnterPixelLab).mockResolvedValue(true);
    const row = { ...avatar, face: "default", item: "none", items: ["halo", "glasses"], coins: 50, owned: ["item:halo", "item:glasses"] };
    Object.assign(prisma, { pixelAvatar: { findUnique: vi.fn(async () => row) } });
    const data = await closetLoader({ request: new Request("https://os.example/alumni/closet") } as never);
    expect(data).toEqual(expect.objectContaining({ coins: 50, journeys: false, avatar: expect.objectContaining({ items: ["glasses", "halo"] }) }));
    vi.mocked(isFeatureEnabled).mockResolvedValueOnce(true);
    expect(await closetLoader({ request: new Request("https://os.example/alumni/closet") } as never)).toEqual(
      expect.objectContaining({ journeys: true }),
    );
    expect(isFeatureEnabled).toHaveBeenLastCalledWith("onboarding-journeys", "u1", expect.anything(), expect.any(Request));
  });
});
