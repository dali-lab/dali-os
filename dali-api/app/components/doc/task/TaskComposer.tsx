import { FloatingPortal, autoUpdate, offset, size, useFloating } from "@floating-ui/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFeatureFlag } from "~/components/FeatureFlags";
import { buttonClasses } from "~/components/ui/Button";
import { Calendar, GraduationCap } from "lucide-react";
import { Select, isInFloatingLayer } from "~/components/ui/floating";
import { useToast } from "~/components/ui/toast";
import { TASK_PROPERTY_CHIP, TaskDueChip, TaskOwnerChip } from "~/components/tasks/TaskFieldChips";
import { cn } from "~/lib/cn";
import { dueChipLabel } from "~/projects/progress/deadline";
import { NO_OFFERING, offeringPickerOptions } from "~/projects/progress/offerings";
import { PROPERTY_CHIP, ParentChipLabel, StatusChipLabel, StatusDot } from "~/projects/progress/PropertyChip";
import { TASK_STATUSES, TASK_STATUS_LABELS, type TaskStatus } from "~/projects/lib/task-board";
import { primeTaskCard } from "../schema/TaskMentionHoverCard";
import type { DocEditorInstance } from "../schema/build";
import { BoardPicker } from "./BoardPicker";
import { placeTaskBlock } from "./place-task-block";
import { createTask, dueDateToIso, patchTask, useProjectOptions } from "./task-api";
import {
  boardKindOf,
  composerCanSubmit,
  composerFields,
  composerHint,
  defaultDueDate,
  offeringFor,
  type TaskBlockConfig,
} from "./task-composer-state";
import { TextInput } from "~/components/ui/TextInput";

const NO_PARENT = "none";
const STATUS_OPTIONS = TASK_STATUSES.map((value) => ({
  value,
  label: TASK_STATUS_LABELS[value],
  icon: <StatusDot status={value} />,
}));
const OFFERING_ICON = <GraduationCap className="h-[13px] w-[13px] shrink-0 text-os-grey" aria-hidden />;

/** The /task composer, floated over the line it was typed on. It lives outside
 *  the editor's DOM so ProseMirror never sees its keystrokes. */
export function TaskComposer({
  editor,
  anchorId,
  config,
  onClose,
}: {
  editor: DocEditorInstance;
  anchorId: string;
  config: TaskBlockConfig;
  onClose: () => void;
}) {
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState<TaskStatus>("Todo");
  const [ownerPicked, setOwnerPicked] = useState<{ id: string; name: string } | null>(null);
  const [duePicked, setDuePicked] = useState<string | null>(null);
  const productTracking = useFeatureFlag("product-tracking");
  const [storyId, setStoryId] = useState("");
  const [projectId, setProjectId] = useState(config.projectId ?? config.defaultProjectId);
  const [offeringId, setOfferingId] = useState<string | null>(config.offeringId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const options = useProjectOptions(projectId);
  const offering = offeringFor(options, offeringId);
  const offeringKey = offering?.id ?? null;

  const kind = boardKindOf(config.projects, projectId);
  const fields = composerFields(kind);
  const team = useMemo(() => options?.members ?? [], [options]);
  const viewer = team.find((p) => p.userId === options?.viewerId);
  const owner = ownerPicked ?? (viewer ? { id: viewer.userId, name: viewer.name } : { id: "", name: "" });
  const dueDate = duePicked ?? defaultDueDate(options, offeringKey);
  const dated = status !== "Backlog";
  const canSubmit = composerCanSubmit({ title, projectId }) && Boolean(options) && !busy;
  const selectedStory = options?.stories.find((st) => st.id === storyId) ?? null;

  const roster = useMemo(
    () => team.map((p) => (p.userId === options?.viewerId ? { ...p, name: `${p.name} (you)` } : p)),
    [team, options],
  );
  const offeringOptions = useMemo(
    () =>
      offeringPickerOptions(options?.offerings, offeringKey).map((o) => (o.value === NO_OFFERING ? o : { ...o, icon: OFFERING_ICON })),
    [options, offeringKey],
  );
  const parentOptions = useMemo(
    () => [
      { value: NO_PARENT, label: "No parent" },
      ...(options?.stories ?? []).map((st) => ({ value: st.id, label: st.title, description: st.epicTitle })),
    ],
    [options],
  );

  const anchorEl = useMemo(
    () => editor.domElement?.querySelector<HTMLElement>(`[data-id="${CSS.escape(anchorId)}"]`) ?? null,
    [editor, anchorId],
  );
  const { refs, floatingStyles } = useFloating({
    elements: { reference: anchorEl },
    placement: "bottom-start",
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(({ rects }) => (anchorEl?.textContent ? 4 : -rects.reference.height)),
      size({
        apply({ rects, elements }) {
          elements.floating.style.width = `${rects.reference.width}px`;
        },
      }),
    ],
  });

  const close = () => {
    onClose();
    editor.focus();
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  const titleEmpty = useRef(true);
  titleEmpty.current = !title.trim();

  useEffect(() => {
    // A frame later: the editor reclaims focus as the slash menu closes.
    const frame = requestAnimationFrame(() => titleRef.current?.focus());
    const onPress = (e: MouseEvent) => {
      if (titleEmpty.current && !isInFloatingLayer(e.target)) closeRef.current();
    };
    document.addEventListener("mousedown", onPress);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("mousedown", onPress);
    };
  }, []);

  function pickBoard(next: string) {
    if (next === projectId) return;
    setProjectId(next);
    setOwnerPicked(null);
    setDuePicked(null);
    setStoryId("");
    setOfferingId(boardKindOf(config.projects, next) === "EducationBoard" ? config.offeringId : null);
  }

  async function submit() {
    if (!canSubmit || !projectId || !options) return;
    setBusy(true);
    setError(null);
    const label = title.trim();
    // Leaving the suggestion lets the server fill it, so the deadline stays a default that moves with the sprint.
    const day = dated && (duePicked !== null || !productTracking) ? dueDate : "";
    try {
      const { id } = await createTask({
        projectId,
        title: label,
        status,
        dueDate: day,
        assigneeId: owner.id,
        storyId: fields.parent ? storyId : "",
        offeringId: fields.offering && offeringKey ? offeringKey : "",
        sprintStartsOn: fields.sprint && dated ? options.sprint?.startsOn : undefined,
      });
      const assignees = owner.id ? [{ id: owner.id, name: team.find((p) => p.userId === owner.id)?.name ?? owner.name }] : [];
      primeTaskCard({
        id,
        title: label,
        status,
        assignee: assignees[0] ? { name: assignees[0].name } : null,
        assignees,
        dueAt: dueDateToIso(dated ? dueDate : ""),
        projectName: config.projects.find((p) => p.id === projectId)?.name ?? "",
        projectId,
        projectKind: kind,
        sprintNumber: fields.sprint && dated ? (options.sprint?.number ?? null) : null,
        offeringName: offering?.name ?? null,
      });
      placeTaskBlock(editor, anchorId, { taskId: id, projectId, label });
      onClose();
      const domainId = kind === "Standard" ? domainOf(team, owner.id) : null;
      if (domainId) {
        await patchTask(id, { domainId }).catch(() => toast.error("Task added, but the domain wasn't saved."));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't add the task.");
      setBusy(false);
    }
  }

  const hint = dated ? composerHint(options, offeringKey, duePicked !== null) : "";

  return (
    <FloatingPortal>
      <div
        ref={refs.setFloating}
        style={floatingStyles}
        role="group"
        aria-label="New task"
        data-task-composer
        className="z-50 flex flex-col gap-3 rounded-os-card border border-os-container bg-os-bg p-3 shadow-lg"
        onKeyDown={(e) => {
          if (e.key === "Escape" && e.currentTarget.contains(e.target as Node) && !e.defaultPrevented) {
            e.preventDefault();
            close();
          }
        }}
      >
        <TextInput
          ref={titleRef}
          variant="bare"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submit();
            }
          }}
          placeholder="Task title"
          aria-label="Task title"
          className="text-[15px] leading-6"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {!config.projectId && <BoardPicker projects={config.projects} value={projectId} onChange={pickBoard} />}
          <Select
            ariaLabel="Status"
            value={status}
            options={STATUS_OPTIONS}
            buttonClassName={PROPERTY_CHIP}
            trigger={<StatusChipLabel status={status} />}
            onChange={setStatus}
            insideEditor
          />
          {fields.sprint && dated && options?.sprint && (
            <span className={cn(PROPERTY_CHIP, "hover:bg-transparent")} data-chip="sprint">
              <Calendar className="h-[13px] w-[13px] shrink-0 text-os-grey" aria-hidden />
              Sprint {options.sprint.number}
            </span>
          )}
          <TaskOwnerChip
            value={owner.id}
            name={owner.name}
            roster={roster}
            rosterLabel="On this board"
            onChange={(id, name) => setOwnerPicked({ id, name: team.find((p) => p.userId === id)?.name ?? name })}
            ariaLabel="Owner"
            placeholder="Unassigned"
            className={cn("w-44", TASK_PROPERTY_CHIP)}
          />
          {fields.offering && (
            <Select
              ariaLabel="Offering"
              value={offeringKey ?? NO_OFFERING}
              options={offeringOptions}
              buttonClassName={PROPERTY_CHIP}
              trigger={
                <>
                  {OFFERING_ICON}
                  {offeringOptions.find((o) => o.value === (offeringKey ?? NO_OFFERING))?.label}
                </>
              }
              onChange={(next) => {
                setOfferingId(next === NO_OFFERING ? null : next);
              }}
              insideEditor
            />
          )}
          {fields.parent && (
            <Select
              ariaLabel="Parent"
              value={storyId || NO_PARENT}
              options={parentOptions}
              buttonClassName={cn(PROPERTY_CHIP, "max-w-full")}
              trigger={<ParentChipLabel story={selectedStory?.title ?? null} epic={selectedStory?.epicTitle ?? null} />}
              onChange={(next) => setStoryId(next === NO_PARENT ? "" : next)}
              insideEditor
            />
          )}
          {dated && (
            <TaskDueChip
              value={dueDate}
              onChange={setDuePicked}
              ariaLabel="Due date"
              className="shrink-0"
              formatValue={(value) => dueChipLabel(dueDateToIso(value))}
              buttonClassName={cn(TASK_PROPERTY_CHIP, "!w-auto")}
            />
          )}
        </div>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        <div className="flex items-center gap-2">
          <span className={cn("ml-auto pr-1.5 text-xs", error ? "text-os-danger" : "text-muted-foreground")} role={error ? "alert" : undefined}>
            {error ?? "Esc to cancel"}
          </span>
          <button type="button" onClick={() => void submit()} disabled={!canSubmit} className={buttonClasses("primary", "sm")}>
            {busy ? "Adding…" : error ? "Try again" : "Add task"}
          </button>
        </div>
      </div>
    </FloatingPortal>
  );
}

function domainOf(team: { userId: string; domainId?: string | null }[], ownerId: string): string | null {
  return team.find((p) => p.userId === ownerId)?.domainId ?? null;
}
