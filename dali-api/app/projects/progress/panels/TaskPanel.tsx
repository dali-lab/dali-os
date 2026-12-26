import { relativeTime } from "~/lib/relative-time";
import { quoted } from "~/lib/confirm-copy";
import { useEffect, useMemo, useRef, useState } from "react";
import { personOption } from "~/components/ui/PersonPicker";
import { Link, useNavigate, useRevalidator } from "react-router";
import { Trash2 } from "lucide-react";
import { PANEL_FIELD, PanelFieldValue } from "~/components/PanelField";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { Avatar } from "~/components/ui/Avatar";
import { BoardCardChip } from "~/components/board/BoardCard";
import { cn } from "~/lib/cn";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { Combobox, MultiSelect, Select } from "~/components/ui/floating";
import { boardBasePath } from "~/lib/task-href";
import { uploadFileToS3 } from "~/lib/upload-client";
import { summarizeFailures, uploadAll } from "~/lib/upload-batch";
import { boardPolicy } from "~/projects/lib/board-policy";
import { type TaskStatus } from "~/projects/lib/task-board";
import { useToast } from "~/components/ui/toast";
import { useMoveTaskStatus } from "../task-client";
import { useProgress } from "../context";
import { DeadlinePicker, useDeadlineContext } from "../DeadlinePicker";
import { useSidePanel } from "../hooks";
import { NO_OFFERING, offeringPickerOptions } from "../offerings";
import { flattenSprints, formatRange, sprintPickerOptions, sprintTitle } from "../sprints";
import { blockedByOptions } from "../dependencies";
import { carryLabel } from "../board/model";
import { ArchivedTag } from "../ArchivedTag";
import { TaskStatusPill, TASK_STATUS_OPTIONS } from "../PropertyChip";
import { sendJson, useDraft, useSave } from "./autosave";
import { AddFieldRow, ChecklistField, checklistCount, CommentThread, PanelEyebrow, PanelRow, PanelSection, PanelTrigger, TextAreaField, TitleField } from "./fields";
import { DependencyRows, type DependencyItem } from "./DependencyRows";
import { parentArchived, parentIds, parentOptions, parentValue } from "./parent";
import { StartsPicker } from "./StartsPicker";
import type { TaskPanelProps } from "./props";

const NO_SPRINT = "none";
type OptionalField = "starts" | "domain" | "github" | "files";

export function TaskPanel({ id, onClose }: TaskPanelProps) {
  const { tasks } = useProgress();
  const task = tasks.find((t) => t.id === id);
  return task ? <TaskPanelBody key={task.id} id={task.id} onClose={onClose} /> : <MissingTask id={id} />;
}

function MissingTask({ id }: { id: string }) {
  const navigate = useNavigate();
  const { projectId } = useProgress();
  const { revalidate } = useRevalidator();
  const [state, setState] = useState<"loading" | "missing">("loading");
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/tasks/${id}`, { credentials: "include" });
        const j = (await res.json().catch(() => ({}))) as { projectId?: string; projectKind?: string };
        if (!alive) return;
        if (res.ok && j.projectId === projectId) {
          // Opening a task just after adding it cancels the reload that would have listed it.
          await revalidate();
          if (alive) setState("missing");
          return;
        }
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
  }, [id, navigate, projectId, revalidate]);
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
  const { parent: hasParent, domain: hasDomain, offering: hasOffering, sprints: hasSprints, githubMirror } = boardPolicy(boardKind);

  const [status, setStatus] = useDraft<TaskStatus>(task.status);
  const [sprint, setSprint] = useDraft(task.sprintStartsOn === null ? NO_SPRINT : String(task.sprintStartsOn));
  const [assignees, setAssignees] = useDraft(task.assignees.map((a) => a.id));
  const [offering, setOffering] = useDraft(task.offeringId ?? NO_OFFERING);
  const [parent, setParent] = useDraft(parentValue({ storyId: task.storyId ?? "", epicId: task.epicId ?? "" }));
  const [blockedBy, setBlockedBy] = useDraft(task.dependsOn);
  const [domain, setDomain] = useDraft(task.domain?.id ?? "");

  const memberOptions = useMemo(
    () => options.members.map(personOption),
    [options.members],
  );
  const memberPhotos = useMemo(() => new Map(data.members.map((m) => [m.id, m.photoUrl])), [data.members]);
  const sprintOptions = useMemo(
    () => sprintPickerOptions(sprints, data.currentSprintStart, data.todayMs, NO_SPRINT),
    [sprints, data.currentSprintStart, data.todayMs],
  );
  const blockOptions = useMemo(
    () =>
      blockedByOptions({
        tasks,
        stories: options.stories,
        selfId: id,
        storyId: task.storyId,
        epicId: task.epicId,
        selected: blockedBy,
      }),
    [tasks, options.stories, id, task.storyId, task.epicId, blockedBy],
  );
  const toItem = (t: (typeof tasks)[number]): DependencyItem => ({ id: t.id, label: t.title, status: t.status });
  const blockers = tasks.filter((t) => blockedBy.includes(t.id));
  const offerings = offeringPickerOptions(options.offerings, task.offeringId);

  const remove = async () => {
    const ok = await dialog.confirm({
      title: `Delete ${quoted(task.title, "this task")}?`,
      description: "The task and its comments are removed. This cannot be undone.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (ok && (await save(`/api/tasks/${id}`, "DELETE"))) onClose();
  };

  const carry = carryLabel(task, task.sprintStartsOn, sprints);
  const selectedSprint = sprints.find((s) => String(s.startsOn) === sprint) ?? null;
  const storyTitle = options.stories.find((s) => s.id === task.storyId)?.title ?? null;
  const parentEpicId = options.stories.find((s) => s.id === task.storyId)?.epicId ?? task.epicId;
  const parentEpic = options.epics.find((e) => e.id === parentEpicId)?.title ?? null;
  const chosen = memberOptions.filter((m) => assignees.includes(m.value));
  const domainOn = hasDomain && options.domains.length > 0;
  const hasIssue = task.githubIssueNumber !== null;
  const optional: { key: OptionalField; label: string; set: boolean; shown: boolean }[] = [
    { key: "starts", label: "Start date", set: !!task.startsAt, shown: true },
    { key: "domain", label: "Domain", set: !!task.domain, shown: domainOn },
    { key: "github", label: "GitHub", set: hasIssue, shown: hasIssue || (githubMirror && options.repoUrls.length > 0) },
    { key: "files", label: "Files", set: task.files.length > 0, shown: true },
  ];
  const visible = (key: OptionalField) => optional.some((o) => o.key === key && o.shown && (o.set || added.includes(key)));
  const addable = canEdit ? optional.filter((o) => o.shown && !o.set && !added.includes(o.key)) : [];

  return (
    <div className="flex min-w-0 flex-col gap-4" data-panel-body="task">
      <div className="flex flex-col gap-1.5">
        <PanelEyebrow>Task</PanelEyebrow>
        <TitleField value={task.title} disabled={!canEdit} onCommit={(title) => void patch({ title })} />
      </div>

      <div className="flex flex-col gap-0.5">
        <PanelRow label="Status">
          <Select
            ariaLabel="Status"
            value={status}
            options={TASK_STATUS_OPTIONS}
            disabled={!canEdit}
            buttonClassName={cn(PANEL_FIELD, "py-0.5")} bare
            trigger={
              canEdit ? (
                <PanelFieldValue add="Set status" arrow="always">
                  <TaskStatusPill status={status} />
                </PanelFieldValue>
              ) : (
                <TaskStatusPill status={status} />
              )
            }
            onChange={(next) => {
              setStatus(next);
              moveStatus(task, { status: next }, { onUndone: revalidate })
                .then(revalidate)
                .catch((e) => toast.error(e instanceof Error ? e.message : "Could not change the status."));
            }}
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
              buttonClassName={PANEL_FIELD}
              bare
              renderTrigger={() => (
                <PanelTrigger editable={canEdit} add="Add assignee">
                  {chosen.length > 0 && (
                    <>
                      <span className="inline-flex shrink-0 -space-x-1">
                        {chosen.slice(0, 3).map((m) => (
                          <Avatar key={m.value} name={m.label} photoUrl={memberPhotos.get(m.value) ?? null} size="xs" />
                        ))}
                      </span>
                      <span className="truncate">
                        {chosen.length === 1 ? chosen[0]!.label : `${chosen[0]!.label} and ${chosen.length - 1} more`}
                      </span>
                    </>
                  )}
                </PanelTrigger>
              )}
              onChange={(next) => {
                setAssignees(next);
                void patch({ assigneeIds: next });
              }}
            />
          </div>
        </PanelRow>
        {hasSprints && sprints.length > 0 && (
          <PanelRow label="Sprint">
            <Select
              ariaLabel="Sprint"
              value={sprint}
              options={sprintOptions}
              disabled={!canEdit}
              buttonClassName={PANEL_FIELD} bare
              trigger={
                <PanelTrigger editable={canEdit} add="Set sprint">
                  {selectedSprint && (
                    <span className="truncate">
                      {sprintTitle(selectedSprint)}{" "}
                      <span className="font-normal text-muted-foreground">
                        {formatRange(selectedSprint.startsOn, selectedSprint.endsOn)}
                      </span>
                    </span>
                  )}
                </PanelTrigger>
              }
              onChange={(next) => {
                setSprint(next);
                void patch({ sprintStartsOn: next === NO_SPRINT ? null : new Date(Number(next)).toISOString() });
              }}
            />
            {carry && (
              <span className="shrink-0 text-xs font-bold">
                <BoardCardChip dot={carry.heavy ? "stopped" : "waiting"} title="Moved from an earlier sprint">
                  {carry.label}
                </BoardCardChip>
              </span>
            )}
          </PanelRow>
        )}
        {hasOffering && (
          <PanelRow label="Offering">
            <Select
              ariaLabel="Offering"
              value={offering}
              options={offerings}
              disabled={!canEdit}
              buttonClassName={PANEL_FIELD} bare
              trigger={<PanelTrigger editable={canEdit} add="Set offering">{offering !== NO_OFFERING && offerings.find((o) => o.value === offering)?.label}</PanelTrigger>}
              onChange={(next) => {
                setOffering(next);
                void patch({ offeringId: next === NO_OFFERING ? null : next });
              }}
            />
          </PanelRow>
        )}
        {visible("starts") && (
          <PanelRow label="Starts">
            <StartsPicker
              value={task.startsAt}
              context={deadlineContext}
              blockers={blockers}
              disabled={!canEdit}
              onChange={(startsAt) => void patch({ startsAt })}
            />
          </PanelRow>
        )}
        <PanelRow label="Deadline">
          <DeadlinePicker
            value={task.dueAt}
            context={deadlineContext}
            disabled={!canEdit}
            inPanel
            onChange={(next) => void patch({ dueAt: next.dueAt, dueAtDefault: next.dueAtDefault })}
          />
        </PanelRow>
        {hasParent && (
          <PanelRow label="Part of">
            <Select
              ariaLabel="Part of"
              searchable
              searchPlaceholder="Search epics and stories"
              value={parent}
              options={parentOptions(options)}
              disabled={!canEdit}
              buttonClassName={PANEL_FIELD} bare
              trigger={
                <PanelTrigger editable={canEdit} add="Add to an epic">
                  {(storyTitle ?? parentEpic) && (
                    <>
                      <span className="truncate">{storyTitle ?? parentEpic}</span>
                      {parentArchived({ storyId: task.storyId ?? "", epicId: task.epicId ?? "" }, options) && <ArchivedTag />}
                    </>
                  )}
                </PanelTrigger>
              }
              onChange={(next) => {
                setParent(next);
                const ids = parentIds(next, options.stories);
                void patch({ storyId: ids.storyId || null, epicId: ids.epicId || null });
              }}
            />
          </PanelRow>
        )}
        <DependencyRows
          options={blockOptions}
          dependsOn={blockedBy}
          blockedBy={blockers.map(toItem)}
          blocks={tasks.filter((t) => t.dependsOn.includes(id)).map(toItem)}
          disabled={!canEdit}
          onChange={(next) => {
            setBlockedBy(next);
            void patch({ dependsOn: next });
          }}
          onOpen={openTask}
        />
        {visible("domain") && (
          <PanelRow label="Domain">
            <Select
              ariaLabel="Domain"
              value={domain}
              options={[{ value: "", label: "No domain" }, ...options.domains.map((d) => ({ value: d.id, label: d.name }))]}
              disabled={!canEdit}
              buttonClassName={PANEL_FIELD} bare
              trigger={<PanelTrigger editable={canEdit} add="Set domain">{options.domains.find((d) => d.id === domain)?.name ?? (domain ? task.domain?.name : null)}</PanelTrigger>}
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

      <AddFieldRow fields={addable} onAdd={(key) => setAdded((cur) => [...cur, key])} />

      <PanelSection title="Description">
        <TextAreaField
          key={task.id}
          images
          ariaLabel="Description"
          value={task.description ?? ""}
          disabled={!canEdit}
          markdown
          placeholder={canEdit ? "Add a description" : "No description."}
          onCommit={(next) => void patch({ description: next.trim() ? next : null })}
        />
      </PanelSection>

      <PanelSection title="Checklist" count={checklistCount(task.checklist ?? [])}>
        <ChecklistField
          items={task.checklist ?? []}
          disabled={!canEdit}
          onChange={(next) => void patch({ checklist: next.length > 0 ? next : null })}
        />
      </PanelSection>

      <PanelSection title="Activity" ruled>
        <CommentThread
          url={`/api/tasks/${id}/comments`}
          canPost={canEdit}
          lead={`Created by ${task.createdBy.name} ${relativeTime(task.createdAt)}.${
            task.carryCount > 0 ? ` Carried over ${task.carryCount} ${task.carryCount === 1 ? "time" : "times"}.` : ""
          }`}
        />
      </PanelSection>

      {canEdit && (
        <PageBarMenuItems
          items={[
            { group: "end", key: "delete", label: "Delete task", icon: Trash2, destructive: true, safety: "asks", onSelect: () => void remove() },
          ]}
        />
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
          <Button variant="ghost" size="sm" onClick={() => void save(`/api/tasks/${taskId}/github`, "DELETE")}>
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
      <Button variant="secondary" onClick={() => void save(`/api/tasks/${taskId}/github`, "POST", { repo })}>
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
              <Button variant="ghost" size="sm" onClick={() => void save(`/api/tasks/${taskId}/files`, "DELETE", { fileId: f.id })}>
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
