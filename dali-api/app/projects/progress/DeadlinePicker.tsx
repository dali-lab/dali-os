import { useMemo, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { Popover } from "~/components/ui/floating";
import { MonthGrid, dateKey, shiftDay } from "~/components/ui/MonthGrid";
import { Button } from "~/components/ui/Button";
import { cn } from "~/lib/cn";
import { labWeekOf, utcDayMs } from "~/lib/lab-weeks.shared";
import { useProgress } from "./context";
import { PROPERTY_CHIP } from "./PropertyChip";
import { ymdToMs } from "./offerings";
import {
  educationDefaultMs,
  deadlineSuggestions,
  deadlineValueFor,
  formatDueLabel,
  parseTypedDate,
  type DeadlineContext,
  type DeadlineValue,
} from "./deadline";
import { flattenSprints, formatDay, nextSprintAfter } from "./sprints";
import type { ProgressBoardData } from "./types";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function buildDeadlineContext(
  data: ProgressBoardData,
  sprintStartsOn: number | null,
  offering?: { sessions: readonly string[] } | null,
): DeadlineContext {
  if (data.boardKind === "EducationBoard") return buildEducationDeadlineContext(data, offering ?? null);
  const sprints = flattenSprints(data.terms);
  const sprint =
    sprints.find((s) => s.startsOn === (sprintStartsOn ?? data.currentSprintStart)) ?? null;
  const term = sprint ? data.terms.find((t) => t.id === sprint.termId) : (data.terms.find((t) => t.id === data.currentTermId) ?? null);
  return {
    anchor: data.anchor,
    todayMs: data.todayMs,
    sprint,
    nextSprint: sprint ? nextSprintAfter(sprints, sprint.startsOn, data.todayMs) : null,
    milestones: data.labMilestones,
    termEndMs: term?.endMs ?? null,
  };
}

function buildEducationDeadlineContext(
  data: ProgressBoardData,
  offering: { sessions: readonly string[] } | null,
): DeadlineContext {
  const sessions = (offering?.sessions ?? []).map(ymdToMs);
  return {
    anchor: "None",
    todayMs: data.todayMs,
    sprint: null,
    nextSprint: null,
    milestones: [],
    termEndMs: data.educationTerm?.endMs ?? null,
    sessions,
    defaultMs: educationDefaultMs(sessions, data.todayMs),
  };
}

export function useDeadlineContext(
  sprintStartsOn: number | null,
  offering?: { sessions: readonly string[] } | null,
): DeadlineContext {
  const { data } = useProgress();
  return useMemo(() => buildDeadlineContext(data, sprintStartsOn, offering), [data, sprintStartsOn, offering]);
}

export function DeadlinePicker({
  value,
  onChange,
  context,
  disabled = false,
  ariaLabel = "Deadline",
  buttonClassName,
  triggerLabel,
  chip = false,
}: {
  value: string | null;
  onChange: (next: DeadlineValue) => void;
  context: DeadlineContext;
  disabled?: boolean;
  ariaLabel?: string;
  buttonClassName?: string;
  triggerLabel?: string;
  chip?: boolean;
}) {
  const overdue = value !== null && utcDayMs(new Date(value).getTime()) < utcDayMs(context.todayMs);
  return (
    <Popover
      ariaLabel={ariaLabel}
      trigger={
        <button
          type="button"
          disabled={disabled}
          aria-label={triggerLabel ?? `${ariaLabel}: ${formatDueLabel(value)}`}
          className={cn(
            chip
              ? PROPERTY_CHIP
              : "inline-flex h-8 items-center gap-2 rounded-md border border-border bg-background px-2.5 text-sm transition-colors hover:bg-muted/40 disabled:opacity-60",
            overdue ? "text-destructive" : chip ? "" : "text-foreground",
            buttonClassName,
          )}
        >
          {!chip && <Calendar className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />}
          {triggerLabel ?? formatDueLabel(value)}
        </button>
      }
    >
      {(close) => (
        <DeadlineMenu
          value={value}
          context={context}
          onPick={(next) => {
            onChange(next);
            close();
          }}
        />
      )}
    </Popover>
  );
}

export function DeadlineMenu({
  value,
  context,
  onPick,
}: {
  value: string | null;
  context: DeadlineContext;
  onPick: (next: DeadlineValue) => void;
}) {
  const [typed, setTyped] = useState("");
  const [typedError, setTypedError] = useState(false);
  const [grid, setGrid] = useState(false);
  const suggestions = useMemo(() => deadlineSuggestions(context), [context]);

  function commitTyped() {
    const ms = parseTypedDate(typed, context.todayMs);
    if (ms === null) {
      setTypedError(true);
      return;
    }
    onPick(deadlineValueFor(ms, context));
  }

  return (
    <div className="flex w-64 flex-col gap-2 p-1">
      {!grid && (
        <>
          <ul className="flex flex-col" aria-label="Deadline suggestions">
            {suggestions.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => onPick(deadlineValueFor(s.dateMs, context))}
                  className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted"
                >
                  <span>{s.label}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">{formatDay(s.dateMs)}</span>
                </button>
              </li>
            ))}
          </ul>
          <input
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setTypedError(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitTyped();
              }
            }}
            aria-label="Type a date"
            aria-invalid={typedError}
            placeholder="Next Friday, Nov 14, 11/14"
            className="h-8 rounded-md border border-border bg-background px-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-os-accent/40"
          />
          {typedError && <p className="text-xs text-destructive">That date was not recognized.</p>}
          <Button variant="ghost" size="sm" onClick={() => setGrid(true)}>
            Other date…
          </Button>
        </>
      )}
      {grid && <DeadlineMonth value={value} context={context} onPick={onPick} onBack={() => setGrid(false)} />}
    </div>
  );
}

function DeadlineMonth({
  value,
  context,
  onPick,
  onBack,
}: {
  value: string | null;
  context: DeadlineContext;
  onPick: (next: DeadlineValue) => void;
  onBack: () => void;
}) {
  const { data } = useProgress();
  const base = new Date(value ?? context.todayMs);
  const [year, setYear] = useState(base.getUTCFullYear());
  const [month, setMonth] = useState(base.getUTCMonth());
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const today = new Date(utcDayMs(context.todayMs));
  const selected = value ? new Date(value) : null;

  const shadedWeeks = useMemo(
    () => data.labMilestones.map((m) => [m.startsOn, m.endsOn] as const),
    [data.labMilestones],
  );
  const keyToMs = (k: string) => Date.parse(`${k}T00:00:00Z`);
  const termFor = (ms: number) => data.terms.find((t) => ms >= t.startMs && ms <= t.endMs);

  function step(delta: number) {
    const total = year * 12 + month + delta;
    setYear(Math.floor(total / 12));
    setMonth(((total % 12) + 12) % 12);
  }

  const tabStopKey =
    focusKey ??
    (selected && selected.getUTCFullYear() === year && selected.getUTCMonth() === month
      ? dateKey(year, month, selected.getUTCDate())
      : today.getUTCFullYear() === year && today.getUTCMonth() === month
        ? dateKey(year, month, today.getUTCDate())
        : dateKey(year, month, 1));

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <button
          type="button"
          aria-label="Previous month"
          onClick={() => step(-1)}
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="text-sm font-medium text-foreground">
          {MONTHS[month]} {year}
        </span>
        <button
          type="button"
          aria-label="Next month"
          onClick={() => step(1)}
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <MonthGrid
        year={year}
        month={month}
        weekStart={1}
        selected={selected ? { y: selected.getUTCFullYear(), m: selected.getUTCMonth(), d: selected.getUTCDate() } : null}
        today={{ y: today.getUTCFullYear(), m: today.getUTCMonth(), d: today.getUTCDate() }}
        tabStopKey={tabStopKey}
        isShaded={(k) => {
          const ms = keyToMs(k);
          return shadedWeeks.some(([from, to]) => ms >= from && ms <= to);
        }}
        weekLabel={(k) => {
          const ms = keyToMs(k);
          const term = termFor(ms);
          const week = term ? labWeekOf(ms, term) : null;
          return week ? week.week : null;
        }}
        onFocusKey={setFocusKey}
        onPick={(y, m, d) => onPick(deadlineValueFor(Date.UTC(y, m, d), context))}
        onNavigate={(delta) => {
          const from = focusKey ? new Date(`${focusKey}T00:00:00Z`) : (selected ?? today);
          const next = shiftDay(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), delta);
          setYear(next.y);
          setMonth(next.m);
          setFocusKey(dateKey(next.y, next.m, next.d));
        }}
      />
      <Button variant="ghost" size="sm" onClick={onBack}>
        Back to suggestions
      </Button>
    </div>
  );
}

