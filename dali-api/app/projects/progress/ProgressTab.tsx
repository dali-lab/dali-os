import { NoResults } from "~/components/ui/empty-state/NoResults";
import { useMemo } from "react";
import { AddAlumHost } from "~/alumni/components/outreach/AddAlumDialog";
import { NoInitiatives, NoMatches } from "~/alumni/components/outreach/OutreachEmpty";
import { useOutreachOptional } from "~/alumni/components/outreach/outreach-context";
import { OutreachBoardView } from "~/alumni/components/outreach/OutreachBoardView";
import { ProgressProvider } from "./context";
import { ProgressToolbar } from "./ProgressToolbar";
import { ProgressSidePanel } from "./ProgressSidePanel";
import { TaskOrderProvider } from "./task-order";
import { NewTaskProvider } from "./new-task";
import { NewPlanDialog } from "./new-task/NewPlanDialog";
import { NewTaskDialog } from "./new-task/NewTaskDialog";
import { useDependencyIndex } from "./dependencies";
import { useAttention } from "./attention";
import { useBoardFilters, useDisplayPrefs, useProgressView, useRememberLayout, useSidePanel, useSprintSelection } from "./hooks";
import { useProgress } from "./context";
import { applyFilters, hasActiveFilters, sideOf } from "./state";
import type { ProgressShellProps } from "./types";
import { BoardView } from "./views/BoardView";
import { ListView } from "./views/ListView";
import { OutlineView } from "./views/OutlineView";
import { TimelineView } from "./views/TimelineView";

function ProgressBody() {
  const { tasks, data, boardKind } = useProgress();
  const outreach = boardKind === "AlumniOutreach";
  const { view } = useProgressView();
  useRememberLayout();
  const sprint = useSprintSelection();
  const { filters, clear } = useBoardFilters();
  const { prefs } = useDisplayPrefs();
  const { openTask } = useSidePanel();
  const dependencyIndex = useDependencyIndex();
  const attention = useAttention();
  const planRows = sideOf(view) === "plan";
  const taskFilters = useMemo(() => (planRows ? { ...filters, dependencies: null } : filters), [planRows, filters]);
  const filtered = useMemo(
    () => applyFilters(tasks, taskFilters, data.todayMs, dependencyIndex, attention?.attentionIds),
    [tasks, taskFilters, data.todayMs, dependencyIndex, attention],
  );
  const outreachData = useOutreachOptional();
  const listed = view === "board" || view === "list";
  const noInitiatives =
    outreach && listed && !!outreachData?.initiatives.every((i) => i.archived && !tasks.some((t) => t.epicId === i.id));
  const boardNoMatches =
    !outreach && view === "board" && hasActiveFilters(taskFilters) && tasks.length > 0 && filtered.length === 0;
  const noMatches = outreach && listed && !noInitiatives && tasks.length > 0 && filtered.length === 0;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <ProgressToolbar />
      <div className="flex min-w-0 flex-col gap-4">
        <div className="min-w-0 flex-1">
          {noInitiatives && <NoInitiatives />}
          {noMatches && <NoMatches />}
          {view === "board" && outreach && !noInitiatives && !noMatches && (
            <OutreachBoardView tasks={filtered} allTasks={tasks} sprint={sprint} filters={taskFilters} display={prefs} openTask={openTask} />
          )}
          {boardNoMatches && <NoResults title="No tasks match" onClear={clear} />}
          {view === "board" && !outreach && !boardNoMatches && (
            <BoardView tasks={filtered} allTasks={tasks} sprint={sprint} filters={taskFilters} display={prefs} openTask={openTask} />
          )}
          {view === "list" && !noInitiatives && !noMatches && (
            <ListView tasks={filtered} allTasks={tasks} sprint={sprint} filters={taskFilters} display={prefs} openTask={openTask} />
          )}
          {view === "timeline" && <TimelineView openTask={openTask} />}
          {view === "outline" && <OutlineView tasks={filtered} filtered={hasActiveFilters(taskFilters)} />}
        </div>
        <ProgressSidePanel />
        {outreach ? <AddAlumHost /> : <NewTaskDialog />}
        <NewPlanDialog />
      </div>
    </div>
  );
}

export function ProgressTab(props: ProgressShellProps) {
  return (
    <ProgressProvider value={props}>
      <NewTaskProvider>
        <TaskOrderProvider>
          <ProgressBody />
        </TaskOrderProvider>
      </NewTaskProvider>
    </ProgressProvider>
  );
}
