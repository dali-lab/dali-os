import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { ProgressTab } from "~/projects/progress/ProgressTab";
import type { ProgressShellProps } from "~/projects/progress/types";

export type OutreachBoardProps = Omit<ProgressShellProps, "canEdit" | "timeline">;

export function OutreachTab({ board }: { board: OutreachBoardProps | null }) {
  if (!board) {
    return <EmptyState title="Outreach is not available">The taskboard is turned off for this account.</EmptyState>;
  }
  return <ProgressTab {...board} canEdit timeline={null} />;
}
