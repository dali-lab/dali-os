import type { ReactNode } from "react";
import { StatusMark } from "~/components/ui/Pill";
import type { StatusMeaning } from "~/lib/status-meaning";

const COLUMN_SHAPE = "flex flex-col rounded-os-card border border-border";
export const BOARD_COLUMN_CLASS = `${COLUMN_SHAPE} bg-card`;
export const QUIET_COLUMN_CLASS = `${COLUMN_SHAPE} bg-os-well`;
export const BOARD_HEADER_CLASS = "flex items-center justify-between gap-2 px-3 pb-1.5 pt-2.5";
export const BOARD_CARD_CLASS = "rounded-lg border border-border bg-popover";

export function ColumnTitle({
  meaning,
  count,
  children,
}: {
  meaning?: StatusMeaning;
  count?: ReactNode;
  children: ReactNode;
}) {
  return (
    <span className="flex min-w-0 items-center gap-2 text-sm font-bold leading-5 text-foreground">
      {meaning && <StatusMark meaning={meaning} />}
      <span className="min-w-0 truncate">{children}</span>
      {count !== undefined && (
        <span data-slot="count" className="shrink-0 text-xs font-medium tabular-nums text-os-muted">
          {count}
        </span>
      )}
    </span>
  );
}
