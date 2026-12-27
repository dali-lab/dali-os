import type { SprintSelection } from "../hooks";
import type { BoardFilters, DisplayPrefs } from "../state";
import type { ProgressTask } from "../types";

export interface ProgressViewProps {
  /** Tasks after the Filter popover is applied, before sprint scoping. */
  tasks: ProgressTask[];
  /** Every task on the board, unfiltered (counts, backlog rail, wrap-up). */
  allTasks: ProgressTask[];
  sprint: SprintSelection;
  filters: BoardFilters;
  display: DisplayPrefs;
  openTask: (id: string) => void;
}

export type BoardViewProps = ProgressViewProps;
export type ListViewProps = ProgressViewProps;
export type TimelineViewProps = Pick<ProgressViewProps, "openTask">;
