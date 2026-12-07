import { createContext, useContext, type MouseEvent, type ReactNode } from "react";
import type { DriveItem } from "~/drive/lib/drive.server";
import { InlineEdit } from "~/components/ui/InlineEdit";
import { Truncated } from "~/components/ui/Truncated";
import { cn } from "~/lib/cn";

export type RenameState = {
  /** The row being renamed, or null. */
  id: string | null;
  save: (item: DriveItem, title: string) => void;
  stop: () => void;
};

export const RenameContext = createContext<RenameState | null>(null);

const stop = (e: MouseEvent | { stopPropagation: () => void }) => e.stopPropagation();

/** An item's name in a row: the text, or the field it turns into while the item is being renamed. */
export function ItemTitle({ item, className, children }: { item: DriveItem; className?: string; children?: ReactNode }) {
  const rename = useContext(RenameContext);
  if (rename?.id !== item.id) {
    return (
      <span data-item-title="" className="contents">
        {children ?? <Truncated text={item.title || "Untitled"} className={cn("font-medium", className)} />}
      </span>
    );
  }
  return (
    <span
      className="min-w-0 flex-1"
      data-testid="drive-rename"
      onClick={stop}
      onDoubleClick={stop}
      onMouseDown={stop}
      onPointerDown={stop}
      onTouchStart={stop}
    >
      <InlineEdit
        variant="quiet"
        value={item.title || ""}
        ariaLabel={`Name of ${item.title || "item"}`}
        maxLength={200}
        autoFocus
        selectOnFocus
        className="w-full py-0.5"
        onSave={(title) => rename.save(item, title)}
        onSettled={rename.stop}
      />
    </span>
  );
}
