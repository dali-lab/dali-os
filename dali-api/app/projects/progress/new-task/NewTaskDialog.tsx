import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRevalidator, useSearchParams } from "react-router";
import { ChevronDown, CornerDownLeft, User } from "lucide-react";
import { Modal } from "~/components/Modal";
import { MentionTextInput } from "~/components/MentionTextInput";
import { Button } from "~/components/ui/Button";
import { DateField } from "~/components/ui/DateField";
import { useDialog } from "~/components/ui/dialog";
import { Combobox, MultiSelect, Select } from "~/components/ui/floating";
import { Toggle } from "~/components/ui/Toggle";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import { TASK_STATUSES, TASK_STATUS_LABELS, type TaskStatus } from "~/projects/lib/task-board";
import { useProgress } from "../context";
import { DeadlinePicker, buildDeadlineContext } from "../DeadlinePicker";
import { useBoardFilters, useSidePanel, useSprintSelection } from "../hooks";
import { NO_OFFERING, offeringPickerOptions, thisTermOfferings } from "../offerings";
import { useNewTask } from "../new-task";
import { dueChipLabel, nextSessionCaption } from "../deadline";
import { createProjectTask } from "../task-client";
import { dayOf, sendJson, toDayIso } from "../panels/autosave";
import { parentIds, parentOptions, parentValue } from "../panels/parent";
import { flattenSprints, sprintCaption } from "../sprints";
import { NEW_TASK_EVENT, NEW_TASK_PARAM } from "./events";
import {
  autoDomain,
  canSubmit,
  createBody,
  followUpPatch,
  initialForm,
  offeringById,
  isDirty,
  keepChips,
  ownerLabel,
  withOffering,
  withParent,
  withSprint,
  withStatus,
  type NewTaskForm,
  type SeedContext,
} from "./form";

const CHIP = "inline-flex h-8 items-center gap-2 rounded-md border border-border bg-background px-2.5 text-sm text-foreground";
const NO_SPRINT = "none";
const STATUS_OPTIONS = TASK_STATUSES.map((value) => ({ value, label: TASK_STATUS_LABELS[value] }));
export const CREATE_MORE_KEY = "dali:new-task:create-more";

function readCreateMore(): boolean {
  try {
    return window.localStorage.getItem(CREATE_MORE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeCreateMore(on: boolean) {
  try {
    window.localStorage.setItem(CREATE_MORE_KEY, on ? "1" : "0");
  } catch {
    // storage unavailable
  }
}

export function crumbName(boardKind: string, projectName: string): string {
  if (boardKind === "EducationBoard") return "Education taskboard";
  return boardKind === "CoreBoard" ? "Core taskboard" : projectName || "Project";
}

export function NewTaskDialog() {
  const { state, open } = useNewTask();
  const { canEdit } = useProgress();
  const [params, setParams] = useSearchParams();
  const openRef = useRef(state.open);
  openRef.current = state.open;

  useEffect(() => {
    if (!canEdit) return;
    const onEvent = (e: Event) => {
      e.preventDefault();
      if (!openRef.current) open();
    };
    window.addEventListener(NEW_TASK_EVENT, onEvent);
    return () => window.removeEventListener(NEW_TASK_EVENT, onEvent);
  }, [canEdit, open]);

  const requested = params.get(NEW_TASK_PARAM);
  useEffect(() => {
    if (!requested) return;
    if (canEdit) open();
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete(NEW_TASK_PARAM);
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  }, [requested, canEdit, open, setParams]);

  if (!state.open || !canEdit) return null;
  return <NewTaskForm key={state.nonce} />;
}

function NewTaskForm() {
  const { state, close } = useNewTask();
  const progress = useProgress();
  const { data, options, tasks, boardKind, currentUserId } = progress;
  const sprintSel = useSprintSelection();
  const { filters } = useBoardFilters();
  const { panel } = useSidePanel();
  const toast = useToast();
  const dialog = useDialog();
  const { revalidate } = useRevalidator();
  const titleRef = useRef<HTMLInputElement>(null);

  const panelStoryId =
    panel?.type === "story" ? panel.id : panel?.type === "task" ? (tasks.find((t) => t.id === panel.id)?.storyId ?? null) : null;
  const seedCtx = useMemo<SeedContext>(
    () => ({
      data,
      options,
      currentUserId,
      selectedSprintStart: sprintSel.selected?.startsOn ?? null,
      panelStoryId,
    }),
    // seeded once per open: the form owns its state afterwards
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const hasParent = boardKind === "Standard";
  const hasDomain = boardKind !== "CoreBoard";
  const hasOffering = boardKind === "EducationBoard";
  const [form, setForm] = useState<NewTaskForm>(() => {
    const filterOffering = filters.offering && thisTermOfferings(options.offerings).some((o) => o.id === filters.offering) ? filters.offering : null;
    const seed = hasOffering && state.seed.offeringId === undefined && filterOffering ? { ...state.seed, offeringId: filterOffering } : state.seed;
    const base = initialForm(seed, seedCtx);
    return hasDomain ? { ...base, domainId: autoDomain(base.assigneeIds, options.members) } : base;
  });
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [createMore, setCreateMore] = useState(readCreateMore);
  const patchForm = (patch: Partial<NewTaskForm>) => setForm((f) => ({ ...f, ...patch }));

  const sprints = useMemo(() => flattenSprints(data.terms), [data.terms]);
  const offering = offeringById(options, form.offeringId);
  const deadlineContext = useMemo(
    () => buildDeadlineContext(data, form.sprintStartsOn, offering),
    [data, form.sprintStartsOn, offering],
  );
  const sessionDays = useMemo(() => deadlineContext.sessions ?? [], [deadlineContext]);
  const deadlineLabel = [dueChipLabel(form.deadline.dueAt), nextSessionCaption(form.deadline.dueAt, sessionDays, data.todayMs)]
    .filter(Boolean)
    .join(" · ");
  const crumb = useMemo(() => crumbName(boardKind, data.projectName), [boardKind, data.projectName]);

  const sprintOptions = useMemo(
    () => [
      { value: NO_SPRINT, label: "No sprint" },
      ...sprints.map((s) => ({ value: String(s.startsOn), label: sprintCaption(s, data.currentSprintStart) })),
    ],
    [sprints, data.currentSprintStart],
  );
  const memberOptions = useMemo(
    () => options.members.map((m) => ({ value: m.id, label: m.id === currentUserId ? `${m.name} (you)` : m.name })),
    [options.members, currentUserId],
  );
  const storyEpic = form.storyId ? options.epics.find((e) => e.id === form.epicId)?.title : undefined;

  const requestClose = useCallback(async () => {
    if (isDirty(form) && !(await dialog.confirm({ title: "Discard this task?", confirmLabel: "Discard", tone: "destructive" }))) return;
    close();
  }, [form, dialog, close]);

  async function submit() {
    if (!canSubmit(form) || busy) return;
    setBusy(true);
    let id: string;
    try {
      id = (await createProjectTask(data.projectId, createBody(form))).id;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create the task.");
      setBusy(false);
      return;
    }
    const follow = followUpPatch(form, { hasDomain });
    if (id && follow) {
      const patched = await sendJson(`/api/tasks/${id}`, "PATCH", follow);
      if (!patched.ok) toast.error(`The task was created, but some fields were not saved. ${patched.error}`);
    }
    revalidate();
    toast.success("Task created");
    setBusy(false);
    if (createMore) {
      setForm(keepChips(form));
      titleRef.current?.focus();
    } else {
      close();
    }
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void submit();
    }
  }

  return (
    <Modal
      open
      onClose={() => void requestClose()}
      labelledBy="new-task-crumb"
      placement="top"
      initialFocusRef={titleRef}
      containerClassName="w-full max-w-[600px] my-8 os-modal-card os-form !p-0"
    >
      <div onKeyDown={onKeyDown} className="flex flex-col gap-4 p-5">
        <p id="new-task-crumb" className="text-xs text-muted-foreground">
          {crumb} · New task
        </p>
        <input
          ref={titleRef}
          aria-label="Task title"
          placeholder="Task title"
          value={form.title}
          onChange={(e) => patchForm({ title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
          className="w-full bg-transparent font-heading text-xl font-medium text-foreground outline-none placeholder:text-muted-foreground"
        />
        <MentionTextInput
          multiline
          autoGrow
          rows={2}
          ariaLabel="Description"
          placeholder="Description"
          value={form.description}
          onChange={(description) => patchForm({ description })}
          className="w-full bg-transparent text-sm text-foreground outline-none"
        />

        <div className="flex flex-wrap items-center gap-2">
          <Select
            ariaLabel="Status"
            value={form.status}
            options={STATUS_OPTIONS}
            buttonClassName="h-8"
            onChange={(next: TaskStatus) => setForm((f) => withStatus(f, next, seedCtx))}
          />
          {!hasOffering && sprints.length > 0 && form.status !== "Backlog" && (
            <Select
              ariaLabel="Sprint"
              value={form.sprintStartsOn === null ? NO_SPRINT : String(form.sprintStartsOn)}
              options={sprintOptions}
              buttonClassName="h-8"
              onChange={(next) => setForm((f) => withSprint(f, next === NO_SPRINT ? null : Number(next), data))}
            />
          )}
          <MultiSelect
            ariaLabel="Assignee"
            values={form.assigneeIds}
            options={memberOptions}
            chips={false}
            placeholder="Unassigned"
            renderTrigger={() => (
              <span className={cn(CHIP, "border-0 bg-transparent p-0")}>
                <User className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                {ownerLabel(form.assigneeIds, options.members, currentUserId)}
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
              </span>
            )}
            onChange={(assigneeIds) =>
              setForm((f) => ({
                ...f,
                assigneeIds,
                domainId: hasDomain && !f.domainId ? autoDomain(assigneeIds, options.members) : f.domainId,
              }))
            }
          />
          {hasOffering && (
            <Select
              ariaLabel="Offering"
              value={form.offeringId ?? NO_OFFERING}
              options={offeringPickerOptions(options.offerings, form.offeringId)}
              buttonClassName="h-8"
              onChange={(next) => setForm((f) => withOffering(f, next === NO_OFFERING ? null : next, seedCtx))}
            />
          )}
          {hasParent && (
            <span className="inline-flex items-center gap-1.5">
              <Combobox
                ariaLabel="Parent"
                value={parentValue(form)}
                options={parentOptions(options)}
                onChange={(next) => setForm((f) => withParent(f, parentIds(next, options.stories)))}
              />
              {storyEpic && <span className="text-xs text-muted-foreground">in {storyEpic}</span>}
            </span>
          )}
          {form.status !== "Backlog" && (
            <DeadlinePicker
              value={form.deadline.dueAt}
              context={deadlineContext}
              ariaLabel="Deadline"
              triggerLabel={deadlineLabel}
              onChange={(deadline) => patchForm({ deadline })}
            />
          )}
          <button
            type="button"
            aria-expanded={more}
            onClick={() => setMore((v) => !v)}
            className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm text-muted-foreground hover:text-foreground"
          >
            More
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", more && "rotate-180")} aria-hidden />
          </button>
        </div>

        {more && (
          <div className="flex flex-col gap-3 rounded-md border border-border p-3">
            <label className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2 text-sm">
              <span className="text-xs text-muted-foreground">Starts</span>
              <DateField
                mode="date"
                ariaLabel="Starts"
                value={dayOf(form.startsAt)}
                onChange={(day) => patchForm({ startsAt: toDayIso(day) })}
              />
            </label>
            <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2 text-sm">
              <span className="text-xs text-muted-foreground">Blocked by</span>
              <MultiSelect
                ariaLabel="Blocked by"
                values={form.dependsOn}
                options={tasks.map((t) => ({ value: t.id, label: t.title }))}
                placeholder="Nothing"
                onChange={(dependsOn) => patchForm({ dependsOn })}
              />
            </div>
            {options.repoUrls.length > 0 && (
              <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2 text-sm">
                <span className="text-xs text-muted-foreground">GitHub</span>
                <Select
                  ariaLabel="GitHub repository"
                  value={form.githubRepo}
                  options={[{ value: "", label: "No issue" }, ...options.repoUrls.map((r) => ({ value: r, label: `Create issue in ${r}` }))]}
                  onChange={(githubRepo) => patchForm({ githubRepo })}
                />
              </div>
            )}
            {hasDomain && options.domains.length > 0 && (
              <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2 text-sm">
                <span className="text-xs text-muted-foreground">Domain</span>
                <Select
                  ariaLabel="Domain"
                  value={form.domainId}
                  options={[{ value: "", label: "No domain" }, ...options.domains.map((d) => ({ value: d.id, label: d.name }))]}
                  onChange={(domainId) => patchForm({ domainId })}
                />
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
          <p className="text-xs text-muted-foreground">Filled in from where you started. Only the title is required.</p>
          <div className="flex items-center gap-3">
            <Toggle
              label="Create more"
              checked={createMore}
              onChange={(e) => {
                setCreateMore(e.target.checked);
                writeCreateMore(e.target.checked);
              }}
            />
            <Button onClick={() => void submit()} disabled={!canSubmit(form) || busy}>
              Create task
              <CornerDownLeft className="h-3.5 w-3.5" aria-hidden />
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
