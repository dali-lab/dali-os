// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const toast = vi.hoisted(() => ({ error: vi.fn() }));
const comments = vi.hoisted(() => ({ createThread: vi.fn(async () => {}), stopPendingComment: vi.fn() }));
const editor = vi.hoisted(() => ({ focus: vi.fn(), transact: vi.fn() }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("@blocknote/react", () => ({
  useBlockNoteEditor: () => editor,
  useExtension: () => comments,
  useComponentsContext: () => ({ Comments: { Editor: () => <div /> } }),
  useEditorState: () => false,
}));

import { CommentComposer } from "../CommentComposer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const postButton = () => [...container.querySelectorAll("button")].find((b) => b.textContent === "Comment")!;

beforeEach(() => {
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<CommentComposer newCommentEditor={{ document: [] } as never} />));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("CommentComposer", () => {
  it("closes once the comment saves", async () => {
    await act(async () => postButton().click());
    expect(comments.createThread).toHaveBeenCalled();
    expect(comments.stopPendingComment).toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("stays open with the draft and says so when the save fails", async () => {
    comments.createThread.mockRejectedValueOnce(new Error("400"));
    await act(async () => postButton().click());
    expect(comments.stopPendingComment).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Couldn't save your comment. Try again.");
    expect(postButton().disabled).toBe(false);
  });
});
