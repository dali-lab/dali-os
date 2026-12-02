import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useRevalidator } from "react-router";
import { Trash2 } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { DateField } from "~/components/ui/DateField";
import { useDialog } from "~/components/ui/dialog";
import { Combobox, MultiSelect, Select } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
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
import { flattenSprints, sprintCaption } from "../sprints";
import { dayOf, sendJson, toDayIso, useDraft, useSave } from "./autosave";
import { ChecklistField, CommentThread, PanelRow, PanelSection, TextAreaField, TitleField } from "./fields";
import { parentIds, parentOptions, parentValue } from "./parent";
import type { TaskPanelProps } from "./props";

const NO_SPRINT = "none";
const STATUS_OPTIONS = TASK_STATUSES.map((value) => ({ value, label: TASK_STATUS_LABELS[value] }));
// Every picker in the panel wears the DeadlinePicker's dress, so the row of
// fields reads as one form at rest and on hover.
const FIELD_TRIGGER =
  "inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-sm text-foreground transition-colors hover:bg-muted/40 disabled:opacity-60 disabled:hover:bg-transparent";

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
  const [moreOpen, setMoreOpen] = useState(false);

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
  const sprintOptions = useMemo(
    () => [
      { value: NO_SPRINT, label: "No sprint" },
      ...sprints.map((s) => ({ value: String(s.startsOn), label: sprintCaption(s, data.currentSprintStart) })),
    ],
    [sprints, data.currentSprintStart],
  );
  const blockOptions = useMemo(
    () => tasks.filter((t) => t.id !== id).map((t) => ({ value: t.id, label: t.title })),
    [tasks, id],
  );
  const blocks = tasks.filter((t) => t.dependsOn.includes(id));
  const blockedByLinks = tasks.filter((t) => task.dependsOn.includes(t.id));

  return (
    <div className="flex min-w-0 flex-col gap-4" data-panel-body="task">
      <TitleField value={task.title} disabled={!canEdit} onCommit={(title) => void patch({ title })} />

      <div className="flex flex-col gap-2">
        <PanelRow label="Status">
          <Select
            ariaLabel="Status"
            buttonClassName={FIELD_TRIGGER}
            value={status}
            options={STATUS_OPTIONS}
            disabled={!canEdit}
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
              buttonClassName={FIELD_TRIGGER}
              value={sprint}
              options={sprintOptions}
              disabled={!canEdit}
              onChange={(next) => {
                setSprint(next);
                void patch({ sprintStartsOn: next === NO_SPRINT ? null : new Date(Number(next)).toISOString() });
              }}
            />
          </PanelRow>
        )}
        <PanelRow label="Deadline">
          <DeadlinePicker
            value={task.dueAt}
            context={deadlineContext}
            disabled={!canEdit}
            onChange={(next) => void patch({ dueAt: next.dueAt, dueAtDefault: next.dueAtDefault })}
          />
        </PanelRow>
        <PanelRow label="Assignees">
          <MultiSelect
            ariaLabel="Assignees"
            buttonClassName={cn(FIELD_TRIGGER, "w-full justify-between")}
            values={assignees}
            options={memberOptions}
            disabled={!canEdit}
            placeholder="Unassigned"
            onChange={(next) => {
              setAssignees(next);
              void patch({ assigneeIds: next });
            }}
          />
        </PanelRow>
        {hasOffering && (
          <PanelRow label="Offering">
            <Select
              ariaLabel="Offering"
              buttonClassName={FIELD_TRIGGER}
              value={offering}
              options={offeringPickerOptions(options.offerings, task.offeringId)}
              disabled={!canEdit}
              onChange={(next) => {
                setOffering(next);
                void patch({ offeringId: next === NO_OFFERING ? null : next });
              }}
            />
          </PanelRow>
        )}
        {hasParent && (
          <PanelRow label="Parent">
            <Combobox
              ariaLabel="Parent"
              value={parent}
              options={parentOptions(options)}
              className={FIELD_TRIGGER}
              disabled={!canEdit}
              onChange={(next) => {
                setParent(next);
                const ids = parentIds(next, options.stories);
                void patch({ storyId: ids.storyId || null, epicId: ids.epicId || null });
              }}
            />
          </PanelRow>
        )}
      </div>

      <PanelSection title="Description">
        <TextAreaField
          ariaLabel="Description"
          value={task.description ?? ""}
          disabled={!canEdit}
          markdown
          placeholder="No description."
          onCommit={(next) => void patch({ description: next.trim() ? next : null })}
        />
      </PanelSection>

      <PanelSection title="Checklist">
        <ChecklistField
          items={task.checklist ?? []}
          disabled={!canEdit}
          onChange={(next) => void patch({ checklist: next.length > 0 ? next : null })}
        />
      </PanelSection>

      <PanelSection title="More">
        <button
          type="button"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen((v) => !v)}
          className="self-start text-sm text-muted-foreground hover:text-foreground"
        >
          {moreOpen ? "Hide details" : "Start date, blocked by, GitHub, files"}
        </button>
        {moreOpen && (
          <div className="flex flex-col gap-2">
            <PanelRow label="Starts">
              <DateField
                mode="date"
                ariaLabel="Starts"
                value={dayOf(task.startsAt)}
                disabled={!canEdit}
                onChange={(next) => void patch({ startsAt: toDayIso(next) })}
              />
            </PanelRow>
            <PanelRow label="Blocked by">
              <div className="flex flex-col gap-1.5">
                <MultiSelect
                  ariaLabel="Blocked by"
                  values={blockedBy}
                  options={blockOptions}
                  disabled={!canEdit}
                  placeholder="Nothing"
                  chips={false}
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
            <PanelRow label="Blocks">
              <DependencyLinks
                items={blocks.map((t) => ({ id: t.id, label: t.title, open: t.status !== "Done" && t.status !== "Cancelled" }))}
                onSelect={openTask}
              />
            </PanelRow>
            {hasDomain && options.domains.length > 0 && (
              <PanelRow label="Domain">
                <Select
                  ariaLabel="Domain"
                  value={domain}
                  options={[{ value: "", label: "No domain" }, ...options.domains.map((d) => ({ value: d.id, label: d.name }))]}
                  disabled={!canEdit}
                  onChange={(next) => {
                    setDomain(next);
                    void patch({ domainId: next || null });
                  }}
                />
              </PanelRow>
            )}
            <PanelRow label="GitHub">
              <GithubField taskId={id} task={task} repos={options.repoUrls} canEdit={canEdit} />
            </PanelRow>
            <PanelRow label="Files">
              <FilesField taskId={id} projectId={data.projectId} files={task.files} projectFiles={options.projectFiles} canEdit={canEdit} />
            </PanelRow>
          </div>
        )}
      </PanelSection>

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
