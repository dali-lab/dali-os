// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { click, renderDom } from "~/test-utils/render";

const h = vi.hoisted(() => ({
  touch: true,
  editor: {
    moveBlocksUp: vi.fn(),
    moveBlocksDown: vi.fn(),
    removeBlocks: vi.fn(),
    insertBlocks: vi.fn(),
    getTextCursorPosition: () => ({ block: { id: "b1", type: "paragraph", children: [] } }),
  },
}));

vi.mock("~/hooks/useIsMobile", () => ({ useMediaQuery: () => h.touch }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ info: vi.fn(), error: vi.fn() }) }));
vi.mock("@blocknote/react", () => {
  const stub = (name: string) => () => createElement("span", { "data-stub": name });
  return {
    FormattingToolbar: ({ children }: { children: ReactNode }) => createElement("div", { "data-testid": "toolbar" }, children),
    useBlockNoteEditor: () => h.editor,
    useComponentsContext: () => ({
      FormattingToolbar: {
        Button: (p: { label: string; onClick: () => void }) => createElement("button", { "aria-label": p.label, onClick: p.onClick }),
      },
    }),
    AddCommentButton: stub("comment"),
    AddTiptapCommentButton: stub("tiptapComment"),
    BasicTextStyleButton: stub("style"),
    BlockTypeSelect: stub("blockType"),
    ColorStyleButton: stub("color"),
    CreateLinkButton: stub("link"),
    FileCaptionButton: stub("fileCaption"),
    FileDeleteButton: stub("fileDelete"),
    FileDownloadButton: stub("fileDownload"),
    FilePreviewButton: stub("filePreview"),
    FileRenameButton: stub("fileRename"),
    FileReplaceButton: stub("fileReplace"),
    NestBlockButton: stub("nest"),
    TableCellMergeButton: stub("merge"),
    TextAlignButton: stub("align"),
    UnnestBlockButton: stub("unnest"),
  };
});

import { AiFormattingToolbar } from "../AiFormattingToolbar";

const labels = (c: HTMLElement) => [...c.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));

beforeEach(() => {
  h.touch = true;
  vi.clearAllMocks();
});

describe("touch block actions in the selection toolbar", () => {
  it("lead the toolbar on touch with move, duplicate and delete", () => {
    const { container } = renderDom(createElement(AiFormattingToolbar, { aiEnabled: false, editable: true }));
    expect(labels(container)).toEqual(["Move block up", "Move block down", "Duplicate block", "Delete block"]);
    expect(container.querySelector("[data-testid=toolbar]")!.firstElementChild!.getAttribute("aria-label")).toBe("Move block up");
  });

  it("move the block under the cursor", () => {
    const { container } = renderDom(createElement(AiFormattingToolbar, { aiEnabled: false, editable: true }));
    click(container.querySelector("button[aria-label='Move block up']")!);
    expect(h.editor.moveBlocksUp).toHaveBeenCalledTimes(1);
    click(container.querySelector("button[aria-label='Move block down']")!);
    expect(h.editor.moveBlocksDown).toHaveBeenCalledTimes(1);
  });

  it("stay out of the toolbar with a mouse and for readers", () => {
    h.touch = false;
    expect(labels(renderDom(createElement(AiFormattingToolbar, { aiEnabled: false, editable: true })).container)).toEqual([]);
    h.touch = true;
    expect(labels(renderDom(createElement(AiFormattingToolbar, { aiEnabled: false, editable: false })).container)).toEqual([]);
  });
});
