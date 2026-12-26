// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { click, mount, unmount } from "~/components/ui/__tests__/dom";

const editor = vi.hoisted(() => ({
  onChange: null as null | ((blocks: unknown[]) => void),
  initialContent: undefined as unknown,
  features: undefined as unknown,
  className: undefined as unknown,
}));

vi.mock("~/components/doc", () => ({
  DocEditor: (props: { onChange: (b: unknown[]) => void; initialContent?: unknown; features?: unknown; className?: string }) => {
    editor.className = props.className;
    editor.onChange = props.onChange;
    editor.initialContent = props.initialContent;
    editor.features = props.features;
    return createElement("div", { "data-testid": "editor" });
  },
}));

const confirm = vi.hoisted(() => vi.fn());
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));

import { ItemNotes, NOTES_EDITOR_CLASS, NOTES_SAVE_DELAY_MS } from "../ItemNotes";

beforeEach(() => {
  vi.useFakeTimers();
  confirm.mockReset().mockResolvedValue(true);
});

const remove = async (button: Element) => {
  click(button);
  await act(async () => {});
};
afterEach(() => {
  unmount();
  vi.useRealTimers();
});

const saved = [{ type: "paragraph", content: "Old note" }];

function setup(initial: unknown[] = saved) {
  const onSave = vi.fn();
  const onClose = vi.fn();
  const root = mount(createElement(ItemNotes, { initial, onSave, onClose }));
  const removeButton = root.querySelector('button[aria-label="Remove notes"]')!;
  return { onSave, onClose, removeButton };
}

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const edit = (blocks: unknown[]) => act(() => editor.onChange!(blocks));

describe("ItemNotes", () => {
  it("opens the notes editor, with links and images, on the saved notes", () => {
    setup();
    expect(editor.features).toBe("notes");
    expect(editor.initialContent).toBe(saved);
  });

  it("sets notes in small text on a short white box", () => {
    setup();
    expect(editor.className).toBe(NOTES_EDITOR_CLASS);
    expect(NOTES_EDITOR_CLASS).toContain("[&_.bn-editor]:!text-sm");
    expect(NOTES_EDITOR_CLASS).toContain("bg-os-field");
  });

  it("starts empty when there are no notes", () => {
    setup([]);
    expect(editor.initialContent).toBeUndefined();
  });

  it("saves once editing pauses, with the latest blocks", () => {
    const { onSave } = setup();
    edit([{ type: "paragraph", content: "A" }]);
    wait(NOTES_SAVE_DELAY_MS - 1);
    edit([{ type: "paragraph", content: "AB" }]);
    wait(NOTES_SAVE_DELAY_MS - 1);
    expect(onSave).not.toHaveBeenCalled();
    wait(1);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith([{ type: "paragraph", content: "AB" }]);
  });

  it("keeps the notes, and an edit still saving, when removal is cancelled", async () => {
    confirm.mockResolvedValue(false);
    const { removeButton, onSave, onClose } = setup();
    edit([{ type: "paragraph", content: "Draft" }]);
    await remove(removeButton);
    expect(confirm).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
    wait(NOTES_SAVE_DELAY_MS);
    expect(onSave).toHaveBeenCalledExactlyOnceWith([{ type: "paragraph", content: "Draft" }]);
  });

  it("removes saved notes and closes", async () => {
    const { removeButton, onSave, onClose } = setup();
    await remove(removeButton);
    expect(onSave).toHaveBeenCalledWith(null);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("drops a pending edit when removed", async () => {
    const { removeButton, onSave } = setup();
    edit([{ type: "paragraph", content: "Draft" }]);
    await remove(removeButton);
    wait(NOTES_SAVE_DELAY_MS * 2);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith(null);
  });

  it("closes without saving when nothing was ever saved", async () => {
    const { removeButton, onSave, onClose } = setup([]);
    await remove(removeButton);
    expect(confirm).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("clears notes it saved itself before removal", async () => {
    const { removeButton, onSave } = setup([]);
    edit([{ type: "paragraph", content: "New" }]);
    wait(NOTES_SAVE_DELAY_MS);
    await remove(removeButton);
    expect(onSave).toHaveBeenLastCalledWith(null);
  });

  it("saves a waiting edit once when it unmounts, and nothing later", () => {
    const { onSave } = setup();
    edit([{ type: "paragraph", content: "Dra" }]);
    edit([{ type: "paragraph", content: "Draft" }]);
    unmount();
    expect(onSave).toHaveBeenCalledExactlyOnceWith([{ type: "paragraph", content: "Draft" }]);
    wait(NOTES_SAVE_DELAY_MS * 2);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("saves nothing when it unmounts with no edit waiting", () => {
    const { onSave } = setup();
    edit([{ type: "paragraph", content: "Draft" }]);
    wait(NOTES_SAVE_DELAY_MS);
    onSave.mockClear();
    unmount();
    expect(onSave).not.toHaveBeenCalled();
  });
});
