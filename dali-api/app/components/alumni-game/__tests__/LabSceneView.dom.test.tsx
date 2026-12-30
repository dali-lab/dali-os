// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sceneMock = vi.hoisted(() => ({
  callbacks: null as null | {
    onNpc: (id: "tim" | "lorie") => void;
    onPod?: (id: string | null) => void;
    onPodTaken?: (pod: string, occupant: { id: string; name: string }) => void;
    onSelect?: (target: { kind: string; id?: string; name?: string }, at: { x: number; y: number }) => void;
    onBoards?: () => void;
  },
  approach: vi.fn((_t: unknown, then: () => void) => then()),
  playEmote: vi.fn(),
  follow: vi.fn(),
  say: vi.fn(),
  paused: [] as boolean[],
  leavePod: vi.fn(),
  enterPod: vi.fn(),
  assets: null as null | { reactions?: Record<string, string[]> },
  markers: {} as Record<string, boolean>,
  position: { x: 0, y: 0 },
  remotes: [] as { id: string }[][],
}));
vi.mock("../scene", () => ({
  createLabScene: (_canvas: unknown, assets: never, _sprite: unknown, _name: unknown, callbacks: never) => {
    sceneMock.assets = assets;
    sceneMock.callbacks = callbacks;
    return {
      destroy() {},
      setPaused: (p: boolean) => sceneMock.paused.push(p),
      approach: sceneMock.approach,
      playEmote: sceneMock.playEmote,
      follow: sceneMock.follow,
      say: sceneMock.say,
      setMarker: (npc: string, on: boolean) => {
        sceneMock.markers[npc] = on;
      },
      setRemotePlayers: (players: { id: string }[]) => sceneMock.remotes.push(players),
      getPosition: () => ({ ...sceneMock.position }),
      clearHighlight() {},
      leavePod: sceneMock.leavePod,
      enterPod: sceneMock.enterPod,
    };
  },
}));
vi.mock("../pixel-avatar", async (orig) => ({
  ...(await orig<typeof import("../pixel-avatar")>()),
  buildAvatarSprite: vi.fn(async () => ({})),
}));

import { LabSceneView } from "../LabSceneView";
import { DEFAULT_AVATAR, buildAvatarSprite } from "../pixel-avatar";
import { questFieldsFor, type QuestProfile } from "~/alumni/lib/quest";
const ALUMNI = questFieldsFor(false);


let root: Root;
let container: HTMLDivElement;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function mount(next: string | null, extra: Record<string, unknown> = {}) {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: false })));
  const profile = Object.fromEntries(ALUMNI.map((f) => [f.key, "x"])) as QuestProfile;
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

  it("keeps the DALI store one click away from inside the lab", async () => {
    await mount("/projects");
    const edit = container.querySelector<HTMLAnchorElement>("a[aria-label='DALI store']");
    expect(edit?.textContent).toBe("DALI store");
    expect(edit?.querySelectorAll(".ag-dali-letter")).toHaveLength(4);
    expect(edit?.getAttribute("href")).toBe("/alumni/welcome?next=%2Fprojects");
  });
});

describe("NPC reactions", () => {
  const frameNumbers = (frames: string[] | undefined, npc: string) =>
    (frames ?? []).map((f) => Number(new RegExp(`${npc}_reaction_(\\d+)\\.png`).exec(f)?.[1]));

  it("hands the scene each NPC's reaction frames in order", async () => {
    await mount(null);
    expect(frameNumbers(sceneMock.assets?.reactions?.tim, "tim")).toEqual([1, 2, 3, 4, 5, 6]);
    expect(frameNumbers(sceneMock.assets?.reactions?.lorie, "lorie")).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("animates Tim's dialogue portrait from his first reaction frame", async () => {
    await mount(null);
    await act(async () => sceneMock.callbacks!.onNpc("tim"));
    const portrait = container.querySelector('[aria-label="Tim says"] img');
    expect(portrait?.getAttribute("src")).toMatch(/tim_reaction_0001\.png/);
  });

  it("animates Lorie's dialogue portrait from her first reaction frame", async () => {
    await mount(null);
    await act(async () => sceneMock.callbacks!.onNpc("lorie"));
    const portrait = container.querySelector('[aria-label="Lorie says"] img');
    expect(portrait?.getAttribute("src")).toMatch(/lorie_reaction_0001\.png/);
  });
});

describe("talking to Tim and Lorie as a current member or an alum", () => {
  const says = (who: string) => container.querySelector(`[aria-label="${who} says"] .ag-dialogue-text`)?.textContent ?? "";
  const next = (who: string) =>
    act(async () => (container.querySelector(`[aria-label="${who} says"] .ag-dialogue-text`) as HTMLButtonElement).click());
  const readAll = async (who: string) => {
    const lines: string[] = [];
    for (let i = 0; i < 12; i++) {
      lines.push(says(who));
      if (container.querySelector(`[aria-label="${who} says"] .ag-dialogue-more`) === null) break;
      await next(who);
    }
    return lines;
  };
  const pick = async (label: string) => {
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
    await act(async () => [...container.querySelectorAll<HTMLButtonElement>(".ag-dialogue-choices button")].find((b) => b.textContent === `▸ ${label}`)!.click());
    now.mockRestore();
  };
  const memberFields = (filled: boolean) =>
    Object.fromEntries(questFieldsFor(true).map((f) => [f.key, filled || f.key === "name" ? "x" : null])) as QuestProfile;

  it("has Tim tell a member with a full profile they're good to go, with no quest marker", async () => {
    await mount(null, { alumni: false, questAccepted: false, profile: memberFields(true) });
    expect(sceneMock.markers.tim).toBe(false);
    await act(async () => sceneMock.callbacks!.onNpc("tim"));
    const lines = await readAll("Tim");
    expect(lines.join(" ")).toContain("good to go");
    expect(lines.join(" ")).not.toMatch(/back|over the years/);
  });

  it("has Tim ask a member with blanks to fill in their profile, never welcoming them back", async () => {
    await mount(null, { alumni: false, questAccepted: false, profile: memberFields(false), chatLog: [] });
    expect(sceneMock.markers.tim).toBe(true);
    await act(async () => sceneMock.callbacks!.onNpc("tim"));
    const lines = await readAll("Tim");
    expect(lines.join(" ")).toContain("fill them in");
    expect(lines.join(" ")).not.toMatch(/welcome you back|over the years/);
    expect([...container.querySelectorAll(".ag-dialogue-choices button")].map((b) => b.textContent)).toContain("▸ sure, let's do it!");
  });

  it("points a member with blanks to Tim about their profile, not an alumni profile", async () => {
    await mount(null, { alumni: false, questAccepted: false, profile: memberFields(false), chatLog: [] });
    expect(container.querySelector(".ag-find-tim")?.textContent?.trim()).toBe("Tim has questions about your profile.");
  });

  it("points an alum to Tim about their alumni profile", async () => {
    const blank = Object.fromEntries(ALUMNI.map((f) => [f.key, null])) as QuestProfile;
    await mount(null, { alumni: true, questAccepted: false, profile: blank, chatLog: [] });
    expect(container.querySelector(".ag-find-tim")?.textContent?.trim()).toBe("Tim has questions about your alumni profile.");
  });

  it("keeps Tim's welcome back for an alum", async () => {
    const blank = Object.fromEntries(ALUMNI.map((f) => [f.key, null])) as QuestProfile;
    await mount(null, { alumni: true, questAccepted: false, profile: blank, chatLog: [] });
    await act(async () => sceneMock.callbacks!.onNpc("tim"));
    expect(says("Tim")).toContain("welcome you back");
  });

  it("has Lorie greet a member without 'welcome back' once her guide is done", async () => {
    await mount(null, { alumni: false, guideDone: true });
    expect(sceneMock.markers.lorie).toBe(false);
    await act(async () => sceneMock.callbacks!.onNpc("lorie"));
    const lines = await readAll("Lorie");
    expect(lines.join(" ")).not.toContain("Welcome back");
    expect(lines.join(" ")).toContain("Earn coins");
  });

  it("walks a new player through the store and coins, then pays the guide reward once", async () => {
    await mount(null, { alumni: false, guideDone: false });
    expect(sceneMock.markers.lorie).toBe(true);
    const fetchMock = vi.fn(async (url: string) =>
      url === "/api/alumni-game/guide" ? Response.json({ ok: true, rewarded: 25, coins: 45 }) : Response.json({ ok: false }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => sceneMock.callbacks!.onNpc("lorie"));
    const lines = (await readAll("Lorie")).join(" ");
    expect(lines).toContain("Hi Ada! I'm Lorie");
    for (const topic of ["DALI store", "lucky draw", "closet", "earn coins", "coin badge"]) expect(lines).toContain(topic);
    await pick("got it, thanks!");
    expect(fetchMock).toHaveBeenCalledWith("/api/alumni-game/guide", { method: "POST" });
    expect(container.textContent).toContain("+25 coins");
    expect(sceneMock.markers.lorie).toBe(false);
    await act(async () => sceneMock.callbacks!.onNpc("lorie"));
    expect(says("Lorie")).toContain("Hey! Good to see you in the lab.");
  });

  it("welcomes an alum back in the guide", async () => {
    await mount(null, { alumni: true, guideDone: false });
    await act(async () => sceneMock.callbacks!.onNpc("lorie"));
    expect(says("Lorie")).toContain("Welcome back");
  });

  it("can send the player straight to the store's earn coins list", async () => {
    const router = await mount(null, { alumni: false, guideDone: false });
    await act(async () => sceneMock.callbacks!.onNpc("lorie"));
    await readAll("Lorie");
    await pick("show me how to earn coins");
    await vi.waitFor(() => expect(router.state.location.pathname + router.state.location.search).toBe("/alumni/welcome?tab=earn"));
  });

  it("keeps the way back when Lorie sends the player to the store", async () => {
    const router = await mount("/projects", { alumni: false, guideDone: false });
    await act(async () => sceneMock.callbacks!.onNpc("lorie"));
    await readAll("Lorie");
    await pick("show me how to earn coins");
    await vi.waitFor(() => expect(router.state.location.search).toBe("?tab=earn&next=%2Fprojects"));
  });
});

describe("Leave the lab", () => {
  it("shows a pixel back arrow instead of a text arrow", async () => {
    await mount(null);
    const link = [...container.querySelectorAll("a")].find((a) => a.textContent?.includes("Leave the lab"))!;
    expect(link.querySelector("img.ag-back-icon")).not.toBeNull();
    expect(link.textContent).not.toContain("←");
  });
});

describe("quest tracker", () => {
  const tracker = () => container.querySelector(".ag-quest-tracker");

  it("shows 0% before any profile answers", async () => {
    const empty = Object.fromEntries(ALUMNI.map((f) => [f.key, ""])) as QuestProfile;
    await mount(null, { profile: empty });
    expect(tracker()?.querySelector(".ag-quest-tracker-percent")?.textContent).toBe("0%");
  });

  it("shows the rounded share of answered fields", async () => {
    const half = Object.fromEntries(
      ALUMNI.map((f, i) => [f.key, i < ALUMNI.length / 2 ? "x" : ""]),
    ) as QuestProfile;
    await mount(null, { profile: half });
    const expected = `${Math.round((Math.ceil(ALUMNI.length / 2) / ALUMNI.length) * 100)}%`;
    expect(tracker()?.querySelector(".ag-quest-tracker-percent")?.textContent).toBe(expected);
  });

  it("hides once the profile is complete", async () => {
    await mount(null);
    expect(tracker()).toBeNull();
  });
});

describe("pod rooms", () => {
  const leave = () => [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Leave pod"));

  it("offers a way out while the alum is inside a pod, named for that pod", async () => {
    await mount(null);
    expect(leave()).toBeUndefined();
    await act(async () => sceneMock.callbacks!.onPod!("pod-momo"));
    expect(leave()?.textContent).toBe("Leave pod MOMO");
  });

  it("asks the scene to step out when clicked", async () => {
    await mount(null);
    await act(async () => sceneMock.callbacks!.onPod!("pod-appa"));
    sceneMock.leavePod.mockClear();
    await act(async () => leave()!.click());
    expect(sceneMock.leavePod).toHaveBeenCalledTimes(1);
  });

  it("hides the way out once the alum is back outside", async () => {
    await mount(null);
    await act(async () => sceneMock.callbacks!.onPod!("pod-appa"));
    await act(async () => sceneMock.callbacks!.onPod!(null));
    expect(leave()).toBeUndefined();
  });
});

describe("a pod someone else is in", () => {
  const button = (text: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === `▸ ${text}`);
  const ask = async () => {
    await mount(null);
    sceneMock.enterPod.mockClear();
    await act(async () => sceneMock.callbacks!.onPodTaken!("pod-appa", { id: "u2", name: "Priya" }));
  };

  it("asks whether to kick them out", async () => {
    await ask();
    expect(container.textContent).toContain("Priya is already in pod APPA. Kick them out and go in?");
    expect(button("yes, kick them out")).toBeDefined();
    expect(button("never mind")).toBeDefined();
  });

  it("kicks them out and goes in on yes", async () => {
    await ask();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 1000);
    await act(async () => button("yes, kick them out")!.click());
    vi.useRealTimers();
    const calls = vi.mocked(fetch).mock.calls.filter(([, init]) => String(init?.body).includes('"kick"'));
    expect(calls).toHaveLength(1);
    expect(JSON.parse(String(calls[0][1]!.body))).toEqual({ intent: "kick", server: "lab-1", pod: "pod-appa" });
    expect(sceneMock.enterPod).toHaveBeenCalledWith("pod-appa");
  });

  it("leaves them alone on never mind", async () => {
    await ask();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 1000);
    await act(async () => button("never mind")!.click());
    vi.useRealTimers();
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => String(init?.body).includes('"kick"'))).toBe(false);
    expect(sceneMock.enterPod).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("Kick them out");
  });
});

describe("controls text", () => {
  it("is not shown over the lab", async () => {
    await mount(null);
    expect(container.textContent).not.toContain("Click to move");
  });
});

describe("social actions", () => {
  const select = async (target: { kind: string; id?: string; name?: string }) => {
    await act(async () => sceneMock.callbacks!.onSelect!(target, { x: 300, y: 200 }));
  };
  const item = (label: string) =>
    [...container.querySelectorAll<HTMLButtonElement>("[role=menuitem]")].find((b) => b.textContent === label)!;

  afterEach(() => {
    sceneMock.approach.mockClear();
    sceneMock.playEmote.mockClear();
    sceneMock.follow.mockClear();
    sceneMock.say.mockClear();
  });

  it("opens the action ring on another alum, with their name", async () => {
    await mount(null);
    await select({ kind: "player", id: "u2", name: "Grace" });
    const ring = container.querySelector("[role=menu]")!;
    expect(ring.getAttribute("aria-label")).toBe("Things to do with Grace");
    expect([...ring.querySelectorAll("[role=menuitem]")].map((b) => b.textContent)).toContain("Leave a note");
  });

  it("walks up for a hug, shows it over both of you, and sends it to the other player", async () => {
    await mount(null);
    await select({ kind: "player", id: "u2", name: "Grace" });
    await act(async () => item("Hug").click());
    expect(sceneMock.approach).toHaveBeenCalledWith({ kind: "player", id: "u2" }, expect.any(Function));
    expect(sceneMock.playEmote).toHaveBeenCalledWith("me", "hug", "u2");
    expect(container.querySelector("[role=menu]")).toBeNull();
  });

  it("dances on the spot without walking over", async () => {
    await mount(null);
    await select({ kind: "player", id: "u2", name: "Grace" });
    await act(async () => item("Dance").click());
    expect(sceneMock.approach).not.toHaveBeenCalled();
    expect(sceneMock.playEmote).toHaveBeenCalledWith("me", "dance", "u2");
  });

  it("gets a reply from Tim after a high five, and walks over to talk", async () => {
    vi.useFakeTimers();
    await mount(null);
    await select({ kind: "npc", id: "tim" });
    await act(async () => item("High five").click());
    act(() => vi.advanceTimersByTime(600));
    expect(sceneMock.say).toHaveBeenCalledWith("tim", expect.any(String));
    await select({ kind: "npc", id: "tim" });
    await act(async () => item("Talk").click());
    expect(sceneMock.approach).toHaveBeenLastCalledWith({ kind: "npc", id: "tim" }, expect.any(Function));
    expect(container.querySelector("[aria-label='Tim says']")).not.toBeNull();
    vi.useRealTimers();
  });

  it("follows another alum until you move", async () => {
    await mount(null);
    await select({ kind: "player", id: "u2", name: "Grace" });
    await act(async () => item("Follow").click());
    expect(sceneMock.follow).toHaveBeenCalledWith("u2");
    expect(container.textContent).toContain("Following Grace. Move to stop.");
  });

  it("opens your own board from yourself and pauses the lab while it's open", async () => {
    await mount(null);
    await select({ kind: "self" });
    expect(container.querySelector("[role=menu]")?.getAttribute("aria-label")).toBe("Things to do");
    sceneMock.paused.length = 0;
    await act(async () => item("My board").click());
    expect(container.querySelector("[role=dialog]")).not.toBeNull();
    expect(sceneMock.paused.at(-1)).toBe(true);
    expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/alumni-game/board?board=u1");
  });

  it("opens Tim's board from Leave a note on his ring", async () => {
    await mount(null);
    await select({ kind: "npc", id: "tim" });
    await act(async () => item("Leave a note").click());
    expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/alumni-game/board?board=npc%3Atim");
  });

  it("opens everyone's boards from the whiteboard, then a board, then back to the list", async () => {
    await mount(null);
    await act(async () => sceneMock.callbacks!.onBoards!());
    expect(container.querySelector('[aria-label="Everyone\'s boards"]')).not.toBeNull();
    expect(sceneMock.paused.at(-1)).toBe(true);
    vi.mocked(fetch).mockResolvedValue(Response.json({ boards: [{ key: "u2", name: "Grace", kind: "alum", notes: 1, isYou: false }] }));
    await act(async () => new Promise((r) => setTimeout(r, 200)));
    await act(async () => container.querySelector<HTMLButtonElement>(".ag-board-row")!.click());
    expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/alumni-game/board?board=u2");
    await act(async () => container.querySelector<HTMLButtonElement>(".ag-board-back")!.click());
    expect(container.querySelector('[aria-label="Everyone\'s boards"]')).not.toBeNull();
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Close boards"]')!.click());
    expect(container.querySelector("[role=dialog]")).toBeNull();
    expect(sceneMock.paused.at(-1)).toBe(false);
  });

  it("opens a board straight away when the lab is linked to one", async () => {
    await mount(null, { openBoard: "u7" });
    expect(container.querySelector("[role=dialog]")).not.toBeNull();
    expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/alumni-game/board?board=u7");
  });

  it("walks up to another alum and hears their lab greeting", async () => {
    await mount(null);
    vi.mocked(fetch).mockImplementation(async (url) =>
      String(url).startsWith("/api/alumni-game/greeting") ? Response.json({ name: "Grace", greeting: "Hey! Ask me about grad school." }) : Response.json({ ok: false }),
    );
    await select({ kind: "player", id: "u2", name: "Grace" });
    await act(async () => item("Talk").click());
    expect(sceneMock.approach).toHaveBeenCalledWith({ kind: "player", id: "u2" }, expect.any(Function));
    expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/alumni-game/greeting?user=u2");
    expect(container.querySelector('[aria-label="Grace says"]')?.textContent).toContain("Hey! Ask me about grad school.");
  });

  it("falls back to a friendly default when the alum hasn't set a greeting", async () => {
    await mount(null);
    vi.mocked(fetch).mockImplementation(async () => Response.json({ name: "Grace", greeting: null }));
    await select({ kind: "player", id: "u2", name: "Grace" });
    await act(async () => item("Talk").click());
    expect(container.querySelector('[aria-label="Grace says"]')?.textContent).toContain("Hey! Good to see you in the lab.");
  });

  it("closes the ring on Escape", async () => {
    await mount(null);
    await select({ kind: "player", id: "u2", name: "Grace" });
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(container.querySelector("[role=menu]")).toBeNull();
  });
});

describe("gestures from other players", () => {
  it("sends your gesture in the heartbeat and shows one aimed at you once", async () => {
    const bodies: Record<string, unknown>[] = [];
    await mount(null);
    const players = [
      { id: "u2", name: "Grace", avatar: DEFAULT_AVATAR, x: 0, y: 0, emote: { id: "e1", kind: "hug", target: "u1" } },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/alumni-game/presence" && init?.body) bodies.push(JSON.parse(String(init.body)));
        return Response.json({ ok: true, server: "lab-1", counts: {}, players });
      }),
    );
    await act(async () => sceneMock.callbacks!.onSelect!({ kind: "player", id: "u2", name: "Grace" }, { x: 1, y: 1 }));
    await act(async () =>
      [...container.querySelectorAll<HTMLButtonElement>("[role=menuitem]")].find((b) => b.textContent === "Dance")!.click(),
    );
    await act(async () => new Promise((r) => setTimeout(r, 700)));
    expect(bodies.some((b) => (b.emote as { kind?: string; target?: string })?.kind === "dance")).toBe(true);
    expect(bodies.find((b) => b.emote)?.emote).toEqual(expect.objectContaining({ kind: "dance", target: "u2" }));
    expect(sceneMock.playEmote).toHaveBeenCalledWith("u2", "hug", "me");
    expect(container.querySelector(".ag-social-toast")?.textContent).toBe("Grace hugged you");
    await act(async () => new Promise((r) => setTimeout(r, 700)));
    expect(sceneMock.playEmote.mock.calls.filter((c) => c[0] === "u2")).toHaveLength(1);
  });
});

describe("presence heartbeat", () => {
  const presenceCalls = () => vi.mocked(fetch).mock.calls.filter(([u]) => u === "/api/alumni-game/presence").length;
  const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const grace = (x = 0) => ({ id: "u2", name: "Grace", avatar: DEFAULT_AVATAR, x, y: 0 });

  function stubPresence(players: () => unknown[], delayMs = 0) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url !== "/api/alumni-game/presence") return Response.json({});
        if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
        return Response.json({ ok: true, server: "lab-1", counts: {}, players: players() });
      }),
    );
  }

  afterEach(() => {
    vi.useRealTimers();
    sceneMock.position = { x: 0, y: 0 };
    sceneMock.remotes = [];
    Reflect.deleteProperty(document, "visibilityState");
  });

  it("waits for each heartbeat to answer before sending the next", async () => {
    vi.useFakeTimers();
    await mount(null);
    stubPresence(() => [], 2000);
    await advance(2500);
    expect(presenceCalls()).toBe(1);
    await advance(300);
    expect(presenceCalls()).toBe(2);
  });

  it("slows to every 1.5 seconds once the room is still, and speeds back up when someone moves", async () => {
    vi.useFakeTimers();
    await mount(null);
    let x = 0;
    stubPresence(() => [grace(x)]);
    await advance(7000);
    vi.mocked(fetch).mockClear();
    await advance(3000);
    expect(presenceCalls()).toBe(2);
    const moving = setInterval(() => (x += 10), 100);
    await advance(1500);
    vi.mocked(fetch).mockClear();
    await advance(3000);
    clearInterval(moving);
    expect(presenceCalls()).toBe(5);
  });

  it("sends right away when you start walking in a still room", async () => {
    vi.useFakeTimers();
    await mount(null);
    stubPresence(() => []);
    await advance(7000);
    await advance(1500);
    vi.mocked(fetch).mockClear();
    await advance(700);
    const before = presenceCalls();
    sceneMock.position = { x: 40, y: 0 };
    await advance(200);
    expect(presenceCalls()).toBe(before + 1);
  });

  it("checks in every 5 seconds while the tab is hidden", async () => {
    vi.useFakeTimers();
    await mount(null);
    stubPresence(() => []);
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    await advance(5000);
    vi.mocked(fetch).mockClear();
    await advance(10_000);
    expect(presenceCalls()).toBe(2);
  });

  it("builds a look once for two players wearing it, and frees it when they leave", async () => {
    vi.useFakeTimers();
    const build = vi.mocked(buildAvatarSprite);
    await mount(null);
    build.mockClear();
    let players: unknown[] = [grace(), { ...grace(), id: "u3", name: "Ada" }];
    stubPresence(() => players);
    await advance(700);
    expect(build).toHaveBeenCalledTimes(1);
    expect(sceneMock.remotes.at(-1)?.map((p) => p.id)).toEqual(["u2", "u3"]);
    await advance(1500);
    expect(build).toHaveBeenCalledTimes(1);
    players = [];
    await advance(700);
    expect(sceneMock.remotes.at(-1)).toEqual([]);
    players = [grace()];
    await advance(700);
    expect(build).toHaveBeenCalledTimes(2);
  });

  it("keeps showing a player in their old look while their new one builds", async () => {
    vi.useFakeTimers();
    const build = vi.mocked(buildAvatarSprite);
    await mount(null);
    let players: unknown[] = [grace()];
    stubPresence(() => players);
    await advance(700);
    let finish: (v: never) => void = () => {};
    build.mockImplementationOnce(() => new Promise((r) => (finish = r)));
    players = [{ ...grace(), avatar: { ...DEFAULT_AVATAR, hairColor: "blonde" } }];
    await advance(700);
    expect(sceneMock.remotes.at(-1)?.map((p) => p.id)).toEqual(["u2"]);
    await act(async () => finish({} as never));
    expect(sceneMock.remotes.at(-1)?.map((p) => p.id)).toEqual(["u2"]);
  });
});
