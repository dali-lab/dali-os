import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRevalidator, useSearchParams } from "react-router";
import { Calendar, ChevronDown, ChevronRight, GraduationCap, User, X } from "lucide-react";
import { Modal } from "~/components/Modal";
import { MentionTextInput } from "~/components/MentionTextInput";
import { Button } from "~/components/ui/Button";
import { DateField } from "~/components/ui/DateField";
import { useDialog } from "~/components/ui/dialog";
import { MultiSelect, Select } from "~/components/ui/floating";
import { Avatar } from "~/components/ui/Avatar";
import { TextInput } from "~/components/ui/TextInput";
import { Toggle } from "~/components/ui/Toggle";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import { TASK_STATUSES, TASK_STATUS_LABELS, type TaskStatus } from "~/projects/lib/task-board";
import { useProgress } from "../context";
import { DeadlinePicker, buildDeadlineContext } from "../DeadlinePicker";
import { PROPERTY_CHIP, ParentChipLabel, StatusChipLabel, StatusDot } from "../PropertyChip";
import { useBoardFilters, useSidePanel, useSprintSelection } from "../hooks";
import { NO_OFFERING, offeringPickerOptions, thisTermOfferings } from "../offerings";
import { useNewTask } from "../new-task";
import { dueChipLabel, nextSessionCaption } from "../deadline";
import { submitShortcutLabel } from "~/lib/shortcuts";
import { createProjectTask } from "../task-client";
import { dayOf, sendJson, toDayIso } from "../panels/autosave";
import { DescriptionField } from "../DescriptionField";
import { NO_PARENT, parentIds, parentOptions, parentValue } from "../panels/parent";
import { flattenSprints, sprintPickerOptions, sprintTitle } from "../sprints";
import { blockedByOptions } from "../dependencies";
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

const MORE_BUTTON = "inline-flex h-7 items-center gap-1 px-1 text-[13px] font-semibold text-os-grey hover:text-os-fg";
const NO_SPRINT = "none";
const STATUS_OPTIONS = TASK_STATUSES.map((value) => ({ value, label: TASK_STATUS_LABELS[value], icon: <StatusDot status={value} /> }));
const OFFERING_ICON = <GraduationCap className="h-[13px] w-[13px] shrink-0 text-os-grey" aria-hidden />;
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
  const [uploading, setUploading] = useState(false);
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
    () => sprintPickerOptions(sprints, data.currentSprintStart, data.todayMs, NO_SPRINT),
    [sprints, data.currentSprintStart, data.todayMs],
  );
  const blockOptions = useMemo(
    () =>
      blockedByOptions({
        tasks,
        stories: options.stories,
        storyId: form.storyId || null,
        epicId: form.epicId || null,
        selected: form.dependsOn,
      }),
    [tasks, options.stories, form.storyId, form.epicId, form.dependsOn],
  );
  const memberPhotos = useMemo(() => new Map(data.members.map((m) => [m.id, m.photoUrl])), [data.members]);
  const memberOptions = useMemo(
    () =>
      options.members.map((m) => ({
        value: m.id,
        label: m.id === currentUserId ? `${m.name} (you)` : m.name,
        icon: <Avatar name={m.name} photoUrl={memberPhotos.get(m.id) ?? null} size="xs" className="!h-[18px] !w-[18px]" />,
      })),
    [options.members, currentUserId, memberPhotos],
  );

  const requestClose = useCallback(async () => {
    if (isDirty(form) && !(await dialog.confirm({ title: "Discard this task?", confirmLabel: "Discard", tone: "destructive" }))) return;
    close();
  }, [form, dialog, close]);

  async function submit() {
    if (!canSubmit(form) || busy || uploading) return;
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

  const sprintLabel = form.sprintStartsOn === null ? "No sprint" : sprintTitle(sprints.find((s) => s.startsOn === form.sprintStartsOn) ?? { number: 0 });
  const storyTitle = form.storyId ? (options.stories.find((s) => s.id === form.storyId)?.title ?? null) : null;
  const parentEpic = form.epicId ? (options.epics.find((e) => e.id === form.epicId)?.title ?? null) : null;
  const firstAssignee = options.members.find((m) => m.id === form.assigneeIds[0]);
  const titleMissing = form.title.trim() === "";

  return (
    <Modal
      open
      onClose={() => void requestClose()}
      labelledBy="new-task-crumb"
      placement="top"
      initialFocusRef={titleRef}
      containerClassName="w-full max-w-[680px] my-8 overflow-hidden rounded-[14px] bg-os-bg shadow-[0_24px_60px_var(--color-os-shadow)]"
    >
      <div onKeyDown={onKeyDown} className="flex flex-col">
        <div className="flex items-center gap-2 px-5 pb-1 pt-4">
          <span id="new-task-crumb" className="flex items-center gap-2">
            <span className="rounded-md bg-os-well px-2 py-0.5 text-[13px] font-semibold text-os-grey">{crumb}</span>
            <ChevronRight className="h-3 w-3 text-os-muted" aria-hidden />
            <span className="text-[13px] text-os-grey">New task</span>
          </span>
          <button type="button" aria-label="Close" onClick={() => void requestClose()} className="ml-auto text-os-muted hover:text-os-fg touch:-my-3 touch:-mr-3 touch:inline-flex touch:min-h-[40px] touch:min-w-[40px] touch:items-center touch:justify-center">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className="flex items-baseline gap-1 px-5 pb-1 pt-2.5">
          <TextInput
            variant="bare"
            ref={titleRef}
            aria-label="Task title"
            aria-required="true"
            placeholder="Task title"
            value={form.title}
            onChange={(e) => patchForm({ title: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
                e.preventDefault();
                void submit();
              }
            }}
            className="flex-1 text-[22px] font-bold leading-7 text-os-fg"
          />
          {titleMissing && (
            <span aria-hidden data-testid="title-required" className="text-[22px] font-bold leading-7 text-[var(--os-danger-ink)]">
              *
            </span>
          )}
        </div>
        <div className="px-5 pb-[18px] pt-1">
          <DescriptionField
            rows={1}
            ariaLabel="Description"
            placeholder="Description"
            value={form.description}
            onChange={(description) => patchForm({ description })}
            onUploadingChange={setUploading}
            className="block w-full resize-none border-0 bg-transparent p-0 text-[15px] leading-[18px] text-os-fg outline-none placeholder:text-os-muted"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 px-5 pb-4">
          <Select
            ariaLabel="Status"
            value={form.status}
            options={STATUS_OPTIONS}
            buttonClassName={PROPERTY_CHIP}
            trigger={<StatusChipLabel status={form.status} />}
            onChange={(next: TaskStatus) => setForm((f) => withStatus(f, next, seedCtx))}
          />
          {!hasOffering && sprints.length > 0 && form.status !== "Backlog" && (
            <Select
              ariaLabel="Sprint"
              value={form.sprintStartsOn === null ? NO_SPRINT : String(form.sprintStartsOn)}
              options={sprintOptions}
              buttonClassName={PROPERTY_CHIP}
              trigger={
                <>
                  <Calendar className="h-[13px] w-[13px] shrink-0 text-os-grey" aria-hidden />
                  {sprintLabel}
                </>
              }
              onChange={(next) => setForm((f) => withSprint(f, next === NO_SPRINT ? null : Number(next), data))}
            />
          )}
          <MultiSelect
            ariaLabel="Assignee"
            values={form.assigneeIds}
            options={memberOptions}
            chips={false}
            placeholder="Unassigned"
            buttonClassName={cn(PROPERTY_CHIP, "pl-2")}
            renderTrigger={() => (
              <>
                {firstAssignee ? (
                  <Avatar name={firstAssignee.name} photoUrl={memberPhotos.get(firstAssignee.id) ?? null} size="xs" className="!h-[18px] !w-[18px]" />
                ) : (
                  <User className="h-3.5 w-3.5 text-os-grey" aria-hidden />
                )}
                {ownerLabel(form.assigneeIds, options.members, currentUserId)}
              </>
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
              options={offeringPickerOptions(options.offerings, form.offeringId).map((o) => (o.value === NO_OFFERING ? o : { ...o, icon: OFFERING_ICON }))}
              buttonClassName={PROPERTY_CHIP}
              trigger={
                <>
                  {OFFERING_ICON}
                  {offeringPickerOptions(options.offerings, form.offeringId).find((o) => o.value === (form.offeringId ?? NO_OFFERING))?.label}
                </>
              }
              onChange={(next) => setForm((f) => withOffering(f, next === NO_OFFERING ? null : next, seedCtx))}
            />
          )}
          {hasParent && (
            <Select
              ariaLabel="Part of"
              searchable
              searchPlaceholder="Search epics and stories"
              value={parentValue(form)}
              options={parentOptions(options)}
              buttonClassName={cn(PROPERTY_CHIP, "max-w-full")}
              trigger={<ParentChipLabel story={storyTitle} epic={parentEpic} />}
              onChange={(next) => setForm((f) => withParent(f, parentIds(next === NO_PARENT ? "" : next, options.stories)))}
            />
          )}
          {form.status !== "Backlog" && (
            <DeadlinePicker
              chip
              value={form.deadline.dueAt}
              context={deadlineContext}
              ariaLabel="Deadline"
              triggerLabel={deadlineLabel}
              onChange={(deadline) => patchForm({ deadline })}
            />
          )}
          <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} className={MORE_BUTTON}>
            More
            <ChevronDown className={cn("h-3 w-3 transition-transform", more && "rotate-180")} aria-hidden />
          </button>
        </div>

        {more && (
          <div className="os-form mx-5 mb-4 flex flex-col gap-3 rounded-lg border border-os-container p-3">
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
                options={blockOptions}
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

        <div className="flex items-center justify-end gap-2.5 border-t border-os-well px-5 py-3">
          <Toggle
            tone="os"
            label="Create more tasks"
            labelClassName="text-[13px] font-semibold text-os-grey"
            checked={createMore}
            onChange={(e) => {
              setCreateMore(e.target.checked);
              writeCreateMore(e.target.checked);
            }}
          />
          <Button onClick={() => void submit()} disabled={!canSubmit(form) || busy || uploading}>
            Create task
            <span className="font-mono text-[11px] font-normal touch:hidden">{submitShortcutLabel()}</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}
