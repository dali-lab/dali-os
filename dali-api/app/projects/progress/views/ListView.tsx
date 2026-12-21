import { boardPolicy } from "~/projects/lib/board-policy";
import { OutreachBulkBar } from "~/alumni/components/outreach/OutreachBulkBar";
import { useOutreachOptional } from "~/alumni/components/outreach/outreach-context";
import { alumNameOf, classYearLabel, daysSince } from "~/alumni/lib/outreach-model";
import { useMemo, useState, type ReactNode } from "react";
import { useRevalidator } from "react-router";
import { Avatar } from "~/components/ui/Avatar";
import { Checkbox } from "~/components/ui/Checkbox";
import { useRowSelection } from "~/hooks/useRowSelection";
import { Pill } from "~/components/ui/Pill";
import { SortableTh } from "~/components/ui/SortableTh";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import { type TaskStatus } from "~/projects/lib/task-board";
import type { DependencyNode } from "~/projects/lib/blocked";
import { useProgress } from "../context";
import { flattenSprints, formatDay, type FlatSprint } from "../sprints";
import { useDueFilter } from "../hooks";
import { useRegisterTaskOrder } from "../task-order";
import { LIST_COLUMN_LABELS, type ListColumn } from "../state";
import type { ProgressTask } from "../types";
import { BulkBar } from "../list/BulkBar";
import { postBulk, type BulkRequest } from "../list/bulk-client";
import {
  defaultListSort,
  buildListLookups,
  deadlineTone,
  nextListSort,
  scopeListTasks,
  sortListTasks,
  visibleListColumns,
  type ListLookups,
  type ListSort,
} from "../list/list-model";
import type { ListViewProps } from "./props";
import { STATUS_TONES, TD, TH } from "../list/table-styles";
import { carryLabel } from "../board/model";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { ArchivedTag } from "../ArchivedTag";
import { BlockedMark } from "../BlockedMark";
import { useBlockers } from "../dependencies";
import { useAttention } from "../attention";
import { AttentionChip } from "../AttentionChip";

function ParentName({ id, names, archived, dash }: {
  id: string | null;
  names: Map<string, string>;
  archived: Set<string>;
  dash: ReactNode;
}) {
  const name = id ? names.get(id) : undefined;
  if (!id || !name) return <>{dash}</>;
  return (
    <span className="flex max-w-[14rem] items-center gap-1.5">
      <span className="min-w-0 truncate">{name}</span>
      {archived.has(id) && <ArchivedTag />}
    </span>
  );
}

function Cell({ task, column, blockers, lookups, sprints, todayMs, memberPhotos, statusLabels, alumName, classYear, onOpen }: {
  task: ProgressTask;
  column: ListColumn;
  blockers: DependencyNode[];
  lookups: ListLookups;
  sprints: readonly FlatSprint[];
  todayMs: number;
  memberPhotos: Map<string, string | null>;
  statusLabels: Record<TaskStatus, string>;
  alumName: string;
  classYear: string;
  onOpen: () => void;
}) {
  const dash = <span className="text-muted-foreground">—</span>;
  switch (column) {
    case "story":
      return <ParentName id={task.storyId} names={lookups.stories} archived={lookups.archivedStories} dash={dash} />;
    case "epic":
      return <ParentName id={task.epicId} names={lookups.epics} archived={lookups.archivedEpics} dash={dash} />;
    case "offering":
      return task.offeringId ? <span className="block max-w-[14rem] truncate">{lookups.offerings.get(task.offeringId) ?? dash}</span> : dash;
    case "status":
      return (
        <Pill size="sm" dot={STATUS_TONES[task.status]}>
          {statusLabels[task.status]}
        </Pill>
      );
    case "sprint": {
      const n = task.sprintStartsOn !== null ? lookups.sprintNumbers.get(task.sprintStartsOn) : undefined;
      return n !== undefined ? <span className="whitespace-nowrap">Sprint {n}</span> : dash;
    }
    case "deadline": {
      if (!task.dueAt) return dash;
      const tone = deadlineTone(task, todayMs);
      return (
        <span
          data-tone={tone ?? undefined}
          className={cn("whitespace-nowrap tabular-nums", tone === "overdue" && "text-destructive", tone === "soon" && "text-os-amber")}
        >
          {formatDay(new Date(task.dueAt).getTime())}
        </span>
      );
    }
    case "owner": {
      const first = task.assignees[0];
      if (!first) return dash;
      return (
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <Avatar name={first.name} photoUrl={memberPhotos.get(first.id) ?? null} size="xs" />
          <span className="max-w-[10rem] truncate">{first.name}</span>
          {task.assignees.length > 1 && <span className="text-xs text-muted-foreground">+{task.assignees.length - 1}</span>}
        </span>
      );
    }
    case "alum":
      return (
        <button
          type="button"
          onClick={onOpen}
          className="block max-w-[20rem] truncate text-left font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-focus"
        >
          {alumName}
          {classYear && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{classYear}</span>}
        </button>
      );
    case "initiative":
      return <ParentName id={task.epicId} names={lookups.epics} archived={lookups.archivedEpics} dash={dash} />;
    case "role":
      return <ParentName id={task.storyId} names={lookups.stories} archived={lookups.archivedStories} dash={dash} />;
    case "lastEmail": {
      const days = daysSince(task.outreach?.lastContactedAt, todayMs);
      if (days === null) return dash;
      return <span className="whitespace-nowrap tabular-nums">{days === 0 ? "Today" : `${days}d ago`}</span>;
    }
    case "blockedBy":
      return blockers.length > 0 ? <span className="block max-w-[16rem] truncate">{blockers.map((b) => b.title).join(", ")}</span> : dash;
    case "moved": {
      const carry = carryLabel(task, task.sprintStartsOn, sprints);
      return carry ? <Pill size="xs">{carry.label}</Pill> : null;
    }
    default:
      return dash;
  }
}

export function ListView({ tasks, allTasks, sprint, display, openTask }: ListViewProps) {
  const { data, options, boardKind, projectId, canEdit } = useProgress();
  const toast = useToast();
  const revalidator = useRevalidator();
  const outreach = useOutreachOptional();
  const isOutreach = boardKind === "AlumniOutreach";
  const statusLabels = boardPolicy(boardKind).statusLabels;
  const blockersFor = useBlockers();
  const attention = useAttention();
  const [sort, setSort] = useState<ListSort>(() => defaultListSort(boardKind));
  const [busy, setBusy] = useState(false);

  const sprints = useMemo(() => flattenSprints(data.terms), [data.terms]);
  const alumNames = useMemo(
    () => new Map([...(outreach?.alumni ?? new Map()).entries()].map(([id, r]) => [id, r.name] as [string, string])),
    [outreach?.alumni],
  );
  const lookups = useMemo(() => buildListLookups(options, sprints, alumNames), [options, sprints, alumNames]);
  const memberPhotos = useMemo(() => new Map(data.members.map((m) => [m.id, m.photoUrl])), [data.members]);
  const columns = visibleListColumns(boardKind, display);
  const { scope: scopeByDue } = useDueFilter();
  const sprintStart = sprint.all ? null : (sprint.selected?.startsOn ?? null);
  const rows = useMemo(
    () =>
      sortListTasks(
        scopeByDue(
          scopeListTasks(
            tasks,
            sprintStart,
            display.showDone,
            boardPolicy(boardKind).display.hiddenWhenOff,
          ),
        ),
        sort,
        lookups,
      ),
    [tasks, sprintStart, display.showDone, boardKind, sort, lookups, scopeByDue],
  );

  const boardHasTasks = allTasks.length > 0;
  const filtered = allTasks.some((t) => sprintStart === null || t.sprintStartsOn === sprintStart);
  const emptySprint = boardHasTasks && !filtered;
  const rowIds = useMemo(() => rows.map((r) => r.id), [rows]);
  useRegisterTaskOrder(rowIds);
  const { selected, selectedIds, allSelected, clear, replace, toggleAll, onRowChange } = useRowSelection(rowIds, { enabled: canEdit });

  async function apply(req: BulkRequest) {
    if (selectedIds.length === 0) return;
    setBusy(true);
    try {
      const res = await postBulk(projectId, selectedIds, req);
      if (res.failed > 0) {
        replace(res.results.filter((r) => !r.ok).map((r) => r.taskId));
        const first = res.results.find((r) => !r.ok)?.error;
        toast.error(`${res.failed} of ${res.results.length} tasks could not be updated${first ? `: ${first}` : "."}`);
      } else {
        clear();
      }
      revalidator.revalidate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update the tasks.");
    } finally {
      setBusy(false);
    }
  }

  const onSort = (key: ListSort["key"]) => setSort((cur) => nextListSort(cur, key));

  return (
    <div data-view="list" className="min-w-0">
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-border">
              {canEdit && (
                <th className={cn(TH, "w-10")}>
                  <Checkbox
                    tone="os"
                    aria-label="Select all tasks"
                    checked={allSelected}
                    disabled={rows.length === 0}
                    onChange={toggleAll}
                  />
                </th>
              )}
              {!isOutreach && <SortableTh className={TH} label="Task" sortKey="task" sort={sort} onSort={onSort} />}
              {columns.map((c) =>
                c === "blockedBy" ? (
                  <th key={c} scope="col" className={TH}>
                    {LIST_COLUMN_LABELS[c]}
                  </th>
                ) : (
                  <SortableTh key={c} className={TH} label={LIST_COLUMN_LABELS[c]} sortKey={c} sort={sort} onSort={onSort} />
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const isSelected = selected.has(t.id);
              const reason = attention?.reasons.get(t.id)?.[0];
              return (
                <tr
                  key={t.id}
                  data-selected={isSelected || undefined}
                  data-attention={reason || undefined}
                  className={cn(
                    "border-b border-border transition-colors duration-150 last:border-b-0 hover:bg-muted/40",
                    isSelected && "bg-os-accent/10",
                    reason && "[box-shadow:inset_0_0_0_1.5px_color-mix(in_srgb,var(--color-os-amber)_55%,transparent)]",
                  )}
                >
                  {canEdit && (
                    <td className={cn(TD, "w-10")}>
                      <Checkbox tone="os" aria-label={`Select ${isOutreach ? alumNameOf(t, outreach?.alumni ?? new Map()) : t.title}`} checked={isSelected} onChange={onRowChange(t.id)} />
                    </td>
                  )}
                  {!isOutreach && <td className={cn(TD, "min-w-[14rem]")}>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openTask(t.id)}
                        className="block max-w-[28rem] truncate text-left font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-focus"
                      >
                        {t.title}
                      </button>
                      <BlockedMark blockers={blockersFor(t.id)} />
                      {attention && reason && reason !== "carried" && (
                        <AttentionChip reason={reason} task={t} nowMs={attention.nowMs} />
                      )}
                    </div>
                  </td>}
                  {columns.map((c) => (
                    <td key={c} className={TD}>
                      <Cell
                        task={t}
                        column={c}
                        blockers={blockersFor(t.id)}
                        lookups={lookups}
                        sprints={sprints}
                        todayMs={data.todayMs}
                        memberPhotos={memberPhotos}
                        statusLabels={statusLabels}
                        alumName={isOutreach ? alumNameOf(t, outreach?.alumni ?? new Map()) : t.title}
                        classYear={classYearLabel(t.outreach?.alumId ? outreach?.alumni.get(t.outreach.alumId)?.classYear : null)}
                        onOpen={() => openTask(t.id)}
                      />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
        {rows.length === 0 && (
          <div data-testid="list-empty">
            {filtered ? (
              <EmptyState art="search" title={isOutreach ? "No alumni match" : "No tasks match"}>
                Try different filters.
              </EmptyState>
            ) : emptySprint ? (
              <EmptyState art="checkboxes" title={isOutreach ? "No alumni here" : "No tasks here"}>
                {isOutreach ? "Alumni for this view will show up here." : "Tasks for this sprint will show up here."}
              </EmptyState>
            ) : (
              <EmptyState art="checkboxes" title={isOutreach ? "No alumni yet" : "No tasks yet"}>
                {isOutreach ? "Alumni will show up here." : "Tasks will show up here once they are added."}
              </EmptyState>
            )}
          </div>
        )}
      </div>
      {canEdit && selectedIds.length > 0 && (
        isOutreach ? (
          <OutreachBulkBar count={selectedIds.length} busy={busy} taskIds={selectedIds} onApply={apply} onClear={clear} />
        ) : (
          <BulkBar count={selectedIds.length} busy={busy} onApply={apply} onClear={clear} />
        )
      )}
    </div>
  );
}
