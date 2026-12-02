import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useRevalidator } from "react-router";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { BoardCardChip } from "~/components/board/BoardCard";
import { cn } from "~/lib/cn";
import { Button } from "~/components/ui/Button";
import { DateField } from "~/components/ui/DateField";
import { useDialog } from "~/components/ui/dialog";
import { Combobox, MultiSelect, Select } from "~/components/ui/floating";
import { boardBasePath } from "~/lib/task-href";
import { uploadFileToS3 } from "~/lib/upload-client";
import { summarizeFailures, uploadAll } from "~/lib/upload-batch";
import { DependencyLinks } from "~/projects/components/DependencyLinks";
import { TASK_STATUSES, TASK_STATUS_LABELS, type TaskStatus } from "~/projects/lib/task-board";
import { useToast } from "~/components/ui/toast";
import { useMoveTaskStatus } from "../task-client";
import { useProgress } from "../context";
import { DeadlinePicker, useDeadlineContext } from "../DeadlinePicker";
import { useSidePanel } from "../hooks";
import { NO_OFFERING, offeringPickerOptions } from "../offerings";
import { flattenSprints, formatRange, sprintCaption, sprintTitle } from "../sprints";
import { carryLabel } from "../board/model";
import { ParentChipLabel, StatusChipLabel } from "../PropertyChip";
import { dayOf, sendJson, toDayIso, useDraft, useSave } from "./autosave";
import { ChecklistField, CommentThread, PANEL_VALUE, PanelEyebrow, PanelRow, PanelSection, TextAreaField, TitleField } from "./fields";
import { parentIds, parentOptions, parentValue } from "./parent";
import type { TaskPanelProps } from "./props";

const NO_SPRINT = "none";
type OptionalField = "starts" | "blocked" | "domain" | "github" | "files";
const STATUS_OPTIONS = TASK_STATUSES.map((value) => ({ value, label: TASK_STATUS_LABELS[value] }));

export function TaskPanel({ id, onClose }: TaskPanelProps) {
  const { tasks } = useProgress();
  const task = tasks.find((t) => t.id === id);
  return task ? <TaskPanelBody key={task.id} id={task.id} onClose={onClose} /> : <MissingTask id={id} />;
}

function MissingTask({ id }: { id: string }) {
  const navigate = useNavigate();
  const [state, setState] = useState<"loading" | "missing">("loading");
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/tasks/${id}`, { credentials: "include" });
        const j = (await res.json().catch(() => ({}))) as { projectId?: string; projectKind?: string };
        if (!alive) return;
        if (res.ok && j.projectId) {
          const base = boardBasePath(j.projectId, j.projectKind);
          const standard = j.projectKind !== "CoreBoard" && j.projectKind !== "EducationBoard";
          navigate(`${base}?${standard ? "tab=progress&" : ""}side=task:${id}`, { replace: true });
          return;
        }
        setState("missing");
      } catch {
        if (alive) setState("missing");
      }
    })();
    return () => {
      alive = false;
    };
  }, [id, navigate]);
  return (
    <p className="text-sm text-muted-foreground">
      {state === "loading" ? "Opening the task's board." : "This task is not on this board."}
    </p>
  );
}

function TaskPanelBody({ id, onClose }: { id: string; onClose: () => void }) {
  const { tasks, options, data, canEdit, boardKind } = useProgress();
  const task = tasks.find((t) => t.id === id)!;
  const save = useSave();
  const toast = useToast();
  const { revalidate } = useRevalidator();
  const moveStatus = useMoveTaskStatus();
  const dialog = useDialog();
  const { openTask } = useSidePanel();
  const patch = (body: Record<string, unknown>) => save(`/api/tasks/${id}`, "PATCH", body);
  const [added, setAdded] = useState<OptionalField[]>([]);

  const sprints = useMemo(() => flattenSprints(data.terms), [data.terms]);
  const linkedOffering = (options.offerings ?? []).find((o) => o.id === task.offeringId) ?? null;
  const deadlineContext = useDeadlineContext(task.sprintStartsOn, linkedOffering);
  const hasOffering = boardKind === "EducationBoard";
  const hasParent = boardKind === "Standard";
  const hasDomain = boardKind !== "CoreBoard";

  const [status, setStatus] = useDraft<TaskStatus>(task.status);
  const [sprint, setSprint] = useDraft(task.sprintStartsOn === null ? NO_SPRINT : String(task.sprintStartsOn));
  const [assignees, setAssignees] = useDraft(task.assignees.map((a) => a.id));
  const [offering, setOffering] = useDraft(task.offeringId ?? NO_OFFERING);
  const [parent, setParent] = useDraft(parentValue({ storyId: task.storyId ?? "", epicId: task.epicId ?? "" }));
  const [blockedBy, setBlockedBy] = useDraft(task.dependsOn);
  const [domain, setDomain] = useDraft(task.domain?.id ?? "");

  const memberOptions = useMemo(
    () => options.members.map((m) => ({ value: m.id, label: m.name })),
    [options.members],
  );
  const memberPhotos = useMemo(() => new Map(data.members.map((m) => [m.id, m.photoUrl])), [data.members]);
  const sprintOptions = useMemo(
    () => [
      { value: NO_SPRINT, label: "No sprint" },
      ...sprints.map((s) => ({ value: String(s.startsOn), label: sprintCaption(s, data.currentSprintStart, data.todayMs) })),
    ],
    [sprints, data.currentSprintStart],
  );
  const blockOptions = useMemo(
    () => tasks.filter((t) => t.id !== id).map((t) => ({ value: t.id, label: t.title })),
    [tasks, id],
  );
  const blocks = tasks.filter((t) => t.dependsOn.includes(id));
  const blockedByLinks = tasks.filter((t) => task.dependsOn.includes(t.id));

  const sprintNumber = sprints.find((s) => s.startsOn === task.sprintStartsOn)?.number ?? null;
  const carry = carryLabel(task, sprintNumber);
  const selectedSprint = sprints.find((s) => String(s.startsOn) === sprint) ?? null;
  const storyTitle = options.stories.find((s) => s.id === task.storyId)?.title ?? null;
  const parentEpicId = options.stories.find((s) => s.id === task.storyId)?.epicId ?? task.epicId;
  const parentEpic = options.epics.find((e) => e.id === parentEpicId)?.title ?? null;
  const chosen = memberOptions.filter((m) => assignees.includes(m.value));
  const domainOn = hasDomain && options.domains.length > 0;
  const optional: { key: OptionalField; label: string; set: boolean; shown: boolean }[] = [
    { key: "starts", label: "Start date", set: !!task.startsAt, shown: true },
    { key: "blocked", label: "Blocked by", set: task.dependsOn.length > 0, shown: true },
    { key: "domain", label: "Domain", set: !!task.domain, shown: domainOn },
    { key: "github", label: "GitHub", set: task.githubIssueNumber !== null, shown: true },
    { key: "files", label: "Files", set: task.files.length > 0, shown: true },
  ];
  const visible = (key: OptionalField) => optional.some((o) => o.key === key && o.shown && (o.set || added.includes(key)));
  const addable = canEdit ? optional.filter((o) => o.shown && !o.set && !added.includes(o.key)) : [];

  return (
    <div className="flex min-w-0 flex-col gap-4" data-panel-body="task">
      <div className="flex flex-col gap-1.5">
        <PanelEyebrow tone="task">Task</PanelEyebrow>
        <TitleField value={task.title} disabled={!canEdit} onCommit={(title) => void patch({ title })} />
      </div>

      <div className="flex flex-col gap-0.5">
        <PanelRow label="Status">
          <Select
            ariaLabel="Status"
            value={status}
            options={STATUS_OPTIONS}
            disabled={!canEdit}
            buttonClassName={cn(PANEL_VALUE, "mx-0 bg-os-card hover:bg-os-well")}
            trigger={
              <>
                <StatusChipLabel status={status} />
                {canEdit && <ChevronDown className="h-3 w-3 text-os-grey" aria-hidden />}
              </>
            }
            onChange={(next) => {
              setStatus(next);
              moveStatus(task, { status: next }, { onUndone: revalidate })
                .then(revalidate)
                .catch((e) => toast.error(e instanceof Error ? e.message : "Could not change the status."));
            }}
          />
        </PanelRow>
        {sprints.length > 0 && (
          <PanelRow label="Sprint">
            <Select
              ariaLabel="Sprint"
              value={sprint}
              options={sprintOptions}
              disabled={!canEdit}
              buttonClassName={PANEL_VALUE}
              trigger={
                selectedSprint ? (
                  <span className="truncate">
                    {sprintTitle(selectedSprint)}{" "}
                    <span className="font-normal text-muted-foreground">
                      {formatRange(selectedSprint.startsOn, selectedSprint.endsOn)}
                    </span>
                  </span>
                ) : (
                  <span className="font-normal text-muted-foreground">No sprint</span>
                )
              }
              onChange={(next) => {
                setSprint(next);
                void patch({ sprintStartsOn: next === NO_SPRINT ? null : new Date(Number(next)).toISOString() });
              }}
            />
            {carry && (
              <span className="shrink-0 text-[11px] font-bold">
                <BoardCardChip tone={carry.heavy ? "bad" : "warn"} title="Moved from an earlier sprint">
                  {carry.label}
                </BoardCardChip>
              </span>
            )}
          </PanelRow>
        )}
        <PanelRow label="Deadline">
          <DeadlinePicker
            value={task.dueAt}
            context={deadlineContext}
            disabled={!canEdit}
            buttonClassName={cn(PANEL_VALUE, "border-0 bg-transparent")}
            onChange={(next) => void patch({ dueAt: next.dueAt, dueAtDefault: next.dueAtDefault })}
          />
        </PanelRow>
        <PanelRow label="Assignees">
          <div className="min-w-0 flex-1">
          <MultiSelect
            ariaLabel="Assignees"
            values={assignees}
            options={memberOptions}
            disabled={!canEdit}
            chips={false}
            placeholder="Unassigned"
            buttonClassName={PANEL_VALUE}
            renderTrigger={() =>
              chosen.length === 0 ? (
                <span className="font-normal text-muted-foreground">Unassigned</span>
              ) : (
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="inline-flex shrink-0 -space-x-1">
                    {chosen.slice(0, 3).map((m) => (
                      <Avatar key={m.value} name={m.label} photoUrl={memberPhotos.get(m.value) ?? null} size="xs" />
                    ))}
                  </span>
                  <span className="truncate">{chosen.length === 1 ? chosen[0]!.label : `${chosen[0]!.label} and ${chosen.length - 1} more`}</span>
                </span>
              )
            }
            onChange={(next) => {
              setAssignees(next);
              void patch({ assigneeIds: next });
            }}
          />
          </div>
        </PanelRow>
        {hasOffering && (
          <PanelRow label="Offering">
            <Select
              ariaLabel="Offering"
              value={offering}
              options={offeringPickerOptions(options.offerings, task.offeringId)}
              disabled={!canEdit}
              buttonClassName={PANEL_VALUE}
              onChange={(next) => {
                setOffering(next);
                void patch({ offeringId: next === NO_OFFERING ? null : next });
              }}
            />
          </PanelRow>
        )}
        {hasParent && (
          <PanelRow label="Part of">
            <Select
              ariaLabel="Part of"
              value={parent}
              options={parentOptions(options)}
              disabled={!canEdit}
              buttonClassName={PANEL_VALUE}
              trigger={
                storyTitle || parentEpic ? (
                  <ParentChipLabel story={storyTitle} epic={parentEpic} />
                ) : (
                  <span className="font-normal text-muted-foreground">None</span>
                )
              }
              onChange={(next) => {
                setParent(next);
                const ids = parentIds(next, options.stories);
                void patch({ storyId: ids.storyId || null, epicId: ids.epicId || null });
              }}
            />
          </PanelRow>
        )}
        {visible("starts") && (
          <PanelRow label="Starts">
            <DateField
              mode="date"
              ariaLabel="Starts"
              value={dayOf(task.startsAt)}
              disabled={!canEdit}
              onChange={(next) => void patch({ startsAt: toDayIso(next) })}
            />
          </PanelRow>
        )}
        {visible("blocked") && (
          <PanelRow label="Blocked by">
            <div className="flex min-w-0 flex-col gap-1.5">
              <MultiSelect
                ariaLabel="Blocked by"
                values={blockedBy}
                options={blockOptions}
                disabled={!canEdit}
                placeholder="Nothing"
                chips={false}
                buttonClassName={PANEL_VALUE}
                onChange={(next) => {
                  setBlockedBy(next);
                  void patch({ dependsOn: next });
                }}
              />
              <DependencyLinks
                items={blockedByLinks.map((t) => ({ id: t.id, label: t.title, open: t.status !== "Done" && t.status !== "Cancelled" }))}
                onSelect={openTask}
                empty="Not blocked"
              />
            </div>
          </PanelRow>
        )}
        {blocks.length > 0 && (
          <PanelRow label="Blocks">
            <DependencyLinks
              items={blocks.map((t) => ({ id: t.id, label: t.title, open: t.status !== "Done" && t.status !== "Cancelled" }))}
              onSelect={openTask}
            />
          </PanelRow>
        )}
        {visible("domain") && (
          <PanelRow label="Domain">
            <Select
              ariaLabel="Domain"
              value={domain}
              options={[{ value: "", label: "No domain" }, ...options.domains.map((d) => ({ value: d.id, label: d.name }))]}
              disabled={!canEdit}
              buttonClassName={PANEL_VALUE}
              onChange={(next) => {
                setDomain(next);
                void patch({ domainId: next || null });
              }}
            />
          </PanelRow>
        )}
        {visible("github") && (
          <PanelRow label="GitHub">
            <GithubField taskId={id} task={task} repos={options.repoUrls} canEdit={canEdit} />
          </PanelRow>
        )}
        {visible("files") && (
          <PanelRow label="Files">
            <FilesField taskId={id} projectId={data.projectId} files={task.files} projectFiles={options.projectFiles} canEdit={canEdit} />
          </PanelRow>
        )}
      </div>

      {addable.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Add a field" role="group">
          {addable.map((o) => (
            <button
              key={o.key}
              type="button"
              onClick={() => setAdded((cur) => [...cur, o.key])}
              className="inline-flex h-[26px] items-center gap-1 rounded-md border border-os-well px-2 text-xs font-semibold text-os-grey transition-colors hover:bg-os-hover hover:text-foreground"
            >
              <Plus className="h-3 w-3 text-muted-foreground" aria-hidden />
              {o.label}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-3 rounded-[10px] bg-os-card px-4 py-3.5">
        <TextAreaField
          ariaLabel="Description"
          value={task.description ?? ""}
          disabled={!canEdit}
          markdown
          rows={2}
          placeholder="Add a description"
          className="w-full resize-none bg-transparent text-[15px] leading-[22px] text-foreground outline-none placeholder:text-muted-foreground"
          onCommit={(next) => void patch({ description: next.trim() ? next : null })}
        />
        <ChecklistField
          title="Checklist"
          items={task.checklist ?? []}
          disabled={!canEdit}
          onChange={(next) => void patch({ checklist: next.length > 0 ? next : null })}
        />
      </div>

      <PanelSection title="Activity">
        <p className="text-xs text-muted-foreground">
          Created by {task.createdBy.name} on {new Date(task.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}.
          {task.carryCount > 0 ? ` Carried over ${task.carryCount} ${task.carryCount === 1 ? "time" : "times"}.` : ""}
        </p>
        <CommentThread url={`/api/tasks/${id}/comments`} canPost={canEdit} />
      </PanelSection>

      {canEdit && (
        <div>
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              const ok = await dialog.confirm({
                title: "Delete this task?",
                description: "The task and its comments are removed. This cannot be undone.",
                confirmLabel: "Delete task",
                tone: "destructive",
              });
              if (ok && (await save(`/api/tasks/${id}`, "DELETE"))) onClose();
            }}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
            Delete task
          </Button>
        </div>
      )}
      <ViewStamp taskId={id} />
    </div>
  );
}

function ViewStamp({ taskId }: { taskId: string }) {
  const sent = useRef<string | null>(null);
  useEffect(() => {
    if (sent.current === taskId) return;
    sent.current = taskId;
    void fetch(`/api/tasks/${taskId}/view`, { method: "POST", credentials: "include" }).catch(() => undefined);
  }, [taskId]);
  return null;
}

function GithubField({
  taskId,
  task,
  repos,
  canEdit,
}: {
  taskId: string;
  task: { githubIssueUrl: string | null; githubIssueNumber: number | null };
  repos: string[];
  canEdit: boolean;
}) {
  const save = useSave();
  const [repo, setRepo] = useState(repos[0] ?? "");
  if (task.githubIssueNumber !== null) {
    return (
      <div className="flex items-center gap-2 text-sm">
        {task.githubIssueUrl ? (
          <a href={task.githubIssueUrl} target="_blank" rel="noreferrer" className="text-foreground underline">
            Issue #{task.githubIssueNumber}
          </a>
        ) : (
          <span>Issue #{task.githubIssueNumber}</span>
        )}
        {canEdit && (
          <Button variant="ghost" size="xs" onClick={() => void save(`/api/tasks/${taskId}/github`, "DELETE")}>
            Unlink
          </Button>
        )}
      </div>
    );
  }
  if (!canEdit || repos.length === 0) return <span className="text-sm text-muted-foreground">Not linked</span>;
  return (
    <div className="flex items-center gap-2">
      <Select ariaLabel="Repository" value={repo} options={repos.map((r) => ({ value: r, label: r }))} onChange={setRepo} />
      <Button variant="secondary" size="sm" onClick={() => void save(`/api/tasks/${taskId}/github`, "POST", { repo })}>
        Create issue
      </Button>
    </div>
  );
}

function FilesField({
  taskId,
  projectId,
  files,
  projectFiles,
  canEdit,
}: {
  taskId: string;
  projectId: string;
  files: { id: string; title: string; versionCount: number }[];
  projectFiles: { id: string; title: string }[];
  canEdit: boolean;
}) {
  const save = useSave();
  const { revalidate } = useRevalidator();
  const [error, setError] = useState<string | null>(null);
  const linked = new Set(files.map((f) => f.id));
  const choices = projectFiles.filter((f) => !linked.has(f.id)).map((f) => ({ value: f.id, label: f.title }));

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (picked.length === 0) return;
    const failed = await uploadAll(picked, async (file) => {
      const meta = await uploadFileToS3(file, `project-files/${projectId}`);
      const created = await sendJson(`/api/projects/${projectId}/files`, "POST", { title: file.name, ...meta });
      if (!created.ok) throw new Error(created.error);
      const fileId = (created.data as { id?: string }).id;
      if (!fileId) throw new Error("Failed to save the upload");
      const linkedRes = await sendJson(`/api/tasks/${taskId}/files`, "POST", { fileId });
      if (!linkedRes.ok) throw new Error(linkedRes.error);
    });
    setError(summarizeFailures(failed, picked.length));
    revalidate();
  }

  return (
    <div className="flex flex-col gap-1.5">
      {files.length === 0 && <span className="text-sm text-muted-foreground">No files</span>}
      <ul className="flex flex-col gap-1">
        {files.map((f) => (
          <li key={f.id} className="flex items-center gap-2 text-sm">
            <Link to={`/documents/file/${f.id}`} className="min-w-0 truncate text-foreground underline">
              {f.title}
            </Link>
            {canEdit && (
              <Button variant="ghost" size="xs" onClick={() => void save(`/api/tasks/${taskId}/files`, "DELETE", { fileId: f.id })}>
                Unlink
              </Button>
            )}
          </li>
        ))}
      </ul>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          {choices.length > 0 && (
            <Combobox
              ariaLabel="Attach a file"
              value=""
              placeholder="Attach a file"
              options={choices}
              onChange={(fileId) => void save(`/api/tasks/${taskId}/files`, "POST", { fileId })}
            />
          )}
          <label className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">
            Upload
            <input type="file" multiple className="sr-only" onChange={(e) => void upload(e)} />
          </label>
        </div>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
