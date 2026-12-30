import { personOption } from "~/components/ui/PersonPicker";
import { FloatingPortal, autoUpdate, offset, size, useFloating } from "@floating-ui/react";
import { Z } from "~/components/ui/z";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "~/components/ui/Button";
import { Avatar } from "~/components/ui/Avatar";
import { Calendar, GraduationCap, User } from "lucide-react";
import { MultiSelect, Select, isInFloatingLayer } from "~/components/ui/floating";
import { useToast } from "~/components/ui/toast";
import { TASK_PROPERTY_CHIP, TaskDueChip } from "~/components/tasks/TaskFieldChips";
import { cn } from "~/lib/cn";
import { dueChipLabel } from "~/projects/progress/deadline";
import { NO_OFFERING, offeringPickerOptions } from "~/projects/progress/offerings";
import { autoDomain, ownerLabel } from "~/projects/progress/new-task/form";
import { NO_PARENT, parentIds, parentOptions, parentValue } from "~/projects/progress/panels/parent";
import { PROPERTY_CHIP, ParentChipLabel, StatusChipLabel, TASK_STATUS_OPTIONS } from "~/projects/progress/PropertyChip";
import { boardPolicy } from "~/projects/lib/board-policy";
import { type TaskStatus } from "~/projects/lib/task-board";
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
import { isComposing } from "~/components/ui/composing";
import { TextInput } from "~/components/ui/TextInput";

const OFFERING_ICON = <GraduationCap className="size-icon-sm shrink-0 text-muted-foreground" aria-hidden />;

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
  const [ownersPicked, setOwnersPicked] = useState<string[] | null>(null);
  const [duePicked, setDuePicked] = useState<string | null>(null);
  const [parent, setParent] = useState({ storyId: "", epicId: "" });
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
  const members = useMemo(() => team.map((p) => ({ id: p.userId, name: p.name, photoUrl: p.photoUrl ?? null, domainId: p.domainId ?? null })), [team]);
  const viewerId = options?.viewerId ?? "";
  const ownerIds = ownersPicked ?? (members.some((m) => m.id === viewerId) ? [viewerId] : []);
  const firstOwner = members.find((m) => m.id === ownerIds[0]);
  const dueDate = duePicked ?? defaultDueDate(options, offeringKey);
  const dated = status !== "Backlog";
  const canSubmit = composerCanSubmit({ title, projectId }) && Boolean(options) && !busy;
  const storyTitle = options?.stories.find((s) => s.id === parent.storyId)?.title ?? null;
  const epicTitle = options?.epics.find((e) => e.id === parent.epicId)?.title ?? null;

  const memberOptions = useMemo(
    () =>
      members.map((m) => ({
        ...personOption(m),
        label: m.id === viewerId ? `${m.name} (you)` : m.name,
      })),
    [members, viewerId],
  );
  const offeringOptions = useMemo(
    () =>
      offeringPickerOptions(options?.offerings, offeringKey).map((o) => (o.value === NO_OFFERING ? o : { ...o, icon: OFFERING_ICON })),
    [options, offeringKey],
  );
  const partOfOptions = useMemo(
    () => parentOptions({ epics: options?.epics ?? [], stories: options?.stories ?? [] }),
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
    setOwnersPicked(null);
    setDuePicked(null);
    setParent({ storyId: "", epicId: "" });
    setOfferingId(boardKindOf(config.projects, next) === "EducationBoard" ? config.offeringId : null);
  }

  async function submit() {
    if (!canSubmit || !projectId || !options) return;
    setBusy(true);
    setError(null);
    const label = title.trim();
    // Leaving the suggestion lets the server fill it, so the deadline stays a default that moves with the sprint.
    const day = dated && duePicked !== null ? dueDate : "";
    try {
      const { id } = await createTask({
        projectId,
        title: label,
        status,
        dueDate: day,
        assigneeIds: ownerIds,
        ...(fields.parent ? parent : {}),
        offeringId: fields.offering && offeringKey ? offeringKey : "",
        sprintStartsOn: fields.sprint && dated ? options.sprint?.startsOn : undefined,
      });
      const assignees = ownerIds.flatMap((ownerId) => members.filter((m) => m.id === ownerId).map(({ id: userId, name }) => ({ id: userId, name })));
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
      const domainId = boardPolicy(kind).domain ? autoDomain(ownerIds, members) : "";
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
        className={cn(Z.modal, "flex flex-col gap-3 rounded-os-card border border-border bg-popover p-3 shadow-lg")}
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
            if (isComposing(e)) return;
            if (e.key === "Enter") {
              e.preventDefault();
              void submit();
            }
          }}
          placeholder="Task title"
          aria-label="Task title"
          className="text-base leading-6"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {!config.projectId && <BoardPicker projects={config.projects} value={projectId} onChange={pickBoard} />}
          <Select
            ariaLabel="Status"
            value={status}
            options={TASK_STATUS_OPTIONS}
            buttonClassName={PROPERTY_CHIP} bare
            trigger={<StatusChipLabel status={status} />}
            onChange={setStatus}
            insideEditor
          />
          {fields.sprint && dated && options?.sprint && (
            <span className={cn(PROPERTY_CHIP, "hover:bg-transparent")} data-chip="sprint">
              <Calendar className="size-icon-sm shrink-0 text-muted-foreground" aria-hidden />
              Sprint {options.sprint.number}
            </span>
          )}
          <MultiSelect
            ariaLabel="Assignee"
            values={ownerIds}
            options={memberOptions}
            chips={false}
            buttonClassName={cn(PROPERTY_CHIP, "pl-2")} bare
            renderTrigger={() => (
              <>
                {firstOwner ? <Avatar name={firstOwner.name} photoUrl={firstOwner.photoUrl} size="xs" /> : <User className="size-icon-sm text-muted-foreground" aria-hidden />}
                {ownerLabel(ownerIds, members, viewerId)}
              </>
            )}
            onChange={setOwnersPicked}
            insideEditor
          />
          {fields.offering && (
            <Select
              ariaLabel="Offering"
              value={offeringKey ?? NO_OFFERING}
              options={offeringOptions}
              buttonClassName={PROPERTY_CHIP} bare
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
              ariaLabel="Part of"
              searchable
              searchPlaceholder="Search epics and stories"
              value={parentValue(parent)}
              options={partOfOptions}
              buttonClassName={cn(PROPERTY_CHIP, "max-w-full")} bare
              trigger={<ParentChipLabel story={storyTitle} epic={epicTitle} />}
              onChange={(next) => setParent(parentIds(next === NO_PARENT ? "" : next, options?.stories ?? []))}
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
          <span className={cn("ml-auto pr-1.5 text-xs", error ? "text-destructive" : "text-muted-foreground")} role={error ? "alert" : undefined}>
            {error ?? "Esc to cancel"}
          </span>
          <Button pending={busy} onClick={() => void submit()} disabled={!canSubmit}>
            {error ? "Try again" : "Add task"}
          </Button>
        </div>
      </div>
    </FloatingPortal>
  );
}
