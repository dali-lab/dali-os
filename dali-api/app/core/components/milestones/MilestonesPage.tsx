import { quoted } from "~/lib/confirm-copy";
import { PageTitle } from "~/components/PageTitle";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, useFetcher, useNavigate, useSearchParams, useSubmit } from "react-router";
import { useToast } from "~/components/ui/toast";
import { taskHref } from "~/lib/task-href";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronLeft, ChevronRight, GripVertical, MoreHorizontal, Plus } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { NoMilestones, NothingForWeek, TermNotSetUp } from "./MilestonesEmptyStates";
import { AudiencePicker, type Named, type Owner } from "./AudiencePicker";
import { ChecklistProgress } from "./ChecklistProgress";
import { ItemChecklist } from "./ItemChecklist";
import { SideCards } from "./SideCards";
import { RAISED, RAISED_SHADOW } from "./surfaces";
import { ItemNotes, REMOVE_NOTES_CONFIRM } from "./ItemNotes";
import { DeadlineField, ITEM_CONTROL_CLASS } from "./DeadlineField";
import { IconButton } from "~/components/ui/IconButton";
import { useDialog } from "~/components/ui/dialog";
import { Menu, MenuItem } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
import {
  MILESTONE_WEEKS,
  audienceOf,
  goesToProjects,
  projectProgress,
  itemsFor,
  notesBlocks,
  reorder,
  stepWeek,
  titleLineClamp,
  weekRange,
  weekSummary,
  type MeetingNoteLink,
  type MilestoneItem,
  type MilestoneKind,
} from "~/core/lib/milestones";
import { TextInput } from "~/components/ui/TextInput";
import { InlineEdit } from "~/components/ui/InlineEdit";

type TermInfo = { id: string; code: string; label: string; startMs: number; endMs: number };
type Member = Owner;
type Choices = { members: Member[]; groups: Named[]; projects: Named[] };

export type MilestonesPageData = {
  terms: TermInfo[];
  term: TermInfo | null;
  prevCode: string | null;
  nextCode?: string | null;
  nextExists?: boolean;
  items?: MilestoneItem[];
  members?: Member[];
  groups?: Named[];
  projects?: Named[];
  meetingNotes?: MeetingNoteLink[];
  currentWeek?: number | null;
  selectedWeek?: number;
  previousTerm?: { code: string; label: string } | null;
  previousTermItems?: MilestoneItem[];
  missingLabel: string | null;
  isAdmin: boolean;
};

const DATE_FMT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const fmt = (ms: number) => DATE_FMT.format(new Date(ms));
const weekName = (w: number) => `W${w}`;
const weekId = (w: number) => `week:${w}`;

type Send = (fields: Record<string, string | string[]>) => void;

type TaskboardResult = { ok?: boolean; taskId?: string; error?: string };

function useAddToTaskboard(id: string): () => void {
  const fetcher = useFetcher<TaskboardResult>();
  const toast = useToast();
  const navigate = useNavigate();
  const handled = useRef<TaskboardResult | undefined>(undefined);
  useEffect(() => {
    const result = fetcher.data;
    if (fetcher.state !== "idle" || !result || handled.current === result) return;
    handled.current = result;
    const taskId = result.taskId;
    if (taskId) {
      toast.success("Added to the Core taskboard.", {
        actions: [
          { label: "Open task", onClick: () => navigate(taskHref({ id: taskId, projectId: "", projectKind: "CoreBoard" })) },
        ],
      });
    } else if (result.error) {
      toast.error(result.error);
    }
  }, [fetcher.state, fetcher.data, toast, navigate]);
  return () => fetcher.submit({ intent: "to-taskboard", id }, { method: "post" });
}

function useSend(): Send {
  const submit = useSubmit();
  const counter = useRef(0);
  return (fields) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) {
      if (Array.isArray(v)) v.forEach((x) => form.append(k, x));
      else form.set(k, v);
    }
    counter.current += 1;
    submit(form, { method: "post", navigate: false, fetcherKey: `ms-${counter.current}` });
  };
}

export function MilestonesPage({ page }: { page: MilestonesPageData }) {
  return (
    <div className="flex flex-col gap-6">
      <PageTitle hidden>Milestones</PageTitle>
      <TermToolbar page={page} />
      {page.term ? (
        <TermBody key={page.term.id} page={page} />
      ) : (
        <div className={cn(RAISED, "rounded-os-card")}>
          <TermNotSetUp label={page.missingLabel} />
        </div>
      )}
    </div>
  );
}

function TermToolbar({ page }: { page: MilestonesPageData }) {
  const [params] = useSearchParams();
  const to = (code: string | null | undefined) => {
    const next = new URLSearchParams(params);
    next.delete("week");
    if (code) next.set("term", code);
    return `?${next.toString()}`;
  };
  const term = page.term;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex items-center gap-1">
        {page.prevCode ? (
          <Link to={to(page.prevCode)} aria-label="Previous term" className="rounded-md p-1.5 text-muted-foreground hover:bg-os-hover">
            <ChevronLeft className="size-icon" aria-hidden />
          </Link>
        ) : (
          <span className="p-1.5 text-os-muted">
            <ChevronLeft className="size-icon" aria-hidden />
          </span>
        )}
        <span className="min-w-24 text-center text-lg font-semibold text-foreground">
          {term ? term.label : page.missingLabel}
        </span>
        {term && page.nextCode ? (
          <Link to={to(page.nextCode)} aria-label="Next term" className="rounded-md p-1.5 text-muted-foreground hover:bg-os-hover">
            <ChevronRight className="size-icon" aria-hidden />
          </Link>
        ) : (
          <span className="p-1.5 text-os-muted">
            <ChevronRight className="size-icon" aria-hidden />
          </span>
        )}
      </div>
      {term && (
        <span className="text-sm text-muted-foreground">
          {fmt(term.startMs)} to {fmt(term.endMs)}
        </span>
      )}
    </div>
  );
}

const collision: CollisionDetection = (args) => {
  const within = pointerWithin(args).filter((c) => String(c.id).startsWith("week:"));
  return within.length > 0 ? within : closestCenter(args);
};

function TermBody({ page }: { page: MilestonesPageData }) {
  const term = page.term!;
  const send = useSend();
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<MilestoneItem[]>(page.items ?? []);
  useEffect(() => setItems(page.items ?? []), [page.items]);
  const selected = (() => {
    const raw = params.get("week");
    const n = raw !== null && /^\d+$/.test(raw) ? Number(raw) : NaN;
    return n >= 0 && n <= 10 ? n : (page.selectedWeek ?? 0);
  })();
  const selectWeek = (w: number) => {
    const next = new URLSearchParams(params);
    next.set("week", String(w));
    setParams(next, { replace: true, preventScrollReset: true });
  };
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const [blank, setBlank] = useState(false);
  const empty = items.length === 0 && !blank;

  function onDragEnd(e: DragEndEvent) {
    const activeId = String(e.active.id);
    const overId = e.over ? String(e.over.id) : null;
    const dragged = items.find((i) => i.id === activeId);
    if (!dragged || !overId) return;
    if (overId.startsWith("week:")) {
      const toWeek = Number(overId.slice(5));
      if (toWeek === dragged.week) return;
      const end = itemsFor(items, toWeek, dragged.kind).length;
      setItems((cur) => cur.map((i) => (i.id === activeId ? { ...i, week: toWeek, position: end } : i)));
      send({ intent: "move", id: activeId, toWeek: String(toWeek) });
      return;
    }
    const over = items.find((i) => i.id === overId);
    if (!over || over.id === dragged.id || over.week !== dragged.week || over.kind !== dragged.kind) return;
    const section = itemsFor(items, dragged.week, dragged.kind);
    const toIndex = section.findIndex((i) => i.id === over.id);
    const next = reorder(section, dragged.id, toIndex);
    const positions = new Map(next.map((i, idx) => [i.id, idx]));
    setItems((cur) => cur.map((i) => (positions.has(i.id) ? { ...i, position: positions.get(i.id)! } : i)));
    send({ intent: "move", id: dragged.id, toWeek: String(dragged.week), toPosition: String(toIndex) });
  }

  const sorted = useMemo(
    () => [...items].sort((a, b) => a.week - b.week || a.position - b.position),
    [items],
  );

  return (
    <DndContext sensors={sensors} collisionDetection={collision} onDragEnd={onDragEnd}>
      <div className="flex flex-col gap-5">
        {empty && (
          <div className={cn(RAISED, "rounded-os-card")}>
            <NoMilestones
              termLabel={term.label}
              actions={
                <>
                  {page.previousTerm && (
                    <Button onClick={() => send({ intent: "fill", termId: term.id })}>
                      Fill from last term
                    </Button>
                  )}
                  <Button variant="secondary" onClick={() => setBlank(true)}>
                    Start blank
                  </Button>
                </>
              }
            />
          </div>
        )}
        <WeekStrip
          term={term}
          items={sorted}
          currentWeek={page.currentWeek ?? null}
          selected={selected}
          onSelect={selectWeek}
        />
        <div key={selected} className="os-enter-rise grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <WeekDetail
            term={term}
            week={selected}
            items={sorted}
            choices={{ members: page.members ?? [], groups: page.groups ?? [], projects: page.projects ?? [] }}
            send={send}
          />
          <SideCards page={page} week={selected} items={sorted} onSelect={selectWeek} />
        </div>
      </div>
    </DndContext>
  );
}

const INSET =
  "bg-[color-mix(in_srgb,var(--color-os-well)_40%,var(--color-os-bg))] shadow-[0_1px_2px_color-mix(in_srgb,var(--color-os-shadow)_90%,transparent),0_4px_12px_-6px_var(--color-os-shadow)]";
const CARD_CHIP =
  "bg-[color-mix(in_srgb,var(--color-os-fg)_10%,transparent)] shadow-[0_1px_2px_color-mix(in_srgb,var(--color-os-shadow)_80%,transparent)]";

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function WeekStrip({
  term,
  items,
  currentWeek,
  selected,
  onSelect,
}: {
  term: TermInfo;
  items: MilestoneItem[];
  currentWeek: number | null;
  selected: number;
  onSelect: (week: number) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const cards = useRef(new Map<number, HTMLButtonElement>());
  const hasScrolled = useRef(false);
  const [edges, setEdges] = useState({ left: false, right: false });

  const measure = () => {
    const el = scroller.current;
    if (!el) return;
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  };

  useEffect(() => {
    const el = scroller.current;
    const card = cards.current.get(selected);
    if (!el || !card) return;
    const left = card.offsetLeft - (el.clientWidth - card.offsetWidth) / 2;
    const smooth = hasScrolled.current && !prefersReducedMotion();
    el.scrollTo({ left, behavior: smooth ? "smooth" : "auto" });
    hasScrolled.current = true;
    measure();
  }, [selected]);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  const page = (dir: -1 | 1) => {
    const el = scroller.current;
    if (!el) return;
    el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  };

  const onKeyDown = (e: KeyboardEvent, week: number) => {
    const next = stepWeek(week, e.key);
    if (next === null) return;
    e.preventDefault();
    onSelect(next);
    cards.current.get(next)?.focus({ preventScroll: true });
  };

  const fade = "pointer-events-none absolute inset-y-0 z-10 flex items-center px-1 transition-opacity duration-open";
  return (
    <div className="relative">
      <div
        ref={scroller}
        onScroll={measure}
        role="group"
        aria-label="Weeks"
        className="relative -mx-1 -mb-6 -mt-2 flex snap-x snap-proximity gap-2 overflow-x-auto scroll-px-2 px-1 pb-6 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {MILESTONE_WEEKS.map((w) => (
          <WeekCard
            key={w}
            week={w}
            term={term}
            items={items}
            isCurrent={currentWeek === w}
            isSelected={selected === w}
            onSelect={() => onSelect(w)}
            onKeyDown={(e) => onKeyDown(e, w)}
            cardRef={(node) => {
              if (node) cards.current.set(w, node);
              else cards.current.delete(w);
            }}
          />
        ))}
      </div>
      <div
        className={cn(fade, "left-0 justify-start", edges.left ? "opacity-100" : "opacity-0")}
      >
        {edges.left && (
          <IconButton label="Earlier weeks" icon={ChevronLeft} onClick={() => page(-1)} className={cn(RAISED, "pointer-events-auto rounded-full")} />
        )}
      </div>
      <div
        className={cn(fade, "right-0 justify-end", edges.right ? "opacity-100" : "opacity-0")}
      >
        {edges.right && (
          <IconButton label="Later weeks" icon={ChevronRight} onClick={() => page(1)} className={cn(RAISED, "pointer-events-auto rounded-full")} />
        )}
      </div>
    </div>
  );
}

function WeekCard({
  week,
  term,
  items,
  isCurrent,
  isSelected,
  onSelect,
  onKeyDown,
  cardRef,
}: {
  week: number;
  term: TermInfo;
  items: MilestoneItem[];
  isCurrent: boolean;
  isSelected: boolean;
  onSelect: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
  cardRef: (node: HTMLButtonElement | null) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: weekId(week) });
  const summary = weekSummary(items, week);
  const { startMs } = weekRange(term, week);
  const clamp = titleLineClamp(summary.titles.length) === 4 ? "line-clamp-4" : "line-clamp-2";
  return (
    <button
      ref={(node) => {
        setNodeRef(node);
        cardRef(node);
      }}
      type="button"
      onClick={onSelect}
      onKeyDown={onKeyDown}
      aria-pressed={isSelected}
      aria-current={isCurrent ? "date" : undefined}
      aria-label={`Week ${week}`}
      tabIndex={isSelected ? 0 : -1}
      className={cn(
        "group flex min-h-32 w-48 shrink-0 snap-start flex-col gap-1.5 rounded-os-card border p-2.5 text-left",
        "border",
        RAISED_SHADOW,
        "transition-[background-color,border-color,box-shadow,transform] duration-open",
        "motion-safe:hover:-translate-y-0.5 motion-safe:active:scale-[0.98] hover:shadow-[inset_0_1px_0_color-mix(in_srgb,white_55%,transparent),0_2px_4px_var(--color-os-shadow),0_14px_28px_-12px_var(--color-os-shadow)]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        isCurrent
          ? "border-os-accent-ink"
          : isSelected
            ? "border-[color-mix(in_srgb,var(--area-tint)_60%,var(--color-os-card))]"
            : "border-border",
        isSelected
          ? "bg-[color-mix(in_srgb,var(--area-tint)_18%,var(--color-os-card))]"
          : "bg-card hover:bg-[color-mix(in_srgb,var(--area-tint)_10%,var(--color-os-card))]",
        isOver && "ring-2 ring-os-accent-ink motion-safe:scale-[1.03]",
      )}
    >
      <span className="flex items-baseline justify-between gap-2 text-xs">
        <span className="flex items-baseline gap-1.5">
          <span className="font-semibold text-foreground">{weekName(week)}</span>
          {isCurrent && (
            <span className="rounded-md bg-os-accent px-1.5 py-px text-xs font-semibold text-os-on-accent">
              This week
            </span>
          )}
        </span>
        <span className="text-muted-foreground">{fmt(startMs)}</span>
      </span>
      {summary.titles.length > 0 && (
        <span className="flex flex-col gap-1">
          {summary.titles.map((t, i) => (
            <span
              key={i}
              title={t}
              className={cn(CARD_CHIP, "rounded-md px-1.5 py-1 text-xs text-foreground")}
            >
              <span className={clamp}>{t}</span>
            </span>
          ))}
        </span>
      )}
      {summary.more > 0 && <span className="text-xs text-muted-foreground">+{summary.more} more</span>}
      {summary.titles.length === 0 && <span className="text-xs text-muted-foreground">No goal yet</span>}
      {summary.planned > 0 && <span className="mt-auto text-xs text-os-muted">{summary.planned} planned</span>}
    </button>
  );
}

function WeekDetail({
  term,
  week,
  items,
  choices,
  send,
}: {
  term: TermInfo;
  week: number;
  items: MilestoneItem[];
  choices: Choices;
  send: Send;
}) {
  const range = weekRange(term, week);
  return (
    <section className={cn(RAISED, "flex flex-col gap-6 rounded-os-card p-5")}>
      <header>
        <h2 className="text-lg font-semibold text-foreground">
          Week {week}
          {week === 0 && <span className="ml-2 text-sm font-normal text-muted-foreground">before the term</span>}
        </h2>
        <p className="text-sm text-muted-foreground">
          {fmt(range.startMs)} to {fmt(range.endMs)}
        </p>
      </header>
      {items.length > 0 && items.every((i) => i.week !== week) && (
        <NothingForWeek week={week} />
      )}
      {(["Milestone", "Plan"] as const).map((kind) => (
        <Section
          key={kind}
          kind={kind}
          termId={term.id}
          week={week}
          items={itemsFor(items, week, kind)}
          choices={choices}
          send={send}
        />
      ))}
    </section>
  );
}

function Section({
  kind,
  termId,
  week,
  items,
  choices,
  send,
}: {
  kind: MilestoneKind;
  termId: string;
  week: number;
  items: MilestoneItem[];
  choices: Choices;
  send: Send;
}) {
  const [draft, setDraft] = useState(false);
  const isPlan = kind === "Plan";
  useEffect(() => setDraft(false), [week]);
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{isPlan ? "Plan" : "Milestones"}</h3>
      <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <ul className="flex flex-col gap-1">
          {items.map((item) => (
            <ItemRow key={item.id} item={item} choices={choices} send={send} />
          ))}
        </ul>
      </SortableContext>
      {draft && (
        <DraftRow
          isPlan={isPlan}
          onSubmit={(title, more) => {
            send({ intent: "create", termId, week: String(week), kind, title });
            if (!more) setDraft(false);
          }}
          onCancel={() => setDraft(false)}
        />
      )}
      {!draft && (
        <button
          type="button"
          onClick={() => setDraft(true)}
          className="flex w-fit items-center gap-1.5 rounded-md px-1.5 py-1 text-sm text-muted-foreground hover:bg-os-hover hover:text-foreground"
        >
          <Plus className="size-icon-sm" aria-hidden />
          {isPlan ? "Add to plan" : "Add a milestone"}
        </button>
      )}
    </div>
  );
}

function DraftRow({
  isPlan,
  onSubmit,
  onCancel,
}: {
  isPlan: boolean;
  onSubmit: (title: string, addAnother: boolean) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState("");
  return (
    <TextInput
      size="sm"
      autoFocus
      value={value}
      onChange={(e) => setValue(e.target.value)}
      placeholder={isPlan ? "What needs to happen" : "What is the goal"}
      aria-label={isPlan ? "New plan item" : "New milestone"}
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
        if (e.key === "Enter" && value.trim()) {
          onSubmit(value.trim(), isPlan);
          setValue("");
        }
      }}
      onBlur={() => {
        if (value.trim()) onSubmit(value.trim(), false);
        else onCancel();
      }}
    />
  );
}

export function ItemRow({ item, choices, send }: { item: MilestoneItem; choices: Choices; send: Send }) {
  const { members, groups, projects } = choices;
  const dialog = useDialog();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  const [showNotes, setShowNotes] = useState(Boolean(item.notes || item.notesDoc?.length));
  const [showChecklist, setShowChecklist] = useState(item.checklist.length > 0);
  const addToTaskboard = useAddToTaskboard(item.id);
  const progress = goesToProjects(item) ? projectProgress(item, choices.projects) : [];
  const clearChecklist = async () => {
    const count = item.checklist.length;
    if (count > 0) {
      const ok = await dialog.confirm({
        title: `Remove the checklist from ${quoted(item.title, "this item")}?`,
        description: `${count === 1 ? "Its item is" : `Its ${count} items are`} deleted. You can't undo this.`,
        confirmLabel: "Remove",
        tone: "destructive",
      });
      if (!ok) return;
      send({ intent: "checklist-clear", id: item.id });
    }
    setShowChecklist(false);
  };
  const removeNotes = async () => {
    if (item.notes || item.notesDoc?.length) {
      if (!(await dialog.confirm(REMOVE_NOTES_CONFIRM))) return;
      saveNotes(null);
    }
    setShowNotes(false);
  };
  const remove = async () => {
    const ok = await dialog.confirm({
      title: `Delete “${item.title}”?`,
      description: "Its notes and checklist go with it. You can't undo this.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (ok) send({ intent: "delete", id: item.id });
  };
  const saveNotes = (blocks: unknown[] | null) =>
    send({ intent: "update", id: item.id, notesDoc: JSON.stringify(blocks) });

  async function moveToWeek() {
    const picked = await dialog.choice({
      title: "Move to week",
      options: MILESTONE_WEEKS.map((w) => ({ value: String(w), label: `Week ${w}` })),
      selected: String(item.week),
    });
    if (picked !== null) send({ intent: "move", id: item.id, toWeek: picked });
  }

  const isPlan = item.kind === "Plan";
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : undefined }}
      className={cn(INSET, "rounded-md px-2 pb-3 pt-1.5")}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          aria-label="Drag to reorder"
          className="mt-2 cursor-grab touch-none text-os-muted hover:text-muted-foreground touch:-m-1.5 touch:p-1.5"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-icon" aria-hidden />
        </button>
        <InlineEdit
          variant="quiet"
          value={item.title}
          onSave={(next) => send({ intent: "update", id: item.id, title: next })}
          ariaLabel="Title"
          multiline
          className="min-w-0 flex-1 text-base font-semibold"
        />
        <Menu
          align="right"
          ariaLabel="Item actions"
          trigger={<IconButton label="More" icon={MoreHorizontal} className="mt-0.5" />}
        >
          <MenuItem onSelect={moveToWeek}>Move to week…</MenuItem>
          {showNotes ? (
            <MenuItem onSelect={() => void removeNotes()}>Remove notes</MenuItem>
          ) : (
            <MenuItem onSelect={() => setShowNotes(true)}>Add notes</MenuItem>
          )}
          {!isPlan &&
            (showChecklist ? (
              <MenuItem onSelect={() => void clearChecklist()}>Remove checklist</MenuItem>
            ) : (
              <MenuItem onSelect={() => setShowChecklist(true)}>Add checklist</MenuItem>
            ))}
          {item.owners.length > 0 && <MenuItem onSelect={addToTaskboard}>Add to taskboard</MenuItem>}
          <MenuItem onSelect={() => send({ intent: "update", id: item.id, kind: isPlan ? "Milestone" : "Plan" })}>
            {isPlan ? "Make it a milestone" : "Make it a plan item"}
          </MenuItem>
          <MenuItem destructive onSelect={() => void remove()}>
            Delete
          </MenuItem>
        </Menu>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-2 pl-6">
        <DeadlineField
          value={item.dueOn}
          onChange={(next) => send({ intent: "update", id: item.id, dueOn: next ?? "" })}
        />
        <div className="w-44 min-w-0">
          <AudiencePicker
            audience={audienceOf(item)}
            people={members}
            groups={groups}
            projects={projects}
            chosen={{
              people: item.owners.map((o) => members.find((m) => m.id === o.id) ?? o),
              groups: item.groups,
              projects: item.projects,
            }}
            withProjects={!isPlan}
            buttonClassName={cn(ITEM_CONTROL_CLASS, "w-full text-foreground")}
            onChange={(next) =>
              send({
                intent: "update",
                id: item.id,
                ownerIds: next.ownerIds,
                groupIds: next.groupIds,
                projectIds: next.projectIds,
                showOnProjects: String(next.allProjects),
                audienceTouched: "1",
              })
            }
          />
        </div>
      </div>
      {showChecklist && !isPlan && (
        <div className="mt-2 pl-6">
          <ItemChecklist
            items={item.checklist}
            onToggle={
              goesToProjects(item)
                ? undefined
                : (itemId, done) => send({ intent: "checklist-done", itemId, done: String(done) })
            }
            onAdd={(title) => send({ intent: "checklist-add", id: item.id, title })}
            onRename={(itemId, title) => send({ intent: "checklist-rename", itemId, title })}
            onRemove={(itemId) => send({ intent: "checklist-remove", itemId })}
            onClear={() => void clearChecklist()}
            footer={progress.length > 0 ? <ChecklistProgress projects={progress} /> : undefined}
          />
        </div>
      )}
      {showNotes && (
        <div className="pl-6">
          <ItemNotes initial={notesBlocks(item)} onSave={saveNotes} onClose={() => setShowNotes(false)} />
        </div>
      )}
    </li>
  );
}

