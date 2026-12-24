import type { ReactNode } from "react";
import { Tooltip } from "~/components/ui/floating";
import { BOARD_CARD_CLASS } from "~/components/board/column";
import { StatusMark } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import type { StatusMeaning } from "~/lib/status-meaning";

const BOARD_META_TEXT = "text-xs";

export function BoardCard({
  selected = false,
  dragHandleProps = {},
  isDragging,
  onOpen,
  testId,
  attention = false,
  children,
}: {
  attention?: boolean;
  selected?: boolean;
  dragHandleProps?: Record<string, unknown>;
  isDragging: boolean;
  onOpen: () => void;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <div
      {...dragHandleProps}
      data-testid={testId}
      data-selected={selected || undefined}
      data-attention={attention || undefined}
      style={{
        ...(selected ? { borderColor: "var(--color-os-accent)" } : {}),
        ...(attention ? { boxShadow: "inset 0 0 0 1.5px color-mix(in srgb, var(--color-os-amber) 55%, transparent)" } : {}),
      }}
      className={cn(
        BOARD_CARD_CLASS,
        "relative flex text-[15px] transition-[background-color,box-shadow,transform,opacity] duration-150 focus-within:ring-2 focus-within:ring-os-focus",
        isDragging
          ? "opacity-40"
          : "hover:bg-os-card-hover motion-safe:hover:-translate-y-px motion-safe:hover:shadow-[0_2px_8px_var(--color-os-shadow)]",
      )}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpen();
          }
        }}
        className="flex-1 min-w-0 cursor-pointer p-3 text-left focus:outline-none"
      >
        {children}
      </div>
    </div>
  );
}

// One fact on the card's bottom line: an icon and its value, nothing else.
// Borderless on purpose — a row of bordered pills competes with the title,
// and these are counts, not labels.
export function BoardCardMeta({
  icon,
  title,
  className,
  children,
}: {
  icon: ReactNode;
  title?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Tooltip content={title ?? null}>
      <span className={cn("inline-flex items-center gap-1", className)}>
        {icon}
        {children}
      </span>
    </Tooltip>
  );
}

// The meta row container under a card title.
export function BoardCardMetaRow({ children }: { children: ReactNode }) {
  return (
    <div
      className={cn(
        "mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-muted-foreground",
        BOARD_META_TEXT,
      )}
    >
      {children}
    </div>
  );
}

/** A small label on the meta row. A `dot` says what the state means; a plain one is a tag. */
export function BoardCardChip({
  dot,
  icon,
  title,
  children,
}: {
  dot?: StatusMeaning;
  icon?: ReactNode;
  title?: string;
  children: ReactNode;
}) {
  return (
    <Tooltip content={title ?? null}>
      <span className="inline-flex items-center gap-1 rounded-full bg-os-tag px-2 py-0.5 text-[12px] font-medium text-foreground">
        {dot && <StatusMark meaning={dot} className="h-[6px] w-[6px]" />}
        {icon}
        {children}
      </span>
    </Tooltip>
  );
}
