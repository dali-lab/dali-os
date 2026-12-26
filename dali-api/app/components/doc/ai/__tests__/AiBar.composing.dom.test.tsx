// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { act } from "react";
import { renderDom, typeInto } from "~/test-utils/render";

const streamAi = vi.hoisted(() => vi.fn(() => new Promise(() => {})));
vi.mock("../stream", () => ({ streamAi }));
vi.mock("../AiSlashMenuItems", () => ({ getDocumentScopeContext: async () => ({ markdown: "" }), isCursorBlockEmpty: () => true }));

import { AiBar } from "../AiBar";

it("waits for a composed word before Enter sends the prompt", async () => {
  const editor = { registerExtension: vi.fn(), unregisterExtension: vi.fn(), document: [], getBlock: () => undefined, focus: vi.fn() };
  const { container } = renderDom(
    <AiBar
      editor={editor as never}
      config={{ origin: "slash", cursorBlockId: "b1", selectionBlockIds: null }}
      onClose={vi.fn()}
      toastInfo={vi.fn()}
      toastError={vi.fn()}
    />,
  );
  const input = container.querySelector("input")!;
  const enter = (init: KeyboardEventInit = {}) =>
    act(async () => void input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init })));
  typeInto(input, "かん");
  await enter({ isComposing: true });
  expect(streamAi).not.toHaveBeenCalled();
  await enter();
  expect(streamAi).toHaveBeenCalledTimes(1);
});
