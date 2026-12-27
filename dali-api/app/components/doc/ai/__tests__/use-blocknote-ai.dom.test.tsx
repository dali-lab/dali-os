// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const flags = vi.hoisted(() => ({ on: true }));
vi.mock("~/components/FeatureFlags", () => ({ useFeatureFlag: (key: string) => key === "blocknote-ai" && flags.on }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setAiEnv(on: boolean) {
  document.head.querySelector('meta[name="dali-ai-enabled"]')?.remove();
  const meta = document.createElement("meta");
  meta.name = "dali-ai-enabled";
  meta.content = on ? "1" : "0";
  document.head.append(meta);
}

const kit = { loads: 0 };

async function freshHook({ fail = false } = {}) {
  vi.resetModules();
  vi.doMock("../blocknote-ai", () => {
    kit.loads++;
    if (fail) throw new Error("chunk failed");
    return { blockNoteAiExtension: () => "ai-extension" };
  });
  return (await import("../use-blocknote-ai")).useBlockNoteAi;
}

let root: Root | null = null;
function render(useHook: (aiEnabled: boolean | undefined) => unknown, aiEnabled: boolean | undefined) {
  const seen: unknown[] = [];
  function Probe() {
    seen.push(useHook(aiEnabled));
    return null;
  }
  root = createRoot(document.createElement("div"));
  act(() => root!.render(<Probe />));
  return seen;
}

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => {
  flags.on = true;
  kit.loads = 0;
  setAiEnv(true);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

describe("useBlockNoteAi", () => {
  it("loads the AI code, then hands back the kit, when the surface, server key and flag all allow it", async () => {
    const seen = render(await freshHook(), true);
    expect(seen[0]).toBe("loading");
    await settle();
    expect(seen.at(-1)).toMatchObject({ blockNoteAiExtension: expect.any(Function) });
    expect(kit.loads).toBe(1);
  });

  it.each([
    ["the surface doesn't opt in", () => {}, false],
    ["the surface leaves it unset", () => {}, undefined],
    ["the server has no key", () => setAiEnv(false), true],
    ["the flag is off", () => { flags.on = false; }, true],
  ] as const)("is off and loads nothing when %s", async (_, arrange, aiEnabled) => {
    arrange();
    const seen = render(await freshHook(), aiEnabled);
    await settle();
    expect(seen.every((value) => value === null)).toBe(true);
    expect(kit.loads).toBe(0);
  });

  it("loads the AI code once for every editor on the page", async () => {
    const useHook = await freshHook();
    render(useHook, true);
    await settle();
    const seen = render(useHook, true);
    expect(seen[0]).toMatchObject({ blockNoteAiExtension: expect.any(Function) });
    expect(kit.loads).toBe(1);
  });

  it("falls back to off when the AI code fails to load", async () => {
    const seen = render(await freshHook({ fail: true }), true);
    await settle();
    expect(seen.at(-1)).toBeNull();
  });
});
