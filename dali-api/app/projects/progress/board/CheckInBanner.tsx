import type { ReactNode } from "react";
import { Button } from "~/components/ui/Button";
import { Menu, MenuItem, Popover } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
import {
  attentionReasonText,
  epicsPhrase,
  type CheckInRow,
  type NoTaskEpic,
  type PastEndEpic,
} from "~/projects/lib/attention";
import type { ProgressAttentionView } from "../attention";
import { useProgress } from "../context";
import type { ProgressTask } from "../types";
import type { WrapUp } from "./model";
import { useCheckInActions, type CheckInActions } from "./useCheckInActions";

function Row({
  edge,
  title,
  bold,
  reason,
  testId,
  children,
}: {
  edge?: boolean;
  title: string;
  bold?: boolean;
  reason: string;
  testId: string;
  children?: ReactNode;
}) {
  return (
    <li data-testid={testId} className="relative flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-popover py-2 pl-3 pr-2 text-sm sm:h-10 sm:flex-nowrap sm:py-0">
      <span aria-hidden className={cn("absolute inset-y-0 left-0 w-[3px] rounded-l-lg", edge && "bg-[var(--os-epic-edge)]")} />
      <span
        className={cn("w-full truncate sm:w-60 sm:shrink-0", bold ? "font-bold text-[var(--os-epic-title)]" : "text-foreground")}
        title={title}
      >
        {title}
      </span>
      <span className="min-w-0 flex-auto text-os-amber sm:flex-1 sm:truncate">{reason}</span>
      <span className="flex shrink-0 items-center gap-1.5">{children}</span>
    </li>
  );
}

function TaskRow({
  row,
  nowMs,
  editable,
  actions,
  onSplit,
  onToBacklog,
}: {
  row: Extract<CheckInRow, { kind: "task" }>;
  nowMs: number;
  editable: boolean;
  actions: CheckInActions;
  onSplit: (task: ProgressTask) => void;
  onToBacklog: (task: ProgressTask) => void;
}) {
  const { currentUserId, data, tasks } = useProgress();
  const task = row.task;
  const full = tasks.find((t) => t.id === task.id);
  const mine = task.assignees.some((a) => a.id === currentUserId);
  const first = mine ? undefined : task.assignees[0];
  const secondary = (label: string, onClick: () => void) => (
    <Button key={label} variant="secondary" size="sm" onClick={onClick}>
      {label}
    </Button>
  );
  const quietActions = (second: ReactNode) => (
    <>
      {first
        ? secondary(`Ask ${first.name.split(" ")[0]}`, () => void actions.ask(task, first.name))
        : secondary("Still on it", () => void actions.stillOnIt(task))}
      {second}
    </>
  );
  let buttons: ReactNode = null;
  if (editable) {
    if (row.reason === "quiet-in-progress") {
      buttons = quietActions(secondary("Back to To do", () => void actions.move(task, "Todo")));
    } else if (row.reason === "quiet-in-review") {
      buttons = quietActions(secondary("Done", () => void actions.move(task, "Done")));
    } else if (row.reason === "carried" && full) {
      buttons = (
        <>
          {secondary("Split", () => onSplit(full))}
          {secondary("To backlog", () => onToBacklog(full))}
        </>
      );
    } else if (row.reason === "unassigned-in-sprint") {
      buttons = (
        <Menu
          ariaLabel={`Assign ${task.title}`}
          trigger={
            <Button variant="secondary" size="sm">
              Assign
            </Button>
          }
        >
          {data.members.length === 0 && <MenuItem disabled>No one is on this project yet</MenuItem>}
          {data.members.map((m) => (
            <MenuItem key={m.id} onSelect={() => void actions.assign(task, m.id)}>
              {m.name}
            </MenuItem>
          ))}
        </Menu>
      );
    }
  }
  return (
    <Row testId="check-in-task" title={task.title} reason={attentionReasonText(row.reason, task, nowMs)}>
      {buttons}
    </Row>
  );
}

function EpicList<T extends { id: string; title: string }>({
  label,
  epics,
  render,
}: {
  label: string;
  epics: readonly T[];
  render: (epic: T) => ReactNode;
}) {
  return (
    <ul className="flex w-[28rem] max-w-full flex-col gap-1 p-2" aria-label={label}>
      {epics.map((e) => (
        <li key={e.id} className="flex items-center gap-2 rounded-os-item px-2 py-1.5">
          <span className="min-w-0 flex-1 truncate text-sm font-bold text-[var(--os-epic-title)]">{e.title}</span>
          {render(e)}
        </li>
      ))}
    </ul>
  );
}

function PastEndRow({ epics, editable, actions }: { epics: PastEndEpic[]; editable: boolean; actions: CheckInActions }) {
  return (
    <Row
      edge
      bold
      testId="check-in-epics-past-end"
      title={epicsPhrase(epics.length, epics.length === 1 ? "ran past its end" : "ran past their end")}
      reason={epics.map((e) => `${e.title}: ${e.openCount} open`).join(", ")}
    >
      <Popover
        align="right"
        ariaLabel="Epics past their end"
        trigger={
          <Button variant="secondary" size="sm">
            Review
          </Button>
        }
      >
        <EpicList
          label="Epics past their end"
          epics={epics}
          render={(e) =>
            editable && (
              <>
                {e.suggestedEnd && (
                  <Button variant="ghost" size="sm" onClick={() => void actions.extendEpic(e, e.suggestedEnd!)}>
                    Extend to sprint {e.suggestedEnd.number}
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => void actions.markEpicDone(e)}>
                  Mark done
                </Button>
              </>
            )
          }
        />
      </Popover>
    </Row>
  );
}

function NoTasksRow({ epics, editable, actions }: { epics: NoTaskEpic[]; editable: boolean; actions: CheckInActions }) {
  return (
    <Row
      edge
      bold
      testId="check-in-epics-no-tasks"
      title={epicsPhrase(epics.length, epics.length === 1 ? "has no tasks" : "have no tasks")}
      reason="Started a week ago or more with nothing planned"
    >
      <Popover
        align="right"
        ariaLabel="Epics with no tasks"
        trigger={
          <Button variant="secondary" size="sm">
            Review
          </Button>
        }
      >
        <EpicList
          label="Epics with no tasks"
          epics={epics}
          render={(e) =>
            editable && (
              <>
                <Button variant="ghost" size="sm" onClick={() => void actions.addEpicTask(e)}>
                  Add task
                </Button>
                <Button variant="ghost" size="sm" onClick={() => void actions.pushEpicBack(e)}>
                  Push back a sprint
                </Button>
              </>
            )
          }
        />
      </Popover>
    </Row>
  );
}

function AutoClosedRow({
  tasks,
  editable,
  actions,
}: {
  tasks: readonly { id: string; title: string }[];
  editable: boolean;
  actions: CheckInActions;
}) {
  return (
    <Row
      testId="check-in-auto-closed"
      title={`${tasks.length} backlog ${tasks.length === 1 ? "task" : "tasks"} closed`}
      reason="Nothing changed on them all term, so they were closed when it ended"
    >
      {editable && (
        <>
          <Popover
            align="right"
            ariaLabel="Closed backlog tasks"
            trigger={
              <Button variant="secondary" size="sm">
                Review
              </Button>
            }
          >
            <ul className="flex w-[28rem] max-w-full flex-col gap-1 p-2" aria-label="Closed backlog tasks">
              {tasks.map((t) => (
                <li key={t.id} className="flex items-center gap-2 rounded-os-item px-2 py-1.5">
                  <span className="min-w-0 flex-1 truncate text-sm text-foreground">{t.title}</span>
                  <Button variant="ghost" size="sm" onClick={() => void actions.undoAutoClose(t)}>
                    Undo
                  </Button>
                </li>
              ))}
            </ul>
          </Popover>
          <Button variant="secondary" size="sm" onClick={() => void actions.undoAllAutoClosed(tasks)}>
            Undo all
          </Button>
        </>
      )}
    </Row>
  );
}

function rowKey(row: CheckInRow): string {
  return row.kind === "task" ? `task:${row.task.id}` : row.kind;
}

export function CheckInBanner({
  wrapUp,
  view,
  anchor,
  editable,
  onDismiss,
  onToBacklog,
  onSplit,
}: {
  wrapUp: WrapUp | null;
  view: ProgressAttentionView;
  anchor: string;
  editable: boolean;
  onDismiss: () => void;
  onToBacklog: (task: ProgressTask) => void;
  onSplit: (task: ProgressTask) => void;
}) {
  const actions = useCheckInActions();
  const rows = view.rows.flatMap((r): CheckInRow[] => {
    if (r.kind === "task") return actions.resolved.has(rowKey(r)) ? [] : [r];
    const epics = (r.epics as { id: string }[]).filter((e) => !actions.resolved.has(`epic:${e.id}`));
    return epics.length === 0 ? [] : [{ ...r, epics } as CheckInRow];
  });
  const closed = actions.resolved.has("closed:all")
    ? []
    : view.attention.autoClosed.filter((t) => !actions.resolved.has(`closed:${t.id}`));
  const needLook = rows.length + (closed.length > 0 ? 1 : 0);
  if (!wrapUp && needLook === 0) return null;

  const boundary = anchor === "Meeting" ? "meeting" : "week boundary";
  const counts: string[] = [];
  if (wrapUp) {
    counts.push(`${wrapUp.done} done`, `${wrapUp.moved.length} moved into sprint ${wrapUp.current.number}`);
  }
  if (needLook > 0) counts.push(`${needLook} need a look`);

  return (
    <div data-testid="check-in" className="flex flex-col gap-2 rounded-os-card border border-border bg-card p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-bold text-foreground">
          {wrapUp ? `Sprint ${wrapUp.previous.number} wrapped up` : "Needs a look"}
        </span>
        <span className="text-muted-foreground">{counts.join(" · ")}</span>
        <div className="ml-auto flex items-center gap-1">
          {wrapUp && editable && (
            <Popover
              align="right"
              ariaLabel="Moved tasks"
              trigger={
                <Button variant="ghost" size="sm">
                  Review moved tasks
                </Button>
              }
            >
              <ul className="flex w-80 max-w-full flex-col gap-1 p-2" data-testid="wrap-up-list">
                {wrapUp.moved.map((t) => (
                  <li key={t.id} className="flex items-center gap-2 rounded-os-item px-2 py-1.5">
                    <span className="min-w-0 flex-1 truncate text-sm text-foreground">{t.title}</span>
                    <Button variant="ghost" size="sm" onClick={() => onSplit(t)}>
                      Split
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => onToBacklog(t)}>
                      To backlog
                    </Button>
                  </li>
                ))}
              </ul>
            </Popover>
          )}
          <Button variant="ghost" size="sm" onClick={onDismiss}>
            Dismiss
          </Button>
        </div>
      </div>
      {wrapUp && needLook === 0 && (
        <div className="text-muted-foreground">
          Unfinished tasks moved into sprint {wrapUp.current.number} after the {boundary}.
        </div>
      )}
      {needLook > 0 && (
        <ul className="flex flex-col gap-1.5" aria-label="Needs a look">
          {rows.map((row) => {
            if (row.kind === "epics-past-end") {
              return <PastEndRow key={rowKey(row)} epics={row.epics} editable={editable} actions={actions} />;
            }
            if (row.kind === "epics-no-tasks") {
              return <NoTasksRow key={rowKey(row)} epics={row.epics} editable={editable} actions={actions} />;
            }
            return (
              <TaskRow
                key={rowKey(row)}
                row={row}
                nowMs={view.nowMs}
                editable={editable}
                actions={actions}
                onSplit={onSplit}
                onToBacklog={onToBacklog}
              />
            );
          })}
          {closed.length > 0 && <AutoClosedRow tasks={closed} editable={editable} actions={actions} />}
        </ul>
      )}
    </div>
  );
}
