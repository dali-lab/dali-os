// Custom drag-handle side menu for DocEditor (A8).
//
// Notion-ordered items:
//   0. Copy          — puts the block on the clipboard to paste into another doc or resource page.
//   1. Duplicate     — deep-copies the block (new IDs) immediately after itself.
//   1b. Keep/Revert change — only on a block carrying a reserved Enhance mark
//       (specs/archive/meeting-recording-rail.md Step 2); see EnhanceReviewMenuItems.
//   2. Colors        — BlockNote's BlockColorsItem (text + background sub-menu).
//   3. Delete        — removes the block.
//
// Commenting starts from a text selection (the formatting toolbar), not here.
//
// Usage: <DaliSideMenuController /> as a child of BlockNoteView
// (with the BlockNoteView's built-in sideMenu={false} to disable the default one).

import { SideMenuExtension } from "@blocknote/core/extensions";
import {
  BlockColorsItem,
  DragHandleMenu,
  SideMenu,
  SideMenuController,
  useBlockNoteEditor,
  useComponentsContext,
  useExtensionState,
} from "@blocknote/react";
import { ClipboardCopy, Copy, Trash2 } from "lucide-react";
import { useCallback, useContext } from "react";
import type { FC } from "react";
import type { SideMenuProps } from "@blocknote/react";
import { markOfProps, firstLineOf } from "~/components/meeting-recorder/enhance-plan";
import { blockOwnText } from "./schema/configs";
import { EnhanceReviewContext } from "./enhance-review-context";
import { copyBlocksToClipboard, stripIds } from "./block-clipboard";
import { useOptionalToast } from "~/components/ui/toast";

// ── 1. Duplicate item ────────────────────────────────────────────────────────

function DuplicateBlockItem({ children }: { children: React.ReactNode }) {
  const Components = useComponentsContext()!;
  const editor = useBlockNoteEditor<any, any, any>();

  const block = useExtensionState(SideMenuExtension, {
    editor,
    selector: (state) => state?.block,
  });

  const onClick = useCallback(() => {
    if (!block) return;
    editor.insertBlocks(
      [stripIds(block as never) as Parameters<typeof editor.insertBlocks>[0][number]],
      block,
      "after",
    );
  }, [editor, block]);

  if (!block) return null;

  return (
    <Components.Generic.Menu.Item className={"bn-menu-item"} icon={<Copy size={16} strokeWidth={1.5} />} onClick={onClick}>
      {children}
    </Components.Generic.Menu.Item>
  );
}

function CopyBlockItem({ children }: { children: React.ReactNode }) {
  const Components = useComponentsContext()!;
  const editor = useBlockNoteEditor<any, any, any>();
  const toast = useOptionalToast();
  const block = useExtensionState(SideMenuExtension, { editor, selector: (state) => state?.block });
  if (!block) return null;
  return (
    <Components.Generic.Menu.Item
      className="bn-menu-item"
      icon={<ClipboardCopy size={16} strokeWidth={1.5} />}
      onClick={() => {
        void copyBlocksToClipboard(editor, [block]).then((ok) => {
          if (ok) toast?.success("Block copied. Paste it into any doc or resource page.");
          else toast?.error("Couldn't copy the block.");
        });
      }}
    >
      {children}
    </Components.Generic.Menu.Item>
  );
}

function DeleteBlockItem({ children }: { children: React.ReactNode }) {
  const Components = useComponentsContext()!;
  const editor = useBlockNoteEditor<any, any, any>();
  const block = useExtensionState(SideMenuExtension, { editor, selector: (state) => state?.block });
  if (!block) return null;
  return (
    <Components.Generic.Menu.Item
      className="bn-menu-item"
      icon={<Trash2 size={16} strokeWidth={1.5} />}
      onClick={() => editor.removeBlocks([block])}
    >
      {children}
    </Components.Generic.Menu.Item>
  );
}

// ── 1b. Keep change / Revert change (specs/archive/meeting-recording-rail.md Step 2) ─
// Shown only when the hovered block carries a reserved Enhance mark, and
// only when a recording hook up the tree provided handlers (documents.
// $pageId.tsx wraps the page in EnhanceReviewContext when one is mounted).
// The side menu stays generic otherwise — it has no idea what "Enhance"
// means, only that this context exists or doesn't.

function EnhanceReviewMenuItems() {
  const Components = useComponentsContext()!;
  const editor = useBlockNoteEditor<any, any, any>();
  const review = useContext(EnhanceReviewContext);

  const block = useExtensionState(SideMenuExtension, {
    editor,
    selector: (state) => state?.block,
  });

  if (!review || !block) return null;
  const mark = markOfProps(block.props as Record<string, unknown>);
  if (!mark) return null;

  const firstLine = firstLineOf(blockOwnText(block as Parameters<typeof blockOwnText>[0])) || "this block";

  return (
    <>
      <Components.Generic.Menu.Item className="bn-menu-item" onClick={() => review.keepBlock(block.id)}>
        {`Keep change: ${firstLine}`}
      </Components.Generic.Menu.Item>
      <Components.Generic.Menu.Item className="bn-menu-item" onClick={() => review.revertBlock(block.id)}>
        {`Revert change: ${firstLine}`}
      </Components.Generic.Menu.Item>
    </>
  );
}

// ── Custom DragHandleMenu ────────────────────────────────────────────────────

function DaliDragHandleMenu() {
  return (
    <DragHandleMenu>
      <CopyBlockItem>Copy</CopyBlockItem>
      <DuplicateBlockItem>Duplicate</DuplicateBlockItem>
      <EnhanceReviewMenuItems />
      <BlockColorsItem>Colors</BlockColorsItem>
      <DeleteBlockItem>Delete</DeleteBlockItem>
    </DragHandleMenu>
  );
}

// ── Public: SideMenuController wired to the Dali menu ───────────────────────

const DaliMenu: FC<SideMenuProps> = () => <SideMenu dragHandleMenu={DaliDragHandleMenu} />;

/**
 * Drop-in replacement for BlockNote's default SideMenuController.
 *
 * Mount this as a child of <BlockNoteView sideMenu={false}> (disabled so the
 * default controller doesn't also render).
 */
export function DaliSideMenuController() {
  return <SideMenuController sideMenu={DaliMenu} />;
}
