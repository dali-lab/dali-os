import { formatDateTime } from "~/lib/display";
import { leaveWithoutAsking } from "~/components/leave-guard";
import { SaveBar } from "~/components/ui/SaveBar";
import { PageTitle } from "~/components/PageTitle";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useIsMobile } from "~/hooks/useIsMobile";
import { Link, useNavigate, useRevalidator } from "react-router";
import { ChevronLeft, ChevronRight, Info, Plus, X } from "lucide-react";
import { Button, buttonClasses } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { Avatar } from "~/components/ui/Avatar";
import { FormField } from "~/components/ui/FormField";
import { Radio } from "~/components/ui/Radio";
import { Segmented } from "~/components/ui/Segmented";
import { TimeField } from "~/components/ui/TimeField";
import { Toggle } from "~/components/ui/Toggle";
import { ToggleChip } from "~/components/ui/ToggleChip";
import { Select } from "~/components/ui/floating";
import { OS_SURFACE_CLASS } from "~/components/ui/floating/styles";
import { Z } from "~/components/ui/z";
import { useToast } from "~/components/ui/toast";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { StatusMark } from "~/components/ui/Pill";
import { formatInTimeZone } from "~/lib/timezone";
import { BOOKING_LINKS_PATH, editLinkPath, useLinkActions } from "~/booking/components/use-link-actions";
import { createLinkRequest, updateLinkRequest } from "~/booking/lib/host-client";
import { validateSlug } from "~/booking/lib/slug";
import { WindowsWeekGrid, type BusyWeek } from "~/booking/components/WindowsWeekGrid";
import {
  AHEAD_OPTIONS,
  BUFFER_OPTIONS,
  DAILY_CAP_OPTIONS,
  DAY_OPTIONS,
  EMPTY_DRAFT,
  KIND_LABEL,
  LOCATION_LABEL,
  NOTICE_OPTIONS,
  changedCount,
  draftFromLink,
  draftToInput,
  durationsLabel,
  effectiveSlug,
  failureMessage,
  minuteToTime,
  openWeekdaysOf,
  parseCustomDuration,
  previewMonth,
  timeToMinute,
  toggleDuration,
  withCurrent,
  type FieldFailure,
  type LinkDraft,
} from "~/booking/lib/host-ui";
import {
  BOOKING_DURATIONS,
  DURATION_STEP,
  LOCATION_KINDS,
  MAX_DURATION,
  MAX_DURATIONS,
  type BookingWindow,
  type HostLinkView,
} from "~/booking/lib/types";
import { TextInput } from "~/components/ui/TextInput";

export type LinkEditorProps = {
  link: HostLinkView | null;
  hostName: string;
  hostPhotoUrl: string | null;
  handle: string;
  hoursSummary: string;
  workingDays: number[];
  workingWindows: BookingWindow[];
  busyWeek: BusyWeek;
  calendarNames: string[];
  calendar: { connected: boolean; syncError: boolean };
  today: string;
  timezone: string;
};

const HOURS_URL = "/calendar?settings=hours";
const NEW_WINDOW: BookingWindow = { dayOfWeek: 1, startMinute: 9 * 60, endMinute: 17 * 60 };

function Section({ title, children }: { title: string; children: ReactNode }) {
  const chrome = useOsChrome();
  return (
    <section className="flex flex-col gap-3">
      <h2 className={chrome.heading}>{title}</h2>
      {children}
    </section>
  );
}

function Notice({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <p className="flex items-start gap-2.5 rounded-lg bg-popover px-3 py-2.5 text-sm text-muted-foreground border border-border">
      <span className="mt-0.5 shrink-0">{icon ?? <Info className="size-icon" aria-hidden />}</span>
      <span>{children}</span>
    </p>
  );
}

function FieldError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-sm text-destructive">
      {children}
    </p>
  );
}

function NumberSelect({
  label,
  value,
  options,
  onChange,
  currentLabel,
}: {
  label: string;
  value: number;
  options: { value: number; label: string }[];
  onChange: (v: number) => void;
  currentLabel: string;
}) {
  return (
    <div className="os-field-group">
      <span className="os-field-label">{label}</span>
      <Select
        ariaLabel={label}
        value={String(value)}
        onChange={(v) => onChange(Number(v))}
        options={withCurrent(options, value, currentLabel).map((o) => ({ value: String(o.value), label: o.label }))}
      />
    </div>
  );
}

function WindowsEditor({
  windows,
  onChange,
}: {
  windows: BookingWindow[];
  onChange: (next: BookingWindow[]) => void;
}) {
  const update = (i: number, patch: Partial<BookingWindow>) =>
    onChange(windows.map((w, j) => (j === i ? { ...w, ...patch } : w)));
  return (
    <div className="flex flex-col gap-2">
      {windows.map((w, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <Select
            ariaLabel="Day"
            value={String(w.dayOfWeek)}
            onChange={(v) => update(i, { dayOfWeek: Number(v) })}
            options={DAY_OPTIONS}
          />
          <TimeField
            ariaLabel="Start time"
            value={minuteToTime(w.startMinute)}
            onChange={(v) => update(i, { startMinute: timeToMinute(v, w.startMinute) })}
          />
          <span className="text-sm text-muted-foreground">to</span>
          <TimeField
            ariaLabel="End time"
            value={minuteToTime(w.endMinute)}
            onChange={(v) => update(i, { endMinute: timeToMinute(v, w.endMinute) })}
          />
          <IconButton label="Remove window" icon={X} onClick={() => onChange(windows.filter((_, j) => j !== i))} />
        </div>
      ))}
      <div>
        <Button variant="ghost" onClick={() => onChange([...windows, NEW_WINDOW])}>
          <Plus className="size-icon-sm" /> Add a window
        </Button>
      </div>
    </div>
  );
}

function GuestPreview({
  draft,
  link,
  hostName,
  hostPhotoUrl,
  openWeekdays,
  today,
}: {
  draft: LinkDraft;
  link: HostLinkView | null;
  hostName: string;
  hostPhotoUrl: string | null;
  openWeekdays: ReadonlySet<number>;
  today: string;
}) {
  const [ty, tm] = today.split("-").map(Number);
  const [offset, setOffset] = useState(0);
  const base = ty * 12 + (tm - 1) + offset;
  const year = Math.floor(base / 12);
  const month = base % 12;
  const weeks = previewMonth({
    year,
    month,
    today,
    openWeekdays,
    minNoticeMin: draft.minNoticeMin,
    maxDaysAhead: draft.maxDaysAhead,
  });
  const where = draft.locationKind === "Meet" ? LOCATION_LABEL.Meet : draft.locationText.trim() || LOCATION_LABEL[draft.locationKind];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-foreground">What guests see</h2>
        {link && (
          <a href={link.url} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-os-accent-ink hover:underline">
            Open booking page
          </a>
        )}
      </div>
      <div className="rounded-os-card border border-border bg-card">
        <div className="flex items-center gap-3 border-b border-border p-4">
          <Avatar name={hostName} photoUrl={hostPhotoUrl} size="md" />
          <div className="min-w-0">
            <p className="truncate text-base font-bold text-foreground">{draft.title.trim() || "Untitled link"}</p>
            <p className="truncate text-sm text-muted-foreground">
              {hostName} · {draft.durations.length ? durationsLabel(draft.durations) : "No length yet"} · {where}
            </p>
          </div>
        </div>
        <div className="p-4">
          <p className="text-xs font-semibold text-muted-foreground">Available days</p>
          <div className="mt-3 flex items-center justify-between">
            <p className="text-lg font-bold text-foreground">
              {formatInTimeZone(new Date(Date.UTC(year, month, 1)), "UTC", { month: "long", year: "numeric" })}
            </p>
            <div className="flex gap-1">
              <IconButton label="Previous month" icon={ChevronLeft} disabled={offset <= 0} onClick={() => setOffset(offset - 1)} />
              <IconButton label="Next month" icon={ChevronRight} onClick={() => setOffset(offset + 1)} />
            </div>
          </div>
          <div className="mt-3 grid grid-cols-7 gap-y-1 text-center text-sm" aria-label="Preview month">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <span key={d} className="pb-1 text-xs font-semibold text-os-muted">
                {d}
              </span>
            ))}
            {weeks.flat().map((cell, i) => (
              <span
                key={i}
                data-open={cell?.open ? "true" : undefined}
                className={cn(
                  "mx-auto flex h-9 w-9 items-center justify-center rounded-full",
                  cell?.open ? "bg-os-accent-ink/15 font-semibold text-os-accent-ink" : "text-os-muted",
                )}
              >
                {cell?.day ?? ""}
              </span>
            ))}
          </div>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">Highlighted days have open times under the hours and limits you set.</p>
    </div>
  );
}

export function LinkEditor(props: LinkEditorProps) {
  const { link, handle } = props;
  const chrome = useOsChrome();
  const toast = useToast();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const base = useMemo(() => (link ? draftFromLink(link) : EMPTY_DRAFT), [link]);
  const baseKey = JSON.stringify(base);
  const [draft, setDraft] = useState<LinkDraft>(base);
  const [lastKey, setLastKey] = useState(baseKey);
  if (baseKey !== lastKey) {
    setLastKey(baseKey);
    setDraft(base);
  }
  const [failure, setFailure] = useState<FieldFailure | null>(null);
  const [saving, setSaving] = useState(false);
  const actions = useLinkActions({ afterDelete: () => leaveWithoutAsking(() => navigate(BOOKING_LINKS_PATH)) });

  const set = <K extends keyof LinkDraft>(key: K, value: LinkDraft[K]) => {
    setFailure(null);
    setDraft((d) => ({ ...d, [key]: value }));
  };

  const [hoursView, setHoursView] = useState<"week" | "list">("week");
  const isMobile = useIsMobile();
  useEffect(() => {
    if (isMobile) setHoursView("list");
  }, [isMobile]);
  const [customOpen, setCustomOpen] = useState(false);
  const [customText, setCustomText] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);
  const lengthChoices = [...new Set([...BOOKING_DURATIONS, ...draft.durations])].sort((a, b) => a - b);

  function addCustomLength() {
    const minutes = parseCustomDuration(customText);
    if (minutes === null) return setCustomError(`Lengths can be ${DURATION_STEP} to ${MAX_DURATION} minutes, in steps of ${DURATION_STEP}.`);
    if (!draft.durations.includes(minutes) && draft.durations.length >= MAX_DURATIONS) {
      return setCustomError(`A link can offer up to ${MAX_DURATIONS} lengths.`);
    }
    if (!draft.durations.includes(minutes)) set("durations", toggleDuration(draft.durations, minutes));
    setCustomText("");
    setCustomOpen(false);
  }

  function discard() {
    setDraft(base);
    setFailure(null);
    setCustomOpen(false);
    setCustomText("");
    setCustomError(null);
  }

  const changes = link ? changedCount(draft, base) : 0;
  const upcoming = link?.upcomingCount ?? 0;
  const slug = effectiveSlug(draft);
  const slugChanged = link !== null && slug !== link.slug;
  const paused = link?.pausedAt != null;
  const errorFor = (field: string) => (failure?.field === field ? failureMessage(failure) : null);

  const saveError =
    failure && (failure.field === "form" ? "The link couldn't be saved. Try again." : failureMessage(failure));

  async function save() {
    const input = draftToInput(draft);
    if (!input.title) return setFailure({ field: "title", error: "invalid" });
    const slugError = draft.slugTouched && (link ? slugChanged : slug !== "") ? validateSlug(slug) : null;
    if (slugError) return setFailure({ field: "slug", error: slugError });
    setSaving(true);
    try {
      const result = link ? await updateLinkRequest(link.id, input) : await createLinkRequest(input);
      if (!result.ok) {
        setFailure(result.failure ?? { field: "form", error: "invalid" });
        if (!link && !result.failure) toast.error("Couldn't save the link. Try again.");
        return;
      }
      if (link) {
        toast.success("Changes saved.");
        await revalidator.revalidate();
      } else {
        toast.success("Link created.");
        navigate(editLinkPath(result.link.id));
      }
    } finally {
      setSaving(false);
    }
  }

  const busyNote = props.calendar.connected
    ? `Open times leave out anything busy on ${props.calendarNames.join(", ") || "your Google calendar"}, your DALI meetings and your classes.`
    : "Google Calendar is not connected, so open times only leave out your DALI meetings and your classes.";

  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
    <div className="grid min-h-0 flex-1 grid-cols-1 @3xl:grid-cols-[minmax(0,36rem)_minmax(20rem,1fr)]">
      <form
        className="os-form flex min-h-0 flex-col gap-7 overflow-y-auto px-4 pb-0 pt-6"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <PageTitle>{link ? link.title : "New booking link"}</PageTitle>
        {link && (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-4 py-3">
            <div className="flex min-w-0 items-start gap-3">
              <StatusMark meaning={paused ? "waiting" : "active"} className="mt-1.5" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">
                  {paused ? "Paused" : "Taking bookings"} · {upcoming} upcoming
                </p>
                {link.nextBookingAt && (
                  <p className="truncate text-sm text-muted-foreground">
                    Next:{" "}
                    {formatDateTime(link.nextBookingAt, props.timezone)}
                  </p>
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <Link to={`${BOOKING_LINKS_PATH}?link=${link.id}#bookings`} className="text-sm font-semibold text-os-accent-ink hover:underline">
                See bookings
              </Link>
              <Button variant="ghost" onClick={() => actions.setPaused(link.id, !paused)}>
                {paused ? "Resume link" : "Pause link"}
              </Button>
            </div>
          </div>
        )}

        <Section title="Kind">
          <Segmented
            ariaLabel="Kind"
            fullWidth
            value={draft.kind}
            onChange={(v) => set("kind", v)}
            options={[
              { value: "OneOnOne", label: KIND_LABEL.OneOnOne },
              { value: "OfficeHours", label: KIND_LABEL.OfficeHours },
            ]}
          />
          <p className="text-sm text-muted-foreground">
            {draft.kind === "OneOnOne" ? "One guest books each time." : "Several guests can share a time, up to the seats you set."}
          </p>
          {draft.kind === "OfficeHours" && (
            <div className="max-w-40">
              <FormField
                label="Seats"
                inputMode="text"
                value={String(draft.seats)}
                onChange={(v) => set("seats", Math.max(1, Math.min(50, Number(v.replace(/\D/g, "")) || 1)))}
                invalid={failure?.field === "seats"}
              />
              {errorFor("seats") && <FieldError>{errorFor("seats")}</FieldError>}
            </div>
          )}
        </Section>

        <Section title="Basics">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <FormField
                label="Title"
                value={draft.title}
                onChange={(v) => set("title", v)}
                maxLength={120}
                invalid={failure?.field === "title"}
                placeholder="General meeting"
              />
              {errorFor("title") && <FieldError>{errorFor("title")}</FieldError>}
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="os-field-group">
                <span className="os-field-label">Link</span>
                <span
                  className={cn(
                    "flex items-center rounded-lg border bg-os-field focus-within:border-ring",
                    failure?.field === "slug" ? "border-destructive" : "border-os-field-edge",
                  )}
                >
                  <span className="shrink-0 pl-3 font-mono text-sm text-os-muted">/book/{handle}/</span>
                  <TextInput
                    variant="bare"
                    mono
                    aria-label="Link"
                    aria-invalid={failure?.field === "slug" || undefined}
                    value={slug}
                    maxLength={48}
                    onChange={(e) => {
                      setFailure(null);
                      setDraft((d) => ({ ...d, slug: e.target.value.toLowerCase(), slugTouched: true }));
                    }}
                    className="flex-1 py-2 pr-3 text-sm"
                  />
                </span>
              </label>
              {errorFor("slug") && <FieldError>{errorFor("slug")}</FieldError>}
              {slugChanged && (
                <p className="text-sm text-muted-foreground">
                  The old link, /book/{handle}/{link!.slug}, keeps working and opens this one.
                </p>
              )}
            </div>
          </div>
          <FormField
            label="Description (optional)"
            multiline
            rows={2}
            value={draft.description}
            onChange={(v) => set("description", v)}
            maxLength={2000}
          />
          <div className="os-field-group">
            <span className="os-field-label">Lengths guests can pick</span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Lengths guests can pick">
              {lengthChoices.map((m) => (
                <ToggleChip key={m} on={draft.durations.includes(m)} onToggle={() => set("durations", toggleDuration(draft.durations, m))}>
                  {m} min
                </ToggleChip>
              ))}
              <ToggleChip on={customOpen} onToggle={() => setCustomOpen((o) => !o)}>
                Custom
              </ToggleChip>
            </div>
            {customOpen && (
              <div className="flex items-end gap-2">
                <div className="max-w-40">
                  <FormField
                    label="Minutes"
                    inputMode="text"
                    value={customText}
                    onChange={(v) => {
                      setCustomError(null);
                      setCustomText(v);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addCustomLength();
                      }
                    }}
                    invalid={customError !== null}
                  />
                </div>
                <Button variant="secondary" onClick={addCustomLength}>
                  Add
                </Button>
              </div>
            )}
            {customError && <FieldError>{customError}</FieldError>}
            {errorFor("durations") && <FieldError>{errorFor("durations")}</FieldError>}
          </div>
          <div className="os-field-group">
            <span className="os-field-label">Where</span>
            <Select
              ariaLabel="Where"
              value={draft.locationKind}
              onChange={(v) => set("locationKind", v)}
              options={LOCATION_KINDS.map((k) => ({ value: k, label: k === "InPerson" ? "In person" : LOCATION_LABEL[k] }))}
            />
          </div>
          {draft.locationKind !== "Meet" && (
            <FormField
              label={draft.locationKind === "InPerson" ? "Room or address" : "Phone number"}
              value={draft.locationText}
              onChange={(v) => set("locationText", v)}
              maxLength={200}
            />
          )}
          {link && upcoming > 0 && changes > 0 && (
            <Notice>
              {upcoming === 1
                ? "The upcoming booking keeps its time and length. Changes apply to new bookings only."
                : `The ${upcoming} upcoming bookings keep their time and length. Changes apply to new bookings only.`}
            </Notice>
          )}
        </Section>

        <Section title="When">
          <Radio
            name="when"
            checked={draft.useWorkingHours}
            onChange={() => set("useWorkingHours", true)}
            label="Your working hours"
            description={
              <>
                {props.hoursSummary} ·{" "}
                <a href={HOURS_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-os-accent-ink hover:underline">
                  Edit hours
                </a>
              </>
            }
          />
          <Radio
            name="when"
            checked={!draft.useWorkingHours}
            onChange={() => {
              set("useWorkingHours", false);
              if (draft.windows.length === 0) set("windows", props.workingWindows);
            }}
            label="Custom hours for this link"
          />
          {!draft.useWorkingHours && (
            <div className="flex flex-col gap-3 pl-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Segmented
                  ariaLabel="Hours view"
                  value={hoursView}
                  onChange={setHoursView}
                  options={[
                    { value: "week", label: "Week" },
                    { value: "list", label: "List" },
                  ]}
                />
                <div className="flex gap-4 text-sm font-semibold">
                  <button type="button" className="text-os-accent-ink hover:underline" onClick={() => set("windows", props.workingWindows)}>
                    Copy working hours
                  </button>
                  <button type="button" className="text-muted-foreground hover:underline" onClick={() => set("windows", [])}>
                    Clear
                  </button>
                </div>
              </div>
              {hoursView === "week" ? (
                <>
                  <WindowsWeekGrid
                    windows={draft.windows}
                    onChange={(w) => set("windows", w)}
                    busyWeek={props.busyWeek}
                    timezone={props.timezone}
                  />
                  <p className="text-sm text-os-muted">
                    Dragging down a day adds open time, and dragging an edge changes it. Guests can't book over anything
                    already on your calendar, even inside open windows.
                  </p>
                </>
              ) : (
                <WindowsEditor windows={draft.windows} onChange={(w) => set("windows", w)} />
              )}
            </div>
          )}
          {errorFor("windows") && <FieldError>{errorFor("windows")}</FieldError>}
          <Notice>{props.calendar.syncError ? `${busyNote} Calendar sync has a problem, so some busy time may be missing.` : busyNote}</Notice>
        </Section>

        <Section title="Limits">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <NumberSelect label="Minimum notice" value={draft.minNoticeMin} options={NOTICE_OPTIONS} currentLabel={`${draft.minNoticeMin} min`} onChange={(v) => set("minNoticeMin", v)} />
            <NumberSelect label="How far ahead" value={draft.maxDaysAhead} options={AHEAD_OPTIONS} currentLabel={`${draft.maxDaysAhead} days`} onChange={(v) => set("maxDaysAhead", v)} />
            <NumberSelect label="Time between" value={draft.bufferMin} options={BUFFER_OPTIONS} currentLabel={`${draft.bufferMin} min`} onChange={(v) => set("bufferMin", v)} />
            <NumberSelect label="Most per day" value={draft.dailyCap} options={DAILY_CAP_OPTIONS} currentLabel={String(draft.dailyCap)} onChange={(v) => set("dailyCap", v)} />
          </div>
        </Section>

        <Section title="Who can book">
          <Segmented
            ariaLabel="Who can book"
            value={draft.audience}
            onChange={(v) => set("audience", v)}
            options={[
              { value: "AnyoneWithLink", label: "Anyone with the link" },
              { value: "MembersOnly", label: "DALI members only" },
            ]}
          />
          <Toggle
            checked={draft.listed}
            onChange={(e) => set("listed", e.target.checked)}
            label="Show on your booking page"
            description="When this is off, the link works only for people who already have it."
            tone="os"
          />
        </Section>

        {link ? (
          <>
            <Button variant="ghost" tone="danger" className="-ml-3 mb-6 self-start" onClick={() => actions.requestDelete(link)}>
              Delete link
            </Button>
            <SaveBar className="mt-auto" dirty={changes > 0} saving={saving} error={saveError} onDiscard={discard} />
          </>
        ) : (
          <div className={cn("sticky bottom-4 mt-auto flex min-h-[56px] items-center justify-end gap-2 py-2 pl-5 pr-3", OS_SURFACE_CLASS, Z.sticky)}>
            <Link to={BOOKING_LINKS_PATH} className={buttonClasses("ghost")}>
              Cancel
            </Link>
            <Button type="submit" pending={saving}>
              Create link
            </Button>
          </div>
        )}
      </form>

      <aside className={cn(chrome.card, "m-4 hidden min-h-0 overflow-y-auto p-5 @3xl:block")} aria-label="Preview">
        <GuestPreview
          draft={draft}
          link={link}
          hostName={props.hostName}
          hostPhotoUrl={props.hostPhotoUrl}
          openWeekdays={openWeekdaysOf(draft, props.workingDays)}
          today={props.today}
        />
      </aside>
    </div>
      {actions.dialogNode}
    </div>
  );
}
