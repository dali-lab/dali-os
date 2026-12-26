import { useEffect, useRef, useState, type CSSProperties, useId, type ReactNode } from "react";
import {
  DndContext,
  DragOverlay,
  useDraggable,
  useDroppable,
  type Announcements,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  AlertTriangle,
  ChevronDown,
  FileText,
  Folder,
  GripVertical,
  ListChecks,
  Maximize2,
  PlayCircle,
  Plus,
  Presentation,
  Trash2,
  X,
} from "lucide-react";
import { buttonClasses } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { Select } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { Pill } from "~/components/ui/Pill";
import { TextArea } from "~/components/ui/TextArea";
import { TextInput } from "~/components/ui/TextInput";
import { cn } from "~/lib/cn";
import { getLabInfo, hasSlides, moduleItemCount, moduleTitle, richDocHas, richDocWordCount, slidesLabel } from "~/journeys/lib/journey";
import {
  addDependency,
  canAddDependency,
  createPage,
  removeDependency,
  removeModule,
  updateModule,
} from "~/journeys/lib/journey-edit";
import type { JourneyIssue } from "~/journeys/lib/journey-validation";
import type { Journey, JourneyModule, LessonPage } from "~/journeys/lib/types";
import { useSlideSortSensors } from "~/components/slides/collab/drag-sensors";
import { SectionLabel } from "../ModuleListView";
import { FullscreenEditor } from "./FullscreenEditor";
import { LabTab } from "./LabTab";
import { QuizTab } from "./QuizTab";
import { SlidesTab } from "./SlidesTab";
import { PageDocumentWorkspace } from "./pages/PageDocumentWorkspace";
import { applyDrop, dndId, moduleListCollision, moduleOf, parseDndId } from "./module-dnd";
import type { ModuleSlot } from "~/journeys/lib/journey-edit";

type Panel = "slides" | "lab" | "quiz";
const ICON = "size-icon";

type DragBits = Pick<ReturnType<typeof useDraggable>, "attributes" | "listeners" | "setActivatorNodeRef">;

function DragHandle({ drag, label, className }: { drag: DragBits; label: string; className?: string }) {
  return (
    <button
      type="button"
      ref={drag.setActivatorNodeRef}
      {...drag.attributes}
      {...drag.listeners}
      aria-label={label}
      className={cn(
        "grid shrink-0 cursor-grab touch-none place-items-center rounded-md text-os-muted transition-colors hover:text-muted-foreground active:cursor-grabbing",
        className,
      )}
    >
      <GripVertical className="size-icon-sm" aria-hidden />
    </button>
  );
}

function Row({
  icon,
  kind,
  children,
  actions,
  drag,
  dragLabel,
  rowRef,
  style,
  dragging,
}: {
  icon: ReactNode;
  kind: string;
  children: ReactNode;
  actions?: ReactNode;
  drag?: DragBits;
  dragLabel?: string;
  rowRef?: (el: HTMLElement | null) => void;
  style?: CSSProperties;
  dragging?: boolean;
}) {
  return (
    <div
      ref={rowRef}
      style={style}
      className={cn(
        "group flex items-center gap-3 rounded-os-item px-2 py-1.5 text-sm transition-colors hover:bg-os-hover focus-within:bg-os-hover",
        drag && "-ml-5 pl-0",
        dragging && "opacity-40",
      )}
    >
      {drag && (
        <DragHandle
          drag={drag}
          label={dragLabel ?? "Drag to move"}
          className="h-5 w-5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 touch:opacity-100"
        />
      )}
      <span className="shrink-0 text-os-muted">{icon}</span>
      <span className="shrink-0 font-semibold text-foreground">{kind}:</span>
      <span className="flex min-w-0 flex-1 items-center gap-2">{children}</span>
      <span className="flex shrink-0 items-center gap-0.5">{actions}</span>
    </div>
  );
}

function SortablePageRow(props: Omit<Parameters<typeof Row>[0], "drag" | "rowRef" | "style" | "dragging"> & { pageId: string }) {
  const { pageId, ...rest } = props;
  const sortable = useSortable({ id: dndId.page(pageId) });
  return (
    <Row
      {...rest}
      drag={sortable}
      dragLabel="Drag to move page"
      rowRef={sortable.setNodeRef}
      style={{ transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition }}
      dragging={sortable.isDragging}
    />
  );
}

function SlotRow(props: Omit<Parameters<typeof Row>[0], "drag" | "rowRef" | "dragging"> & { slot: ModuleSlot; moduleId: string }) {
  const { slot, moduleId, ...rest } = props;
  const draggable = useDraggable({ id: dndId.slot(slot, moduleId) });
  return <Row {...rest} drag={draggable} dragLabel={`Drag to move ${slot}`} rowRef={draggable.setNodeRef} dragging={draggable.isDragging} />;
}

function DropZone({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id });
  return (
    <section ref={setNodeRef} aria-label={label}>
      {children}
    </section>
  );
}

function AddRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={buttonClasses("ghost", "sm", "mt-1")}>
      <Plus className="size-icon-sm" aria-hidden />
      {label}
    </button>
  );
}

function ModuleCard({
  index,
  journey,
  mod,
  issues,
  change,
  onChange,
  dropTarget,
  show,
}: {
  index: number;
  journey: Journey;
  mod: JourneyModule;
  issues: JourneyIssue[];
  change?: "Added" | "Edited";
  onChange: (fn: (j: Journey) => Journey) => void;
  dropTarget: boolean;
  /** A new object each time this card should open and come into view. */
  show: { id: string } | null;
}) {
  const dialog = useDialog();
  const sortable = useSortable({ id: dndId.module(mod.id) });
  const [open, setOpen] = useState(true);
  const titleRef = useRef<HTMLInputElement>(null);
  const shown = useRef<{ id: string } | null>(null);
  useEffect(() => {
    if (!show || shown.current === show) return;
    shown.current = show;
    setOpen(true);
    titleRef.current?.scrollIntoView({ block: "center" });
    titleRef.current?.focus({ preventScroll: true });
  }, [show]);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [pagesOpenAt, setPagesOpenAt] = useState<string | null | undefined>(undefined);
  const update = (fn: (m: JourneyModule) => JourneyModule) => onChange((d) => updateModule(d, mod.id, fn));
  const setPages = (fn: (pages: LessonPage[]) => LessonPage[]) => update((m) => ({ ...m, pages: fn(m.pages) }));
  const togglePanel = (p: Panel) => setPanel((cur) => (cur === p ? null : p));
  const count = moduleItemCount(mod);
  const lab = getLabInfo(mod);
  const prerequisites = mod.dependsOn.map((id) => journey.modules.find((m) => m.id === id)).filter((m): m is JourneyModule => Boolean(m));
  const candidates = journey.modules.filter((m) => canAddDependency(journey, mod.id, m.id));

  const deletePage = async (page: LessonPage) => {
    const ok = await dialog.confirm({
      title: `Delete ${page.title.trim() || "this page"}?`,
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (ok) setPages((ps) => ps.filter((p) => p.id !== page.id));
    return ok;
  };

  const deleteModule = async () => {
    const ok = await dialog.confirm({
      title: `Delete ${moduleTitle(mod)}?`,
      description: "Its pages, slides, lab and quiz go with it. Modules that built on it lose that prerequisite.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (ok) onChange((d) => removeModule(d, mod.id));
  };

  const addPage = () => {
    const p = createPage();
    setPages((ps) => [...ps, p]);
    setPagesOpenAt(p.id);
  };

  const panelBody = (p: Panel) => (
    <div className="border border-border bg-os-well mt-2 rounded-os-item p-4">
      {p === "slides" && <SlidesTab module={mod} onChange={update} />}
      {p === "lab" && <LabTab module={mod} onChange={update} />}
      {p === "quiz" && <QuizTab module={mod} onChange={update} />}
    </div>
  );

  return (
    <li
      ref={sortable.setNodeRef}
      style={{ transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition }}
      className={cn(
        "overflow-hidden border border-border bg-card rounded-os-card transition-shadow",
        sortable.isDragging && "opacity-40",
        dropTarget && "ring-2 ring-ring",
      )}
    >
      <div className="flex items-center gap-4 px-2 py-2 pr-5">
        <DragHandle drag={sortable} label={`Drag to reorder ${moduleTitle(mod)}`} className="-mr-3 h-10 w-5" />
        <IconButton
          label={`${open ? "Collapse" : "Expand"} ${moduleTitle(mod)}`}
          icon={ChevronDown}
          size="md"
          iconClassName={cn("transition-transform", !open && "-rotate-90")}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        />
        <span className="w-6 shrink-0 text-center text-sm font-semibold tabular-nums text-muted-foreground">{index + 1}</span>
        <span className="h-6 w-px shrink-0 bg-muted" aria-hidden />
        <TextInput
          ref={titleRef}
          variant="bare"
          aria-label="Module title"
          value={mod.title}
          placeholder="Untitled module"
          onChange={(e) => update((m) => ({ ...m, title: e.target.value }))}
          className="min-w-0 flex-1 text-sm font-semibold"
        />
        {change && <Pill>{change}</Pill>}
        <span className="shrink-0 text-xs text-muted-foreground max-sm:hidden">
          {count} {count === 1 ? "item" : "items"}
        </span>
        {issues.length > 0 && (
          <span title={issues.map((i) => i.message).join("\n")} className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-os-amber">
            <AlertTriangle className="size-icon-sm" aria-hidden />
            {issues.length}
          </span>
        )}
      </div>

      {open && (
        <div className="space-y-5 border-t border-border px-4 pb-4 pt-3">
          <div className="space-y-2 px-2">
            <TextArea
              variant="bare"
              autosize
              rows={1}
              aria-label="Module summary"
              value={mod.summary}
              placeholder="Add a summary learners see on the map"
              onChange={(e) => update((m) => ({ ...m, summary: e.target.value }))}
              className="w-full text-sm leading-5 text-muted-foreground"
            />
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
              <label className="flex items-center gap-2">
                <span>Time</span>
                <TextInput
                  variant="bare"
                  aria-label="Estimated time"
                  value={mod.duration}
                  placeholder="20 min"
                  chars={8}
                  onChange={(e) => update((m) => ({ ...m, duration: e.target.value }))}
                  className="text-foreground"
                />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <span>Requires</span>
                {prerequisites.length === 0 && <span className="text-os-muted">nothing</span>}
                {prerequisites.map((p) => (
                  <span key={p.id} className="inline-flex items-center gap-1 rounded-full bg-muted py-0.5 pl-2.5 pr-1 text-xs text-foreground">
                    {moduleTitle(p)}
                    <IconButton
                      label={`Remove ${moduleTitle(p)} as a prerequisite`}
                      icon={X}
                      onClick={() => onChange((d) => removeDependency(d, mod.id, p.id))}
                    />
                  </span>
                ))}
                {candidates.length > 0 && (
                  <Select
                    ariaLabel="Add a prerequisite"
                    placeholder="Add"
                    value=""
                    options={candidates.map((c) => ({ value: c.id, label: moduleTitle(c) }))}
                    onChange={(prereq: string) => prereq && onChange((d) => addDependency(d, mod.id, prereq))}
                  />
                )}
              </div>
            </div>
          </div>

          <DropZone id={dndId.zone("content", mod.id)} label="Content">
            <SectionLabel>Content</SectionLabel>
            <SortableContext items={mod.pages.map((p) => dndId.page(p.id))} strategy={verticalListSortingStrategy}>
            {mod.pages.map((page) => (
              <SortablePageRow
                key={page.id}
                pageId={page.id}
                icon={richDocHas(page.content, "video") ? <PlayCircle className={ICON} aria-hidden /> : <FileText className={ICON} aria-hidden />}
                kind="Page"
                actions={
                  <>
                    <span className="mr-1 text-xs text-os-muted">{richDocWordCount(page.content)} words</span>
                    <IconButton label="Open page editor" icon={Maximize2} onClick={() => setPagesOpenAt(page.id)} />
                    <IconButton label="Delete page" icon={Trash2} tone="destructive" onClick={() => deletePage(page)} />
                  </>
                }
              >
                <TextInput
                  variant="bare"
                  aria-label="Page title"
                  value={page.title}
                  placeholder="Untitled page"
                  onChange={(e) => setPages((ps) => ps.map((p) => (p.id === page.id ? { ...p, title: e.target.value } : p)))}
                  className="w-full min-w-0"
                />
              </SortablePageRow>
            ))}
            </SortableContext>
            <AddRow label="Add page" onClick={addPage} />
            {hasSlides(mod) ? (
              <>
                <SlotRow
                  slot="slides"
                  moduleId={mod.id}
                  icon={<Presentation className={ICON} aria-hidden />}
                  kind="Slides"
                  actions={
                    <button type="button" onClick={() => togglePanel("slides")} aria-expanded={panel === "slides"} className={buttonClasses("ghost", "sm")}>
                      {panel === "slides" ? "Done" : "Edit"}
                    </button>
                  }
                >
                  <span className="truncate text-foreground">{slidesLabel(mod)}</span>
                </SlotRow>
                {panel === "slides" && panelBody("slides")}
              </>
            ) : (
              <>
                <AddRow label="Add slides" onClick={() => togglePanel("slides")} />
                {panel === "slides" && panelBody("slides")}
              </>
            )}
          </DropZone>

          <DropZone id={dndId.zone("assignments", mod.id)} label="Assignments">
            <SectionLabel>Assignments</SectionLabel>
            {lab ? (
              <>
                <SlotRow
                  slot="lab"
                  moduleId={mod.id}
                  icon={<Folder className={ICON} aria-hidden />}
                  kind="Assignment"
                  actions={
                    <button type="button" onClick={() => togglePanel("lab")} aria-expanded={panel === "lab"} className={buttonClasses("ghost", "sm")}>
                      {panel === "lab" ? "Done" : "Edit"}
                    </button>
                  }
                >
                  <span className="truncate text-foreground">{lab.title}</span>
                  <span className="shrink-0 text-xs text-os-muted">{lab.meta}</span>
                </SlotRow>
                {panel === "lab" && panelBody("lab")}
              </>
            ) : (
              <>
                <AddRow label="Add a lab" onClick={() => togglePanel("lab")} />
                {panel === "lab" && panelBody("lab")}
              </>
            )}
            {mod.quiz ? (
              <>
                <SlotRow
                  slot="quiz"
                  moduleId={mod.id}
                  icon={<ListChecks className={ICON} aria-hidden />}
                  kind="Quiz"
                  actions={
                    <button type="button" onClick={() => togglePanel("quiz")} aria-expanded={panel === "quiz"} className={buttonClasses("ghost", "sm")}>
                      {panel === "quiz" ? "Done" : "Edit"}
                    </button>
                  }
                >
                  <span className="truncate text-foreground">{mod.quiz.title}</span>
                  <span className="shrink-0 text-xs text-os-muted">{mod.quiz.questions.length} questions</span>
                </SlotRow>
                {panel === "quiz" && panelBody("quiz")}
              </>
            ) : (
              <>
                <AddRow label="Add a quiz" onClick={() => togglePanel("quiz")} />
                {panel === "quiz" && panelBody("quiz")}
              </>
            )}
          </DropZone>

          <div className="flex justify-end px-2">
            <button type="button" onClick={deleteModule} className={buttonClasses("ghost", "md")}>
              <Trash2 className="size-icon-sm" aria-hidden />
              Delete module
            </button>
          </div>
        </div>
      )}

      <FullscreenEditor
        open={pagesOpenAt !== undefined}
        title={`${moduleTitle(mod)} · Pages`}
        subtitle="Changes save to your draft as you type"
        onClose={() => setPagesOpenAt(undefined)}
      >
        <PageDocumentWorkspace pages={mod.pages} initialPageId={pagesOpenAt ?? null} onChangePages={setPages} onDeletePage={deletePage} />
      </FullscreenEditor>
    </li>
  );
}

function dragLabel(journey: Journey, id: UniqueIdentifier): string {
  const ref = parseDndId(id);
  if (!ref) return "";
  if (ref.kind === "page") {
    const page = journey.modules.flatMap((m) => m.pages).find((p) => p.id === ref.pageId);
    return page?.title.trim() || "Untitled page";
  }
  const mod = journey.modules.find((m) => m.id === ref.moduleId);
  if (!mod) return "";
  if (ref.kind !== "slot") return moduleTitle(mod);
  if (ref.slot === "slides") return slidesLabel(mod);
  if (ref.slot === "quiz") return mod.quiz?.title || "Quiz";
  return getLabInfo(mod)?.title || "Assignment";
}

/** The editor's list layout: every module is an outlined card you edit in place. Modules, pages, slides, labs and quizzes drag to reorder or move between modules. */
export function EditorModuleList({
  journey,
  issues,
  changes = {},
  moduleToShow = null,
  onChange,
}: {
  journey: Journey;
  issues: JourneyIssue[];
  /** What a live journey's draft changed, by module. */
  changes?: Record<string, "Added" | "Edited">;
  moduleToShow?: { id: string } | null;
  onChange: (fn: (j: Journey) => Journey) => void;
}) {
  const contextId = useId();
  const sensors = useSlideSortSensors(4);
  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null);
  const [dropModuleId, setDropModuleId] = useState<string | null>(null);

  if (journey.modules.length === 0) {
    return <p className="px-4 py-3 text-sm text-muted-foreground">No modules yet. Add the first one.</p>;
  }

  const reset = () => {
    setActiveId(null);
    setDropModuleId(null);
  };
  const onDragStart = (e: DragStartEvent) => setActiveId(e.active.id);
  const onDragOver = (e: DragOverEvent) => {
    const active = parseDndId(e.active.id);
    if (!active || active.kind === "module") return setDropModuleId(null);
    const target = moduleOf(journey, parseDndId(e.over?.id));
    setDropModuleId(target && target !== moduleOf(journey, active) ? target : null);
  };
  const onDragEnd = (e: DragEndEvent) => {
    reset();
    if (e.over) onChange((j) => applyDrop(j, e.active.id, e.over!.id));
  };
  const name = (id: UniqueIdentifier) => dragLabel(journey, id);
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${name(active.id)}.`,
    onDragOver: ({ active, over }) => (over ? `${name(active.id)} is over ${name(over.id)}.` : `${name(active.id)} is not over a drop target.`),
    onDragEnd: ({ active, over }) => (over ? `Dropped ${name(active.id)} on ${name(over.id)}.` : `Dropped ${name(active.id)}.`),
    onDragCancel: ({ active }) => `Stopped moving ${name(active.id)}.`,
  };

  return (
    <DndContext
      id={contextId}
      sensors={sensors}
      collisionDetection={moduleListCollision}
      accessibility={{ announcements }}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={reset}
    >
      <SortableContext items={journey.modules.map((m) => dndId.module(m.id))} strategy={verticalListSortingStrategy}>
        <ol className="space-y-5">
          {journey.modules.map((mod, i) => (
            <ModuleCard
              key={mod.id}
              index={i}
              journey={journey}
              mod={mod}
              issues={issues.filter((x) => x.moduleId === mod.id)}
              change={changes[mod.id]}
              onChange={onChange}
              dropTarget={dropModuleId === mod.id}
              show={moduleToShow?.id === mod.id ? moduleToShow : null}
            />
          ))}
        </ol>
      </SortableContext>
      <DragOverlay dropAnimation={null}>
        {activeId != null && (
          <div className="flex items-center gap-2 border border-border bg-card rounded-os-item px-3 py-2 text-sm font-semibold text-foreground shadow-lg">
            <GripVertical className="size-icon-sm text-os-muted" aria-hidden />
            {name(activeId)}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
