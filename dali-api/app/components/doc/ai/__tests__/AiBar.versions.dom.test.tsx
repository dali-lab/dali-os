// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { renderDom, typeInto } from "~/test-utils/render";
import { setAiEditSender } from "../../ai-edit-signal";

type Engine = { onAiBlocksChange: (ids: string[]) => void; onEmpty: () => void };
const h = vi.hoisted(() => ({
  stream: null as null | { onDone: () => void; onError: (msg: string) => void },
  engine: null as null | Engine,
  ids: [] as string[],
}));
vi.mock("../stream", () => ({ streamAi: async (opts: typeof h.stream) => void (h.stream = opts) }));
vi.mock("../stream-apply", () => ({
  createStreamApplyEngine: (opts: Engine) => {
    h.engine = opts;
    return { onDelta: vi.fn(), finalize: vi.fn(), accumulated: "x", get aiBlockIds() { return h.ids; }, onDone: () => (h.ids.length ? opts.onAiBlocksChange(h.ids) : opts.onEmpty()) };
  },
}));
vi.mock("../AiSlashMenuItems", () => ({ getDocumentScopeContext: async () => ({ markdown: "" }), isCursorBlockEmpty: () => true }));

import { AiBar } from "../AiBar";

let steps: string[];
beforeEach(() => {
  h.stream = null;
  h.ids = ["b2"];
  steps = [];
  setAiEditSender("doc:p1:body", (payload) => steps.push(JSON.parse(payload).step));
});

async function ask() {
  const editor = {
    registerExtension: vi.fn(),
    unregisterExtension: vi.fn(),
    removeBlocks: vi.fn(),
    document: [],
    getBlock: () => undefined,
    focus: vi.fn(),
  };
  const view = renderDom(
    <AiBar
      editor={editor as never}
      documentName="doc:p1:body"
      config={{ origin: "slash", cursorBlockId: "b1", selectionBlockIds: null }}
      onClose={vi.fn()}
      toastInfo={vi.fn()}
      toastError={vi.fn()}
    />,
  );
  const input = view.container.querySelector("input")!;
  typeInto(input, "Write a plan");
  await act(async () => void input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
  const press = (name: string) =>
    act(async () => [...view.container.querySelectorAll("button")].find((b) => b.textContent?.trim() === name)!.click());
  return { ...view, press };
}
const finish = () => act(async () => h.stream!.onDone());

describe("AI edit signals", () => {
  it("starts with the run and is done on Accept", async () => {
    const { press } = await ask();
    expect(steps).toEqual(["start"]);
    await finish();
    await press("Accept");
    expect(steps).toEqual(["start", "done"]);
  });

  it("cancels on Revert", async () => {
    const { press } = await ask();
    await finish();
    await press("Revert");
    expect(steps).toEqual(["start", "cancel"]);
  });

  it("cancels when the AI returns nothing", async () => {
    h.ids = [];
    await ask();
    await finish();
    expect(steps).toEqual(["start", "cancel"]);
  });

  it("cancels when the run fails before writing", async () => {
    h.ids = [];
    await ask();
    await act(async () => h.stream!.onError("Rate limit"));
    expect(steps).toEqual(["start", "cancel"]);
  });

  it("counts text left in the document as done when the bar goes away", async () => {
    const { unmount } = await ask();
    await finish();
    act(() => unmount());
    expect(steps).toEqual(["start", "done"]);
  });
});
