import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { useRevalidator } from "react-router";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { Pill } from "~/components/ui/Pill";
import { ProgressBar } from "~/components/ui/ProgressBar";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import { boardPolicy } from "~/projects/lib/board-policy";
import type { DependencyNode } from "~/projects/lib/blocked";
import type { TaskStatus } from "~/projects/lib/task-board";
import { useProgress } from "../context";
import { ArchivedTag } from "../ArchivedTag";
import { BlockedMark } from "../BlockedMark";
import { useBlockers, useDependencyIndex } from "../dependencies";
import { useBoardFilters, useDisplayPrefs, useDueFilter, usePlanDisplay, useShowLooseTasks, useSidePanel } from "../hooks";
import { PLAN_COLUMNS, PLAN_COLUMN_LABELS, type PlanColumn } from "../state";
import { PRIORITY_LABELS } from "../panels/model";
import { flattenSprints } from "../sprints";
import { NameField } from "../timeline/NameField";
import { NewStoryRow } from "../timeline/NewStoryRow";
import { storyTargetEpic, useCreateRequest } from "../timeline/planning";
import { createEpic, createStory, setArchived, type PlanKind } from "../timeline/actions";
import type { ProgressTask } from "../types";
import { NO_OWNER, buildPlanRows, filterPlanRowsByDependencies, type PlanCounts, type PlanEpicRow, type PlanOwner } from "./plan-model";
import { STATUS_TONES, TD, TH } from "./table-styles";

const TITLE_COLUMN = "Epic or story";
const ColumnsContext = createContext<Record<PlanColumn, boolean>>({ priority: true, status: true, sprints: true, done: true, owner: true });

function shownColumns(visible: Record<PlanColumn, boolean>): PlanColumn[] {
  return PLAN_COLUMNS.filter((c) => visible[c]);
}
const DASH = <span className="text-muted-foreground">—</span>;
const ROW = "border-b border-border last:border-b-0";
const LINK =
  "block max-w-[28rem] truncate text-left text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-focus";
const ADD =
  "flex items-center gap-1.5 rounded-os-item px-1 py-0.5 text-xs text-os-grey hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-focus";

function useColSpan(): number {
  return 1 + shownColumns(useContext(ColumnsContext)).length;
}

function StatusCell({ status, labels }: { status: TaskStatus | null; labels: Record<TaskStatus, string> }) {
  if (!status) return DASH;
  return (
    <Pill size="sm" dot={STATUS_TONES[status]}>
      {labels[status]}
    </Pill>
  );
}

function DoneCell({ counts }: { counts: PlanCounts }) {
  if (counts.total === 0) return DASH;
  return (
    <span className="flex items-center gap-2 whitespace-nowrap">
      <ProgressBar pct={(counts.done / counts.total) * 100} tone="success" className="w-16" />
      <span className="tabular-nums text-xs text-muted-foreground">
        {counts.done}/{counts.total}
      </span>
    </span>
  );
}

function OwnerCell({ owner }: { owner: PlanOwner }) {
  if (!owner) return <span className="text-muted-foreground">{NO_OWNER}</span>;
  return (
    <span
      data-derived={owner.derived || undefined}
      className={cn("block max-w-[14rem] truncate", owner.derived ? "text-muted-foreground" : "text-foreground")}
    >
      {owner.label}
    </span>
  );
}

function AddRow({
  label,
  cta,
  open,
  onOpenChange,
  onSubmit,
  indent,
}: {
  label: string;
  cta: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (name: string) => Promise<boolean>;
  indent?: boolean;
}) {
  const colSpan = useColSpan();
  return (
    <tr className={ROW}>
      <td colSpan={colSpan} className={cn(TD, "py-1.5", indent && "pl-10 first:pl-10")}>
        {open ? (
          <div className="flex max-w-sm">
            <NameField
              label={label}
              placeholder={label}
              onSubmit={async (name) => {
                const ok = await onSubmit(name);
                if (ok) onOpenChange(false);
                return ok;
              }}
              onClose={() => onOpenChange(false)}
            />
          </div>
        ) : (
          <button type="button" className={ADD} onClick={() => onOpenChange(true)}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            {cta}
          </button>
        )}
      </td>
    </tr>
  );
}

function TitleCell({
  title,
  archived,
  canEdit,
  onOpen,
  onRestore,
  className,
  blockers = [],
}: {
  title: string;
  archived: boolean;
  canEdit: boolean;
  onOpen: () => void;
  onRestore: () => void;
  className?: string;
  blockers?: DependencyNode[];
}) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <button
        type="button"
        onClick={onOpen}
        className={cn(LINK, className, archived && "text-muted-foreground")}
      >
        {title}
      </button>
      {archived && <ArchivedTag />}
      {blockers.length > 0 && <BlockedMark blockers={blockers} />}
      {archived && canEdit && (
        <Button variant="ghost" size="xs" onClick={onRestore} aria-label={`Restore ${title}`}>
          Restore
        </Button>
      )}
    </span>
  );
}

function Cells({ children }: { children: ReactNode[] }) {
  const columns = useContext(ColumnsContext);
  return (
    <>
      {children.map((c, i) =>
        columns[PLAN_COLUMNS[i]!] ? (
          <td key={i} className={TD}>
            {c}
          </td>
        ) : null,
      )}
    </>
  );
}

export function PlanList({ tasks, filtered, hiddenEpicIds }: { tasks: ProgressTask[]; filtered: boolean; hiddenEpicIds?: ReadonlySet<string> }) {
  const { data, options, boardKind, projectId, canEdit, tasks: allTasks } = useProgress();
  const { panel, openEpic, openStory } = useSidePanel();
  const { collapsedEpics, setEpicCollapsed, showArchived } = usePlanDisplay();
  const { filters, clear: clearFilters } = useBoardFilters();
  const dependencyIndex = useDependencyIndex();
  const { prefs } = useDisplayPrefs();
  const columns = prefs.planColumns;
  const { scope: scopeByDue } = useDueFilter();
  const showLoose = useShowLooseTasks();
  const revalidator = useRevalidator();
  const toast = useToast();
  const [addingEpic, setAddingEpic] = useState(false);
  const [storyEpicId, setStoryEpicId] = useState<string | null>(null);
  const [pickingStory, setPickingStory] = useState(false);
  const [request, clearRequest] = useCreateRequest(projectId);
  const statusLabels = boardPolicy(boardKind).statusLabels;
  const sprints = useMemo(() => flattenSprints(data.terms), [data.terms]);
  const scoped = useMemo(() => scopeByDue(tasks), [scopeByDue, tasks]);
  const planned = useMemo(
    () =>
      buildPlanRows({
        epics: hiddenEpicIds ? options.epics.filter((e) => !hiddenEpicIds.has(e.id)) : options.epics,
        stories: options.stories,
        tasks: scoped,
        rollups: data.rollups,
        sprints,
        collapsed: collapsedEpics,
        filtered,
        showArchived,
      }),
    [options.epics, hiddenEpicIds, options.stories, scoped, data.rollups, sprints, collapsedEpics, filtered, showArchived],
  );
  const rows = useMemo(
    () => filterPlanRowsByDependencies(planned, filters.dependencies, dependencyIndex),
    [planned, filters.dependencies, dependencyIndex],
  );
  const isFiltered = filtered || filters.dependencies !== null;

  const answer = useRef<(kind: "epic" | "story") => void>(() => {});
  answer.current = (kind) => {
    clearRequest();
    if (!canEdit) return;
    const live = options.epics.filter((e) => !e.archived);
    if (kind === "story" && live.length > 0) {
      const target = storyTargetEpic(
        panel,
        live.map((e) => ({ id: e.id, children: options.stories.filter((s) => s.epicId === e.id) })),
        allTasks,
      );
      if (target) {
        setPickingStory(false);
        setEpicCollapsed(target, false);
        setStoryEpicId(target);
      } else setPickingStory(true);
    } else setAddingEpic(true);
  };
  const requestNonce = request?.nonce;
  const requestKind = request?.kind;
  useEffect(() => {
    if (requestNonce === undefined || !requestKind) return;
    answer.current(requestKind);
  }, [requestNonce, requestKind]);

  async function save(action: Promise<void>): Promise<boolean> {
    try {
      await action;
      revalidator.revalidate();
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save.");
      return false;
    }
  }

  return (
    <ColumnsContext.Provider value={columns}>
    <div data-view="outline" className="min-w-0">
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className={TH}>
                  {TITLE_COLUMN}
                </th>
                {shownColumns(columns).map((c) => (
                  <th key={c} scope="col" className={TH}>
                    {PLAN_COLUMN_LABELS[c]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pickingStory && (
                <tr data-pick-story className={ROW}>
                  <td colSpan={1 + shownColumns(columns).length} className={cn(TD, "py-1.5")}>
                    <div className="flex max-w-xl">
                      <NewStoryRow
                        epics={rows.filter((r) => !r.archived).map((r) => ({ id: r.id, title: r.title }))}
                        onCreate={async (epicId, title) => {
                          const ok = await save(createStory(epicId, title));
                          if (ok) {
                            setEpicCollapsed(epicId, false);
                            setPickingStory(false);
                          }
                          return ok;
                        }}
                        onClose={() => setPickingStory(false)}
                      />
                    </div>
                  </td>
                </tr>
              )}
              {rows.map((epic) => (
                <PlanEpicRows
                  key={epic.id}
                  epic={epic}
                  addingStory={storyEpicId === epic.id}
                  onAddingStory={(open) => setStoryEpicId(open ? epic.id : null)}
                  canEdit={canEdit}
                  statusLabels={statusLabels}
                  onToggle={() => setEpicCollapsed(epic.id, !epic.collapsed)}
                  onOpenEpic={() => openEpic(epic.id)}
                  onOpenStory={openStory}
                  onShowLoose={() => showLoose(epic.id)}
                  onAddStory={(title) => save(createStory(epic.id, title))}
                  onRestore={(kind, id) => void save(setArchived(kind, id, false))}
                />
              ))}
              {canEdit && (
                <AddRow
                  label="Epic name"
                  cta="New epic"
                  open={addingEpic}
                  onOpenChange={setAddingEpic}
                  onSubmit={(title) => save(createEpic(projectId, title))}
                />
              )}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && (
          <div data-testid="plan-empty">
            {isFiltered ? (
              <EmptyState
                art="search"
                title="No epics match"
                actions={
                  <Button variant="secondary" size="sm" onClick={clearFilters}>
                    Clear filters
                  </Button>
                }
              >
                Epics show up here when their stories or tasks match the filters.
              </EmptyState>
            ) : (
              <EmptyState
                art="columns"
                title="No epics yet"
                actions={
                  canEdit && !addingEpic ? (
                    <Button variant="secondary" size="sm" onClick={() => setAddingEpic(true)}>
                      <Plus className="h-3.5 w-3.5" aria-hidden />
                      New epic
                    </Button>
                  ) : undefined
                }
              >
                Epics and their stories show up here.
              </EmptyState>
            )}
          </div>
        )}
      </div>
    </div>
    </ColumnsContext.Provider>
  );
}

function PlanEpicRows({
  epic,
  addingStory,
  onAddingStory,
  canEdit,
  statusLabels,
  onToggle,
  onOpenEpic,
  onOpenStory,
  onShowLoose,
  onAddStory,
  onRestore,
}: {
  epic: PlanEpicRow;
  addingStory: boolean;
  onAddingStory: (open: boolean) => void;
  canEdit: boolean;
  statusLabels: Record<TaskStatus, string>;
  onToggle: () => void;
  onOpenEpic: () => void;
  onOpenStory: (id: string) => void;
  onShowLoose: () => void;
  onAddStory: (title: string) => Promise<boolean>;
  onRestore: (kind: PlanKind, id: string) => void;
}) {
  const blockersFor = useBlockers();
  return (
    <>
      <tr data-row="epic" data-epic-id={epic.id} data-archived={epic.archived || undefined} className={cn(ROW, "bg-os-well/40")}>
        <td className={cn(TD, "min-w-[16rem]")}>
          <span className="flex items-center gap-1">
            <IconButton
              label={epic.collapsed ? `Expand ${epic.title}` : `Collapse ${epic.title}`}
              icon={epic.collapsed ? ChevronRight : ChevronDown}
              aria-expanded={!epic.collapsed}
              onClick={onToggle}
              className="p-0.5"
            />
            <TitleCell
              title={epic.title}
              archived={epic.archived}
              canEdit={canEdit}
              onOpen={onOpenEpic}
              onRestore={() => onRestore("epic", epic.id)}
              blockers={blockersFor(epic.id)}
              className="font-semibold"
            />
          </span>
        </td>
        <Cells>
          {[
            null,
            <StatusCell key="s" status={epic.status} labels={statusLabels} />,
            <span key="sp" className="whitespace-nowrap tabular-nums">{epic.sprints ?? DASH}</span>,
            <DoneCell key="d" counts={epic.tasks} />,
            <OwnerCell key="o" owner={epic.owner} />,
          ]}
        </Cells>
      </tr>
      {!epic.collapsed && (
        <>
          {epic.stories.map((s) => (
            <tr
              key={s.id}
              data-row="story"
              data-story-id={s.id}
              data-archived={s.archived || undefined}
              className={cn(ROW, "hover:bg-muted/40")}
            >
              <td className={cn(TD, "pl-10 first:pl-10")}>
                <TitleCell
                  title={s.title}
                  archived={s.archived}
                  canEdit={canEdit}
                  onOpen={() => onOpenStory(s.id)}
                  onRestore={() => onRestore("story", s.id)}
                  blockers={blockersFor(s.id)}
                />
              </td>
              <Cells>
                {[
                  s.priority ? PRIORITY_LABELS[s.priority] : DASH,
                  <StatusCell key="s" status={s.status} labels={statusLabels} />,
                  <span key="sp" className="whitespace-nowrap tabular-nums">{s.sprints ?? DASH}</span>,
                  <DoneCell key="d" counts={s.tasks} />,
                  <OwnerCell key="o" owner={s.owner} />,
                ]}
              </Cells>
            </tr>
          ))}
          {epic.loose.listed > 0 && (
            <tr data-row="loose" className={ROW}>
              <td className={cn(TD, "pl-10 first:pl-10")}>
                <button type="button" onClick={onShowLoose} className={cn(LINK, "text-muted-foreground")}>
                  Not in a story · {epic.loose.listed} {epic.loose.listed === 1 ? "task" : "tasks"}
                </button>
              </td>
              <Cells>{[null, null, null, <DoneCell key="d" counts={epic.loose} />, null]}</Cells>
            </tr>
          )}
          {canEdit && !epic.archived && (
            <AddRow
              label={`Story name in ${epic.title}`}
              cta="Add story"
              indent
              open={addingStory}
              onOpenChange={onAddingStory}
              onSubmit={onAddStory}
            />
          )}
        </>
      )}
    </>
  );
}
