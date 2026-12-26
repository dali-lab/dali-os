import { useEffect, useMemo, useRef, useState } from "react";
import { useRevalidator, useSearchParams } from "react-router";
import { Calendar, ChevronDown, GraduationCap, User } from "lucide-react";
import { DateField } from "~/components/ui/DateField";
import { MultiSelect, Select } from "~/components/ui/floating";
import { Avatar } from "~/components/ui/Avatar";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import { boardPolicy } from "~/projects/lib/board-policy";
import { type TaskStatus } from "~/projects/lib/task-board";
import { useProgress } from "../context";
import { DeadlinePicker, buildDeadlineContext } from "../DeadlinePicker";
import { PROPERTY_CHIP, ParentChipLabel, StatusChipLabel, TASK_STATUS_OPTIONS } from "../PropertyChip";
import { useBoardFilters, useSidePanel, useSprintSelection } from "../hooks";
import { NO_OFFERING, offeringPickerOptions, thisTermOfferings } from "../offerings";
import { useNewTask } from "../new-task";
import { dueChipLabel, nextSessionCaption } from "../deadline";
import { createProjectTask } from "../task-client";
import { dayOf, sendJson, toDayIso } from "../panels/autosave";
import { DescriptionField } from "../DescriptionField";
import { NO_PARENT, parentIds, parentOptions, parentValue } from "../panels/parent";
import { flattenSprints, sprintPickerOptions, sprintTitle } from "../sprints";
import { blockedByOptions } from "../dependencies";
import { CreateDialog } from "./CreateDialog";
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

const MORE_BUTTON = "inline-flex h-7 items-center gap-1 px-1 text-sm font-semibold text-muted-foreground hover:text-foreground";
const NO_SPRINT = "none";
const OFFERING_ICON = <GraduationCap className="size-icon-sm shrink-0 text-muted-foreground" aria-hidden />;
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

  if (!state.open || state.kind !== "task" || !canEdit) return null;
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
  const { revalidate } = useRevalidator();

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
  const { parent: hasParent, domain: hasDomain, offering: hasOffering, sprints: hasSprints, githubMirror } = boardPolicy(boardKind);
  const [form, setForm] = useState<NewTaskForm>(() => {
    const filterOffering = filters.offering && thisTermOfferings(options.offerings).some((o) => o.id === filters.offering) ? filters.offering : null;
    const seed = hasOffering && state.seed.offeringId === undefined && filterOffering ? { ...state.seed, offeringId: filterOffering } : state.seed;
    const base = initialForm(seed, seedCtx);
    return hasDomain ? { ...base, domainId: autoDomain(base.assigneeIds, options.members) } : base;
  });
  const [more, setMore] = useState(false);
  const [uploading, setUploading] = useState(false);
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

  async function create(): Promise<boolean> {
    let id: string;
    try {
      id = (await createProjectTask(data.projectId, createBody(form))).id;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create the task.");
      return false;
    }
    const follow = followUpPatch(form, { hasDomain });
    if (id && follow) {
      const patched = await sendJson(`/api/tasks/${id}`, "PATCH", follow);
      if (!patched.ok) toast.error(`The task was created, but some fields were not saved. ${patched.error}`);
    }
    revalidate();
    toast.success("Task created");
    return true;
  }

  const sprintLabel = form.sprintStartsOn === null ? "No sprint" : sprintTitle(sprints.find((s) => s.startsOn === form.sprintStartsOn) ?? { number: 0 });
  const storyTitle = form.storyId ? (options.stories.find((s) => s.id === form.storyId)?.title ?? null) : null;
  const parentEpic = form.epicId ? (options.epics.find((e) => e.id === form.epicId)?.title ?? null) : null;
  const firstAssignee = options.members.find((m) => m.id === form.assigneeIds[0]);

  return (
    <CreateDialog
      noun="task"
      crumb={crumb}
      title={form.title}
      onTitleChange={(title) => patchForm({ title })}
      dirty={isDirty(form)}
      ready={canSubmit(form) && !uploading}
      onCreate={create}
      onCreateMore={() => setForm(keepChips(form))}
      onClose={close}
      description={
        <DescriptionField
          rows={1}
          ariaLabel="Description"
          placeholder="Description"
          value={form.description}
          onChange={(description) => patchForm({ description })}
          onUploadingChange={setUploading}
          variant="bare"
          className="block text-base leading-[18px] text-foreground"
        />
      }
      chips={
        <>
          <Select
            ariaLabel="Status"
            value={form.status}
            options={TASK_STATUS_OPTIONS}
            buttonClassName={PROPERTY_CHIP} bare
            trigger={<StatusChipLabel status={form.status} />}
            onChange={(next: TaskStatus) => setForm((f) => withStatus(f, next, seedCtx))}
          />
          {hasSprints && sprints.length > 0 && form.status !== "Backlog" && (
            <Select
              ariaLabel="Sprint"
              value={form.sprintStartsOn === null ? NO_SPRINT : String(form.sprintStartsOn)}
              options={sprintOptions}
              buttonClassName={PROPERTY_CHIP} bare
              trigger={
                <>
                  <Calendar className="size-icon-sm shrink-0 text-muted-foreground" aria-hidden />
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
            buttonClassName={cn(PROPERTY_CHIP, "pl-2")} bare
            renderTrigger={() => (
              <>
                {firstAssignee ? (
                  <Avatar name={firstAssignee.name} photoUrl={memberPhotos.get(firstAssignee.id) ?? null} size="xs" className="!h-[18px] !w-[18px]" />
                ) : (
                  <User className="size-icon-sm text-muted-foreground" aria-hidden />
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
              buttonClassName={PROPERTY_CHIP} bare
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
              buttonClassName={cn(PROPERTY_CHIP, "max-w-full")} bare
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
            <ChevronDown className={cn("size-icon-sm transition-transform", more && "rotate-180")} aria-hidden />
          </button>
        </>
      }
    >
        {more && (
          <div className="os-form mx-5 mb-4 flex flex-col gap-3 rounded-lg border border-border p-3">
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
            {githubMirror && options.repoUrls.length > 0 && (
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
    </CreateDialog>
  );
}
