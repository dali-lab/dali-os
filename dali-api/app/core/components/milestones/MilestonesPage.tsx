import { formatDateRange, formatDateShort } from "~/lib/display";
import { quoted } from "~/lib/confirm-copy";
import { PageTitle } from "~/components/PageTitle";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useFetcher, useNavigate, useSearchParams, useSubmit } from "react-router";
import { FetcherResult } from "~/components/FetcherResult";
import { FilterBar } from "~/components/FilterBar";
import { SectionHeading } from "~/components/SectionHeading";
import { TermPicker } from "~/components/TermPicker";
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
import { isComposing } from "~/components/ui/composing";
import { NoMilestones, NothingForWeek, TermNotSetUp } from "./MilestonesEmptyStates";
import { AudiencePicker, type Named, type Owner } from "./AudiencePicker";
import { ChecklistProgress } from "./ChecklistProgress";
import { ItemChecklist } from "./ItemChecklist";
import { SideCards } from "./SideCards";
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

type TermInfo = { id: string; code: string; label: string; startMs: number; endMs: number; isCurrent?: boolean };
type Member = Owner;
type Choices = { members: Member[]; groups: Named[]; projects: Named[] };

export type MilestonesPageData = {
  terms: TermInfo[];
  term: TermInfo | null;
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

const fmt = (ms: number) => formatDateShort(new Date(ms), "UTC");
const weekName = (w: number) => `Week ${w}`;
const weekDates = (r: { startMs: number; endMs: number }) => formatDateRange(new Date(r.startMs), new Date(r.endMs), "UTC");
const CARD = "rounded-os-card border border-border bg-card";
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

function useSend(): { send: Send; sent: string[]; settle: (key: string) => void } {
  const submit = useSubmit();
  const counter = useRef(0);
  const [sent, setSent] = useState<string[]>([]);
  const send: Send = (fields) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) {
      if (Array.isArray(v)) v.forEach((x) => form.append(k, x));
      else form.set(k, v);
    }
    counter.current += 1;
    const key = `ms-${counter.current}`;
    setSent((keys) => [...keys, key]);
    // Notes save as the page is left, when a submit with no action would post to the next page.
    submit(form, { method: "post", action: "/core/milestones", navigate: false, fetcherKey: key });
  };
  return { send, sent, settle: (key) => setSent((keys) => keys.filter((k) => k !== key)) };
}

export function MilestonesPage({ page }: { page: MilestonesPageData }) {
  return (
    <div className="flex flex-col gap-4">
      <PageTitle hidden>Milestones</PageTitle>
      {page.term ? (
        <TermBody key={page.term.id} page={page} />
      ) : (
        <>
          <Toolbar page={page} />
          <div className={CARD}>
            <TermNotSetUp label={page.missingLabel} />
          </div>
        </>
      )}
    </div>
  );
}

function Toolbar({ page, end }: { page: MilestonesPageData; end?: ReactNode }) {
  const { term } = page;
  return (
    <FilterBar
      columns={[]}
      lead={
        <>
          <TermPicker
            terms={page.terms.map((t) => ({ id: t.code, code: t.code, isCurrent: t.isCurrent }))}
            selected={term?.code ?? ""}
            includeAll={false}
            clearOnChange={["week"]}
          />
          {term && <span className="text-sm text-muted-foreground">{weekDates(term)}</span>}
        </>
      }
      end={end}
    />
  );
}

const collision: CollisionDetection = (args) => {
  const within = pointerWithin(args).filter((c) => String(c.id).startsWith("week:"));
  return within.length > 0 ? within : closestCenter(args);
};

function TermBody({ page }: { page: MilestonesPageData }) {
  const term = page.term!;
  const toast = useToast();
  const { send, sent, settle } = useSend();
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
  const [adding, setAdding] = useState(false);
  const strip = useWeekStrip(selected);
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

  function answered(key: string, result: { error?: string }) {
    settle(key);
    if (!result.error) return;
    toast.error(result.error);
    setItems(structuredClone(page.items ?? []));
  }

  return (
    <DndContext id="milestones" sensors={sensors} collisionDetection={collision} onDragEnd={onDragEnd}>
      {sent.map((key) => (
        <FetcherResult<{ error?: string }> key={key} fetcherKey={key} onResult={(result) => answered(key, result)} />
      ))}
      <Toolbar
        page={page}
        end={
          <>
            <IconButton size="md" label="Earlier weeks" icon={ChevronLeft} disabled={!strip.edges.left} onClick={() => strip.page(-1)} />
            <IconButton size="md" label="Later weeks" icon={ChevronRight} disabled={!strip.edges.right} onClick={() => strip.page(1)} />
            <Button
              onClick={() => {
                setBlank(true);
                setAdding(true);
              }}
            >
              <Plus className="size-icon" aria-hidden />
              New milestone
            </Button>
          </>
        }
      />
      <div className="flex flex-col gap-5">
        {empty && (
          <div className={CARD}>
            <NoMilestones
              termLabel={term.label}
              actions={
                <>
                  {page.previousTerm && (
                    <Button variant="secondary" onClick={() => send({ intent: "fill", termId: term.id })}>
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
          strip={strip}
          term={term}
          items={sorted}
          currentWeek={page.currentWeek ?? null}
          selected={selected}
          onSelect={selectWeek}
        />
        <div key={selected} className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <WeekDetail
            term={term}
            week={selected}
            items={sorted}
            choices={{ members: page.members ?? [], groups: page.groups ?? [], projects: page.projects ?? [] }}
            send={send}
            adding={adding}
            onAdding={setAdding}
          />
          <SideCards page={page} week={selected} items={sorted} onSelect={selectWeek} />
        </div>
      </div>
    </DndContext>
  );
}

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type WeekStripState = ReturnType<typeof useWeekStrip>;

function useWeekStrip(selected: number) {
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

  return { scroller, cards, edges, measure, page };
}

function WeekStrip({
  strip,
  term,
  items,
  currentWeek,
  selected,
  onSelect,
}: {
  strip: WeekStripState;
  term: TermInfo;
  items: MilestoneItem[];
  currentWeek: number | null;
  selected: number;
  onSelect: (week: number) => void;
}) {
  const { scroller, cards, measure } = strip;
  const onKeyDown = (e: KeyboardEvent, week: number) => {
    const next = stepWeek(week, e.key);
    if (next === null) return;
    e.preventDefault();
    onSelect(next);
    cards.current.get(next)?.focus({ preventScroll: true });
  };

  return (
    <div
      ref={scroller}
      onScroll={measure}
      role="group"
      aria-label="Weeks"
      className="relative -m-1 flex snap-x snap-proximity gap-2 overflow-x-auto scroll-px-1 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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
        "flex min-h-24 w-44 shrink-0 snap-start flex-col gap-1.5 rounded-os-card border bg-card p-3 text-left text-xs lg:w-[calc((100%-2.5rem)/6)]",
        "transition-colors hover:bg-os-card-hover",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        isSelected ? "border-os-accent-ink outline outline-1 outline-os-accent-ink" : "border-border",
        isOver && "ring-2 ring-os-accent-ink",
      )}
    >
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-foreground">{weekName(week)}</span>
        <span className="text-muted-foreground">{fmt(startMs)}</span>
      </span>
      {summary.titles.map((t, i) => (
        <span key={i} title={t} className={cn("text-foreground", clamp)}>
          {t}
        </span>
      ))}
      {summary.more > 0 && <span className="text-muted-foreground">+{summary.more} more</span>}
      {summary.titles.length === 0 && <span className="text-muted-foreground">No goal yet</span>}
      {summary.planned > 0 && <span className="mt-auto text-muted-foreground">{summary.planned} planned</span>}
      {isCurrent && (
        <span className={cn("flex items-center gap-1.5 font-semibold text-os-accent-ink", summary.planned === 0 && "mt-auto")}>
          <span className="size-1.5 rounded-full bg-os-accent-ink" aria-hidden />
          This week
        </span>
      )}
    </button>
  );
}

function WeekDetail({
  term,
  week,
  items,
  choices,
  send,
  adding,
  onAdding,
}: {
  term: TermInfo;
  week: number;
  items: MilestoneItem[];
  choices: Choices;
  send: Send;
  adding: boolean;
  onAdding: (adding: boolean) => void;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-4" aria-labelledby="milestones-week">
      <h2 id="milestones-week" className="flex flex-wrap items-baseline gap-x-2 text-lg font-semibold text-foreground">
        Week {week}
        <span className="text-sm font-normal text-muted-foreground">
          {weekDates(weekRange(term, week))}
          {week === 0 && ", before the term"}
        </span>
      </h2>
      {items.length > 0 && items.every((i) => i.week !== week) && <NothingForWeek week={week} />}
      {(["Milestone", "Plan"] as const).map((kind) => (
        <Section
          key={kind}
          kind={kind}
          termId={term.id}
          week={week}
          items={itemsFor(items, week, kind)}
          choices={choices}
          send={send}
          {...(kind === "Milestone" && { adding, onAdding })}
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
  adding = false,
  onAdding,
}: {
  kind: MilestoneKind;
  termId: string;
  week: number;
  items: MilestoneItem[];
  choices: Choices;
  send: Send;
  adding?: boolean;
  onAdding?: (adding: boolean) => void;
}) {
  const [draft, setDraft] = useState(false);
  const isPlan = kind === "Plan";
  useEffect(() => setDraft(false), [week]);
  const open = draft || adding;
  const close = () => {
    setDraft(false);
    onAdding?.(false);
  };
  return (
    <div className="flex flex-col gap-2">
      <SectionHeading level={3} title={isPlan ? "Plan" : "Milestones"} />
      <div className={cn(CARD, "flex flex-col px-4 py-2")}>
        <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
          <ul className="flex flex-col divide-y divide-border empty:hidden">
            {items.map((item) => (
              <ItemRow key={item.id} item={item} choices={choices} send={send} />
            ))}
          </ul>
        </SortableContext>
        {open ? (
          <div className="py-1.5">
            <DraftRow
              isPlan={isPlan}
              onSubmit={(title, more) => {
                send({ intent: "create", termId, week: String(week), kind, title });
                if (!more) close();
              }}
              onCancel={close}
            />
          </div>
        ) : (
          <Button variant="ghost" size="sm" className="-ml-2.5 my-1 w-fit" onClick={() => setDraft(true)}>
            <Plus className="size-icon-sm" aria-hidden />
            {isPlan ? "Add to plan" : "Add a milestone"}
          </Button>
        )}
      </div>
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
        if (isComposing(e)) return;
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
  const dropNotes = useRef(false);
  useEffect(() => {
    dropNotes.current = false;
  }, [item]);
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
  const removeChecklistItem = async (itemId: string) => {
    const title = item.checklist.find((c) => c.id === itemId)?.title ?? "";
    const ok = await dialog.confirm({
      title: `Remove ${quoted(title, "this item")}?`,
      description: "It leaves the checklist, along with who ticked it. You can't undo this.",
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (ok) send({ intent: "checklist-remove", itemId });
  };
  const removeNotes = async () => {
    if (item.notes || item.notesDoc?.length) {
      if (!(await dialog.confirm(REMOVE_NOTES_CONFIRM))) return;
      saveNotes(null);
    }
    dropNotes.current = true;
    setShowNotes(false);
  };
  const remove = async () => {
    const ok = await dialog.confirm({
      title: `Delete “${item.title}”?`,
      description: "Its notes and checklist go with it. You can't undo this.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (!ok) return;
    dropNotes.current = true;
    send({ intent: "delete", id: item.id });
  };
  const saveNotes = (blocks: unknown[] | null) => {
    if (blocks !== null && dropNotes.current) return;
    send({ intent: "update", id: item.id, notesDoc: JSON.stringify(blocks) });
  };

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
      className="bg-card py-2"
    >
      <div className="flex flex-wrap items-start gap-x-2 gap-y-1 sm:flex-nowrap">
        <button
          type="button"
          aria-label="Drag to reorder"
          className="order-0 mt-2 cursor-grab touch-none text-os-muted hover:text-muted-foreground touch:-ml-1.5 touch:mt-0.5 touch:p-1.5"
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
          className="order-1 min-w-0 flex-1 basis-1/2 text-sm font-semibold sm:basis-auto"
        />
        <div className="order-3 flex basis-full flex-wrap items-center gap-2 pl-6 sm:order-2 sm:basis-auto sm:flex-nowrap sm:pl-0">
          <DeadlineField
            value={item.dueOn}
            onChange={(next) => send({ intent: "update", id: item.id, dueOn: next ?? "" })}
          />
          <div className="w-36 min-w-0">
            <AudiencePicker
              audience={audienceOf(item)}
              people={members}
              groups={groups}
              projects={projects}
              chosen={{
                people: item.owners.map((o) => members.find((m) => m.id === o.id) ?? { ...o, photoUrl: null }),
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
        <div className="order-2 sm:order-3">
          <Menu
            align="right"
            ariaLabel="Actions for this item"
            trigger={<IconButton label="Actions for this item" icon={MoreHorizontal} className="mt-0.5" />}
          >
            <MenuItem onSelect={moveToWeek}>Move to week…</MenuItem>
            {showNotes ? (
              <MenuItem onSelect={() => void removeNotes()}>Remove notes</MenuItem>
            ) : (
              <MenuItem
                onSelect={() => {
                  dropNotes.current = false;
                  setShowNotes(true);
                }}
              >
                Add notes
              </MenuItem>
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
            onRemove={(itemId) => void removeChecklistItem(itemId)}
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

