import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { useRevalidator } from "react-router";
import { FormField } from "~/components/ui/FormField";
import { IconButton } from "~/components/ui/IconButton";
import { Pill } from "~/components/ui/Pill";
import { ProgressBar } from "~/components/ui/ProgressBar";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import { boardPolicy } from "~/projects/lib/board-policy";
import type { TaskStatus } from "~/projects/lib/task-board";
import { useProgress } from "../context";
import { useListMode, useShowLooseTasks, useSidePanel } from "../hooks";
import { PRIORITY_LABELS } from "../panels/model";
import { flattenSprints } from "../sprints";
import { createEpic, createStory } from "../timeline/actions";
import type { ProgressTask } from "../types";
import { NO_OWNER, buildPlanRows, type PlanCounts, type PlanOwner } from "./plan-model";
import { STATUS_TONES, TD, TH } from "./table-styles";

const COLUMNS = ["Epic or story", "Priority", "Status", "Sprints", "Tasks done", "Owner"] as const;
const DASH = <span className="text-muted-foreground">—</span>;
const ROW = "border-b border-border last:border-b-0";
const LINK =
  "block max-w-[28rem] truncate text-left text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-focus";
const ADD =
  "flex items-center gap-1.5 rounded-os-item px-1 py-0.5 text-xs text-os-grey hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-focus";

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

function InlineName({ label, cta, onSubmit, indent }: { label: string; cta: string; onSubmit: (name: string) => Promise<boolean>; indent?: boolean }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    const value = name.trim();
    if (!value || busy) return;
    setBusy(true);
    const ok = await onSubmit(value);
    setBusy(false);
    if (ok) {
      setName("");
      setOpen(false);
    }
  }

  return (
    <tr className={ROW}>
      <td colSpan={COLUMNS.length} className={cn(TD, "py-1.5", indent && "pl-10 first:pl-10")}>
        {open ? (
          <div className="os-form max-w-sm">
            <FormField
              label={label}
              labelHidden
              value={name}
              onChange={setName}
              autoFocus
              disabled={busy}
              onBlur={() => {
                if (!name.trim()) setOpen(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void submit();
                } else if (e.key === "Escape") {
                  setOpen(false);
                  setName("");
                }
              }}
            />
          </div>
        ) : (
          <button type="button" className={ADD} onClick={() => setOpen(true)}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            {cta}
          </button>
        )}
      </td>
    </tr>
  );
}

function Cells({ children }: { children: ReactNode[] }) {
  return (
    <>
      {children.map((c, i) => (
        <td key={i} className={TD}>
          {c}
        </td>
      ))}
    </>
  );
}

export function PlanList({ tasks, filtered }: { tasks: ProgressTask[]; filtered: boolean }) {
  const { data, options, boardKind, projectId, canEdit } = useProgress();
  const { openEpic, openStory } = useSidePanel();
  const { collapsedEpics, setEpicCollapsed } = useListMode();
  const showLoose = useShowLooseTasks();
  const revalidator = useRevalidator();
  const toast = useToast();
  const statusLabels = boardPolicy(boardKind).statusLabels;
  const sprints = useMemo(() => flattenSprints(data.terms), [data.terms]);
  const rows = useMemo(
    () =>
      buildPlanRows({
        epics: options.epics,
        stories: options.stories,
        tasks,
        rollups: data.rollups,
        sprints,
        collapsed: collapsedEpics,
        filtered,
      }),
    [options.epics, options.stories, tasks, data.rollups, sprints, collapsedEpics, filtered],
  );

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
    <div data-view="list" data-list-mode="plan" className="min-w-0">
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-border">
                {COLUMNS.map((c) => (
                  <th key={c} scope="col" className={TH}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((epic) => (
                <PlanEpicRows
                  key={epic.id}
                  epic={epic}
                  canEdit={canEdit}
                  statusLabels={statusLabels}
                  onToggle={() => setEpicCollapsed(epic.id, !epic.collapsed)}
                  onOpenEpic={() => openEpic(epic.id)}
                  onOpenStory={openStory}
                  onShowLoose={() => showLoose(epic.id)}
                  onAddStory={(title) => save(createStory(epic.id, title))}
                />
              ))}
              {canEdit && (
                <InlineName label="Epic name" cta="New epic" onSubmit={(title) => save(createEpic(projectId, title))} />
              )}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && (
          <div data-testid="plan-empty">
            <EmptyState art="columns" title="No epics yet">
              Epics and their stories show up here.
            </EmptyState>
          </div>
        )}
      </div>
    </div>
  );
}

function PlanEpicRows({
  epic,
  canEdit,
  statusLabels,
  onToggle,
  onOpenEpic,
  onOpenStory,
  onShowLoose,
  onAddStory,
}: {
  epic: ReturnType<typeof buildPlanRows>[number];
  canEdit: boolean;
  statusLabels: Record<TaskStatus, string>;
  onToggle: () => void;
  onOpenEpic: () => void;
  onOpenStory: (id: string) => void;
  onShowLoose: () => void;
  onAddStory: (title: string) => Promise<boolean>;
}) {
  return (
    <>
      <tr data-row="epic" data-epic-id={epic.id} className={cn(ROW, "bg-os-well/40")}>
        <td className={cn(TD, "min-w-[16rem]")}>
          <span className="flex items-center gap-1">
            <IconButton
              label={epic.collapsed ? `Expand ${epic.title}` : `Collapse ${epic.title}`}
              icon={epic.collapsed ? ChevronRight : ChevronDown}
              aria-expanded={!epic.collapsed}
              onClick={onToggle}
              className="p-0.5"
            />
            <button type="button" onClick={onOpenEpic} className={cn(LINK, "font-semibold")}>
              {epic.title}
            </button>
          </span>
        </td>
        <Cells>
          {[
            null,
            <StatusCell key="s" status={epic.status} labels={statusLabels} />,
            <span key="sp" className="whitespace-nowrap tabular-nums">{epic.sprints ?? DASH}</span>,
            <DoneCell key="d" counts={epic.tasks} />,
            null,
          ]}
        </Cells>
      </tr>
      {!epic.collapsed && (
        <>
          {epic.stories.map((s) => (
            <tr key={s.id} data-row="story" data-story-id={s.id} className={cn(ROW, "hover:bg-muted/40")}>
              <td className={cn(TD, "pl-10 first:pl-10")}>
                <button type="button" onClick={() => onOpenStory(s.id)} className={LINK}>
                  {s.title}
                </button>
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
          {epic.loose.total > 0 && (
            <tr data-row="loose" className={ROW}>
              <td className={cn(TD, "pl-10 first:pl-10")}>
                <button type="button" onClick={onShowLoose} className={cn(LINK, "text-muted-foreground")}>
                  Not in a story · {epic.loose.total} {epic.loose.total === 1 ? "task" : "tasks"}
                </button>
              </td>
              <Cells>{[null, null, null, <DoneCell key="d" counts={epic.loose} />, null]}</Cells>
            </tr>
          )}
          {canEdit && <InlineName label={`Story name in ${epic.title}`} cta="Add story" indent onSubmit={onAddStory} />}
        </>
      )}
    </>
  );
}
