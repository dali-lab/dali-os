import { formatDateShort } from "~/lib/display";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { useEffect, useMemo, useState } from "react";
import { personOption } from "~/components/ui/PersonPicker";
import { Link, useRevalidator } from "react-router";
import { Mail } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { Select } from "~/components/ui/floating";
import { useToast } from "~/components/ui/toast";
import { boardPolicy } from "~/projects/lib/board-policy";
import { TASK_STATUSES, type TaskStatus } from "~/projects/lib/task-board";
import { useProgress } from "~/projects/progress/context";
import { useSidePanel } from "~/projects/progress/hooks";
import { useSavedDraft, useSave } from "~/projects/progress/panels/autosave";
import { CommentThread, PanelRow, PanelSection } from "~/projects/progress/panels/fields";
import type { SidePanelBodyProps } from "~/projects/progress/panels/props";
import { useMoveTaskStatus } from "~/projects/progress/task-client";
import { classYearLabel, daysSince, type AlumHistory } from "~/alumni/lib/outreach-model";
import { postOutreachAction } from "~/alumni/lib/outreach-client";
import { ROSTER_STAGE_LABELS } from "~/alumni/lib/roster-stage";
import { ComposeDialog } from "./ComposeDialog";
import { useOutreach } from "./outreach-context";
import { ArchivedTag } from "~/projects/progress/ArchivedTag";
import { StatusDot, StatusText } from "~/projects/progress/PropertyChip";

const POLICY = boardPolicy("AlumniOutreach");
const STATUS_OPTIONS = TASK_STATUSES.filter((s) => !POLICY.rejectedStatuses.includes(s)).map((value) => ({
  value,
  label: POLICY.statusLabels[value],
  icon: <StatusDot status={value} />,
}));
const NO_OWNER = "";

export function AlumPanel({ id }: SidePanelBodyProps) {
  const { tasks } = useProgress();
  const task = tasks.find((t) => t.id === id);
  if (!task) return <p className="text-sm text-muted-foreground">This card is not on the board.</p>;
  return <AlumPanelBody id={id} />;
}

type History = Pick<AlumHistory, "statusChanges" | "others">;

function AlumPanelBody({ id }: { id: string }) {
  const timeZone = useUserTimeZone();
  const { tasks, data, canEdit } = useProgress();
  const { initiatives, alumni } = useOutreach();
  const task = tasks.find((t) => t.id === id)!;
  const save = useSave();
  const toast = useToast();
  const { revalidate } = useRevalidator();
  const moveStatus = useMoveTaskStatus();
  const { openTask } = useSidePanel();
  const [composing, setComposing] = useState(false);
  const [history, setHistory] = useState<History | null>(null);
  const [status, saveStatus] = useSavedDraft<TaskStatus>(task.status);
  const [owner, saveOwner] = useSavedDraft(task.assignees[0]?.id ?? NO_OWNER);

  const alum = task.outreach?.alumId ? (alumni.get(task.outreach.alumId) ?? null) : null;
  const initiative = initiatives.find((i) => i.id === task.epicId) ?? null;
  const role = initiative?.roles.find((r) => r.id === task.storyId) ?? null;
  const days = daysSince(task.outreach?.lastContactedAt, data.todayMs);
  const ownerOptions = useMemo(
    () => [{ value: NO_OWNER, label: "Unassigned" }, ...data.members.map(personOption)],
    [data.members],
  );
  const activityKey = `${task.activityAt}:${task.status}`;

  useEffect(() => {
    let live = true;
    postOutreachAction<History>({ intent: "history", taskId: id })
      .then((h) => live && setHistory(h))
      .catch(() => live && setHistory({ statusChanges: [], others: [] }));
    return () => {
      live = false;
    };
  }, [id, activityKey]);

  const dateLabel = (iso: string) => formatDateShort(iso, timeZone);

  return (
    <div className="flex min-w-0 flex-col gap-4" data-panel-body="alum">
      <div className="flex flex-col gap-1">
        {initiative && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="min-w-0 truncate">
              {initiative.title}
              {role && <> › {role.title}</>}
            </span>
            {(initiative.archived || role?.archived) && <ArchivedTag />}
          </p>
        )}
        <p className="text-xs font-semibold text-muted-foreground">Alum</p>
        <h3 className="text-lg font-semibold text-foreground">
          {alum?.name ?? task.title}
          {alum?.classYear && <span className="ml-2 text-sm font-normal text-muted-foreground">{classYearLabel(alum.classYear)}</span>}
        </h3>
      </div>

      <div className="flex flex-col gap-2">
        <PanelRow label="Status">
          <Select
            ariaLabel="Status"
            value={status}
            options={STATUS_OPTIONS}
            triggerIcon={<StatusDot status={status} />}
            disabled={!canEdit}
            onChange={(next) =>
              saveStatus(next, async () => {
                try {
                  await moveStatus(task, { status: next }, { onUndone: revalidate });
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "Could not change the status.");
                  return false;
                }
                await revalidate();
                return true;
              })
            }
          />
        </PanelRow>
        <PanelRow label="Owner">
          <Select
            ariaLabel="Owner"
            value={owner}
            options={ownerOptions}
            disabled={!canEdit}
            onChange={(next) => saveOwner(next, () => save(`/api/tasks/${id}`, "PATCH", { assigneeIds: next ? [next] : [] }))}
          />
        </PanelRow>
        <PanelRow label="DALI OS">
          <div className="flex flex-wrap items-center gap-2">
            {alum && <Pill>{ROSTER_STAGE_LABELS[alum.stage]}</Pill>}
            {alum && (
              <Link
                to={`?tab=roster&q=${encodeURIComponent(alum.name)}`}
                className="text-sm text-muted-foreground underline hover:text-foreground"
              >
                Open in roster
              </Link>
            )}
          </div>
        </PanelRow>
        <PanelRow label="Last email">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-foreground">
              {days === null ? "Not emailed yet" : days === 0 ? "Today" : `${days} days ago`}
            </span>
            {canEdit && (
              <Button variant="secondary" size="sm" onClick={() => setComposing(true)}>
                <Mail className="size-icon-sm" aria-hidden />
                Send follow-up
              </Button>
            )}
          </div>
        </PanelRow>
      </div>

      {role?.checklist && role.checklist.length > 0 && (
        <PanelSection title="Role checklist">
          <ul className="flex flex-col gap-1 text-sm">
            {role.checklist.map((item, i) => (
              <li key={`${i}-${item.text}`} className="flex items-start gap-2">
                <span aria-hidden className="mt-0.5 text-muted-foreground">{item.done ? "✓" : "○"}</span>
                <span className={item.done ? "text-muted-foreground line-through" : "text-foreground"}>{item.text}</span>
              </li>
            ))}
          </ul>
        </PanelSection>
      )}

      <PanelSection title="Other initiatives">
        {history && history.others.length === 0 && <p className="text-sm text-muted-foreground">No other cards for this alum.</p>}
        <ul className="flex flex-col gap-1.5">
          {history?.others.map((o) => (
            <li key={o.id} className="flex items-center justify-between gap-2 text-sm">
              <button type="button" className="min-w-0 truncate text-left text-foreground hover:underline" onClick={() => !o.archived && openTask(o.id)}>
                {[o.initiative, o.role].filter(Boolean).join(" · ") || "Initiative"}
              </button>
              <StatusText status={o.status} label={`${POLICY.statusLabels[o.status]}${o.archived ? " · archived" : ""}`} />
            </li>
          ))}
        </ul>
      </PanelSection>

      <PanelSection title="Activity">
        {history && history.statusChanges.length > 0 && (
          <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
            {history.statusChanges.map((c) => (
              <li key={`${c.at}-${c.to}`}>
                {POLICY.statusLabels[c.from]} to {POLICY.statusLabels[c.to]} on {dateLabel(c.at)}
              </li>
            ))}
          </ul>
        )}
        <CommentThread url={`/api/tasks/${id}/comments`} canPost={canEdit} />
      </PanelSection>

      {composing && (
        <ComposeDialog
          cards={[{ taskId: id, alumId: task.outreach?.alumId ?? null }]}
          onClose={() => setComposing(false)}
        />
      )}
    </div>
  );
}
