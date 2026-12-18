import type { ReactElement } from "react";
import { Tooltip } from "~/components/ui/floating";
import { hoverCard } from "./attendance-copy";
import type { PanelRow } from "./types";

export function AttendanceHoverCardBody({ row, startIso }: { row: PanelRow; startIso: string }) {
  const card = hoverCard(row, startIso);
  return (
    <div className="flex flex-col gap-1" data-testid="attendance-hover-card">
      <p className="font-semibold text-foreground">{card.title}</p>
      {card.lines.map((line) => (
        <p key={line} className="text-os-grey">
          {line}
        </p>
      ))}
      {card.footnote && <p className="mt-1 border-t border-os-container pt-1.5 text-os-muted">{card.footnote}</p>}
    </div>
  );
}

/** Status, Late and arrival, reason, how it was recorded and the last change, on hover or focus.
 *  Shows the same things whether or not the change window has closed. */
export function AttendanceHoverCard({
  row,
  startIso,
  children,
}: {
  row: PanelRow;
  startIso: string;
  children: ReactElement;
}) {
  if (row.status === null && !row.lastChange && !row.reason) return children;
  return (
    <Tooltip
      variant="rich"
      placement="bottom-start"
      className="max-w-[340px]"
      content={<AttendanceHoverCardBody row={row} startIso={startIso} />}
    >
      {children}
    </Tooltip>
  );
}
