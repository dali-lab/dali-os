import { GoogleIcon } from "~/calendar/components/GoogleIcon";
import { useFetcher } from "react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Clock, Plus, X, RotateCcw, Building2, Wifi } from "lucide-react";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { Checkbox } from "~/components/ui/Checkbox";
import { Segmented } from "~/components/ui/Segmented";
import { Toggle } from "~/components/ui/Toggle";
import { useDialog } from "~/components/ui/dialog";
import {
  defaultWorkingHours,
  DEFAULT_WORK_START_MIN,
  DEFAULT_WORK_END_MIN,
} from "~/calendar/lib/calendar-defaults";
import { pendingForm } from "~/calendar/lib/fetcher-pending";
import { DAY_LABELS } from "~/calendar/lib/event-block";
import type { CalendarLinkDTO, WhDay } from "~/calendar/lib/types";
import { TextInput } from "~/components/ui/TextInput";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";

/* ------------------------------------------------------------------ */
/* SectionHeader                                                       */
/* ------------------------------------------------------------------ */

/** A section header on the calendar's settings surfaces: glyph, title, at most
 *  one line of context, and an optional trailing action. Anything longer than a
 *  line belongs in the control itself, not above it. Shared by the Availability
 *  and Calendars panels so the two dialogs open with the same voice. */
export function SectionHeader({
  icon: Icon,
  title,
  hint,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  hint?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex items-start gap-2.5">
      <Icon className="mt-0.5 size-icon-lg shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* GeneralCalendarPrompt                                               */
/* ------------------------------------------------------------------ */

// Shown while the shared DALI General Calendar isn't on any linked Google
// account. One account → subscribe straight away; several → let the member pick
// which one it lands on.
export function GeneralCalendarPrompt({ links, calendarName }: { links: CalendarLinkDTO[]; calendarName: string }) {
  const fetcher = useFetcher<{ error?: string }>();
  const [picking, setPicking] = useState(false);
  const accounts = links.filter((l) => l.provider === "Google");
  if (accounts.length === 0) return null;

  const subscribe = (linkId: string) =>
    fetcher.submit({ intent: "subscribe-general-calendar", linkId }, { method: "post" });
  const busy = fetcher.state !== "idle";
  const error = fetcher.data?.error;

  return (
    <div
      className={cn(
        "bg-os-accent-ink/10 border border-os-accent-ink/30 px-3 py-2.5 mb-2 flex flex-col gap-2",
        "rounded-os-item",
      )}
    >
      <p className="text-xs text-foreground">Add {calendarName}</p>
      {picking && accounts.length > 1 ? (
        <div className="flex flex-col gap-1">
          {accounts.map((a) => (
            <button
              key={a.id}
              type="button"
              disabled={busy}
              onClick={() => subscribe(a.id)}
              className={cn(
                "flex items-center gap-2 border border-border bg-card px-2 py-1.5 text-left text-xs text-foreground hover:bg-muted transition-colors disabled:opacity-60",
                "rounded-os-item",
              )}
            >
              <GoogleIcon />
              <span className="truncate">{a.externalEmail}</span>
            </button>
          ))}
        </div>
      ) : (
        <Button
          variant="primary"
          pending={busy}
          onClick={() => (accounts.length === 1 ? subscribe(accounts[0].id) : setPicking(true))}
          className="self-start"
        >
          <Plus className="size-icon-sm" />
          {accounts.length === 1
              ? `Add to ${accounts[0].externalEmail}`
              : "Add DALI calendar"}
        </Button>
      )}
      {error && <div className="text-xs text-destructive">{error}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* WorkingHoursCard                                                    */
/* ------------------------------------------------------------------ */

const seedFields = () => ({
  intent: "seed-working-hours",
  days: JSON.stringify(
    defaultWorkingHours().map((d) => ({
      dayOfWeek: d.dayOfWeek,
      segments: d.segments.map((s) => ({
        startMinute: s.startMinute,
        endMinute: s.endMinute,
        location: s.location,
      })),
    })),
  ),
});

export function WorkingHoursCard({
  workingHours,
  hasPersisted,
  hint,
  onDirtyChange,
}: {
  workingHours: WhDay[];
  hasPersisted: boolean;
  /** One line under the heading. The card already titles itself, so callers
   *  add context here rather than stacking a second heading above it. */
  hint?: string;
  /** Whether any day has edits that haven't been saved. */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { card, cardPad } = useOsChrome();
  const dirtyDays = useRef(new Set<number>());
  const onDayDirty = useCallback(
    (dayOfWeek: number, dirty: boolean) => {
      dirtyDays.current[dirty ? "add" : "delete"](dayOfWeek);
      onDirtyChange?.(dirtyDays.current.size > 0);
    },
    [onDirtyChange],
  );
  const { confirm } = useDialog();
  const resetFetcher = useFetcher();
  const toggleFetcher = useFetcher();

  // Stick the intended on/off until the loader agrees. Relying on formData alone
  // twitches the editor shut the moment the fetcher goes idle and before
  // revalidation lands the new hasPersisted — which also reads as "won't open".
  const [optimisticEnabled, setOptimisticEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    if (optimisticEnabled === null) return;
    if (hasPersisted === optimisticEnabled) setOptimisticEnabled(null);
  }, [hasPersisted, optimisticEnabled]);
  useEffect(() => {
    if (toggleFetcher.state !== "idle" || optimisticEnabled === null) return;
    const err =
      toggleFetcher.data &&
      typeof toggleFetcher.data === "object" &&
      "error" in toggleFetcher.data
        ? (toggleFetcher.data as { error?: unknown }).error
        : null;
    if (err) setOptimisticEnabled(null);
  }, [toggleFetcher.state, toggleFetcher.data, optimisticEnabled]);

  const pendingToggleIntent =
    typeof toggleFetcher.formData?.get("intent") === "string"
      ? (toggleFetcher.formData.get("intent") as string)
      : null;
  const enabled =
    optimisticEnabled ??
    (pendingToggleIntent === "seed-working-hours"
      ? true
      : pendingToggleIntent === "reset-working-hours"
        ? false
        : hasPersisted);
  const seeding = [resetFetcher, toggleFetcher].some(
    (f) => pendingForm(f)?.get("intent") === "seed-working-hours",
  );
  const shownHours = seeding ? defaultWorkingHours() : workingHours;
  const toggleBusy = toggleFetcher.state !== "idle" || resetFetcher.state !== "idle";

  const turnOn = () => {
    setOptimisticEnabled(true);
    // Persist the full Mon–Fri 9–5 default in one shot so the editor opens with
    // sensible values and every day has a real row.
    toggleFetcher.submit(seedFields(), { method: "post" });
  };
  const turnOff = async () => {
    const ok = await confirm({
      title: "Turn off working hours?",
      description: "The hours you set are cleared. Turning it back on starts from Monday to Friday, 9 to 5.",
      confirmLabel: "Turn off",
      tone: "destructive",
    });
    if (!ok) return;
    setOptimisticEnabled(false);
    toggleFetcher.submit({ intent: "reset-working-hours" }, { method: "post" });
  };

  const reset = async () => {
    const ok = await confirm({
      title: "Reset working hours?",
      description: "The hours you set are replaced with Monday to Friday, 9 to 5.",
      confirmLabel: "Reset",
      tone: "destructive",
    });
    if (ok) resetFetcher.submit(seedFields(), { method: "post" });
  };

  return (
    <section>
      <div className={cn("flex items-center justify-between", "mb-4")}>
        {/* Matches the Availability tab's other section headers: a muted glyph
            in the gutter and a sentence-case semibold title, rather than the
            eyebrow + accent-icon pair the older settings cards use. */}
        <div className="flex min-w-0 items-start gap-2.5">
          <Clock className="mt-0.5 size-icon-lg shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground">Working hours</h2>
            {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
          </div>
        </div>
        <div className="flex items-center gap-1">
          {enabled && (
            <>
              <resetFetcher.Form
                method="post"
                onSubmit={(e) => {
                  e.preventDefault();
                  void reset();
                }}
              >
                <IconButton label="Reset working hours to defaults" icon={RotateCcw} type="submit" disabled={toggleBusy} />
              </resetFetcher.Form>
            </>
          )}
          {/* Master on/off switch */}
          <Toggle
            checked={enabled}
            disabled={toggleBusy}
            aria-label="Working hours enabled"
            onChange={() => (enabled ? void turnOff() : turnOn())}
          />
        </div>
      </div>
      {enabled && (
        <div className={cn(card, cardPad, "flex flex-col gap-2")}>
          {shownHours.map((d) => (
            <DayRow key={d.dayOfWeek} day={d} locked={toggleBusy} onDirtyChange={onDayDirty} />
          ))}
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* LocalSegment type + DayRow                                         */
/* ------------------------------------------------------------------ */

type LocalSegment = { startMinute: number; endMinute: number; location: "InPerson" | "Remote" };

/** What stops these segments from being saved, in words for the member. */
export function segmentProblem(segments: LocalSegment[]): string | null {
  if (segments.some((s) => s.endMinute <= s.startMinute)) return "Each segment must end after it starts.";
  const sorted = byStart(segments);
  if (sorted.some((s, i) => i > 0 && s.startMinute < sorted[i - 1]!.endMinute)) {
    return "Segments can't overlap. Adjust the start or end time.";
  }
  return null;
}

const byStart = (segments: LocalSegment[]) => [...segments].sort((a, b) => a.startMinute - b.startMinute);

/** `locked`: the week is being seeded or reset, and an edit sent now could land before it
 *  or be wiped by it. */
function DayRow({
  day,
  locked,
  onDirtyChange,
}: {
  day: WhDay;
  locked: boolean;
  onDirtyChange: (dayOfWeek: number, dirty: boolean) => void;
}) {
  const { dayOfWeek } = day;
  const name = DAY_LABELS[dayOfWeek];
  const fetcher = useFetcher<{ error?: string }>();
  const [draft, setDraft] = useState<LocalSegment[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // Held until the loader agrees: the fetcher goes idle before the new hours arrive.
  const [sent, setSent] = useState<{ segments: LocalSegment[]; draft: LocalSegment[] | null; before: unknown } | null>(null);
  const saved: LocalSegment[] = day.segments.map(({ startMinute, endMinute, location }) => ({ startMinute, endMinute, location }));
  const savedKey = JSON.stringify(saved);

  useEffect(() => {
    if (sent && savedKey === JSON.stringify(sent.segments)) setSent(null);
  }, [savedKey, sent]);

  useEffect(() => {
    if (!sent || fetcher.state !== "idle" || fetcher.data === sent.before || !fetcher.data?.error) return;
    setDraft(sent.draft);
    setSent(null);
    setMessage(`Couldn't save ${name}. Try again.`);
  }, [fetcher.state, fetcher.data, sent, name]);

  useEffect(() => {
    if (!locked) return;
    setDraft(null);
    setMessage(null);
  }, [locked]);

  const settled = sent?.segments ?? saved;
  const segments = draft ?? settled;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(settled);
  useEffect(() => {
    onDirtyChange(dayOfWeek, dirty);
    return () => onDirtyChange(dayOfWeek, false);
  }, [dayOfWeek, dirty, onDirtyChange]);

  const enabled = segments.length > 0;
  const busy = fetcher.state !== "idle" || locked;

  const submitSegments = (next: LocalSegment[]) => {
    setSent({ segments: next, draft, before: fetcher.data });
    setDraft(null);
    setMessage(null);
    void fetcher.submit(
      { intent: "set-working-segments", dayOfWeek: String(dayOfWeek), segments: JSON.stringify(next) },
      { method: "post" },
    );
  };

  const save = () => {
    const problem = segmentProblem(segments);
    if (problem) setMessage(problem);
    else submitSegments(byStart(segments));
  };

  const edit = (next: LocalSegment[] | null) => {
    if (busy) return;
    setDraft(next);
    setMessage(null);
  };

  const toggleEnabled = () => {
    if (busy) return;
    submitSegments(
      enabled
        ? []
        : [{ startMinute: DEFAULT_WORK_START_MIN, endMinute: DEFAULT_WORK_END_MIN, location: "InPerson" }],
    );
  };

  const updateSegment = (idx: number, patch: Partial<LocalSegment>) =>
    edit(segments.map((s, i) => (i === idx ? { ...s, ...patch } : s)));

  const removeSegment = (idx: number) => edit(segments.filter((_, i) => i !== idx));

  const addSegment = () => {
    const last = segments[segments.length - 1];
    const start = last ? Math.min(last.endMinute, 1380) : DEFAULT_WORK_START_MIN;
    edit([...segments, { startMinute: start, endMinute: Math.min(start + 60, 1440), location: "InPerson" }]);
  };

  return (
    <div className="flex items-start gap-2">
      <Checkbox
        tone="os"
        className="mt-1.5"
        checked={enabled}
        disabled={busy}
        onChange={toggleEnabled}
        aria-label={`${name} enabled`}
      />
      <span className="mt-1 text-sm font-medium text-foreground w-9 flex-shrink-0">
        {name}
      </span>
      {enabled ? (
        <div className="flex flex-col gap-1.5 flex-1 min-w-0">
          {segments.map((seg, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <TimeField
                disabled={busy}
                valueMin={seg.startMinute}
                onCommit={(min) => updateSegment(idx, { startMinute: min })}
                aria-label={`${name} segment ${idx + 1} start`}
              />
              <span className="text-muted-foreground text-sm">–</span>
              <TimeField
                disabled={busy}
                valueMin={seg.endMinute}
                onCommit={(min) => updateSegment(idx, { endMinute: min })}
                aria-label={`${name} segment ${idx + 1} end`}
              />
              <Segmented
                className="ml-auto"
                iconOnly
                ariaLabel={`${name} segment ${idx + 1} place`}
                value={seg.location}
                onChange={(location) => updateSegment(idx, { location })}
                options={[
                  { value: "InPerson", label: "In person", icon: Building2 },
                  { value: "Remote", label: "Remote", icon: Wifi },
                ]}
              />
              {/* With a single segment the day checkbox already removes it
                  (un-checking clears the day), so the delete button only
                  appears when there are multiple segments to pick from. */}
              {segments.length > 1 && (
                <IconButton
                  label={`Remove ${name} segment ${idx + 1}`}
                  tooltip="Remove segment"
                  icon={X}
                  tone="destructive"
                  className="mr-2"
                  onClick={() => removeSegment(idx)}
                />
              )}
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" disabled={busy} onClick={addSegment}>
              <Plus className="size-icon-sm" /> Add segment
            </Button>
            {dirty && (
              <>
                <Button size="sm" variant="primary" disabled={busy} onClick={save}>
                  Save {name}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => edit(null)}>
                  Cancel
                </Button>
              </>
            )}
          </div>
          {message && <p role="alert" className="text-xs text-destructive">{message}</p>}
        </div>
      ) : (
        <div className="mt-1 ml-1 text-sm text-muted-foreground">
          Unavailable
          {message && <p role="alert" className="text-xs text-destructive">{message}</p>}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* TimeField (local — minOfDay segment time input)                    */
/* ------------------------------------------------------------------ */

function TimeField({
  valueMin,
  onCommit,
  ...rest
}: { valueMin: number; onCommit: (min: number) => void; disabled?: boolean } & React.AriaAttributes) {
  const [text, setText] = useState(formatTime(valueMin));
  // Keep the typed text in sync when the canonical minute changes (toggle on,
  // reset to defaults, another day edit revalidating the week).
  useEffect(() => {
    setText(formatTime(valueMin));
  }, [valueMin]);
  return (
    <div className="relative w-[88px]">
      <TextInput
        key={valueMin}
        {...rest}
        size="sm"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const parsed = parseTime(text);
          if (parsed === null || parsed === valueMin) {
            setText(formatTime(valueMin));
            return;
          }
          onCommit(parsed);
        }}
        className="pr-6"
      />
      <Clock className="absolute right-1.5 top-1/2 -translate-y-1/2 size-icon-sm text-muted-foreground pointer-events-none" />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* formatTime / parseTime                                              */
/* ------------------------------------------------------------------ */

function formatTime(minOfDay: number): string {
  const h = Math.floor(minOfDay / 60);
  const m = minOfDay % 60;
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

function parseTime(input: string): number | null {
  const m = input.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if (Number.isNaN(h) || Number.isNaN(min) || h < 0 || h > 23 || min < 0 || min > 59) return null;
  const period = m[3]?.toUpperCase();
  if (period === "PM" && h < 12) h += 12;
  if (period === "AM" && h === 12) h = 0;
  return h * 60 + min;
}
