import { useEffect, useRef, useState, type ReactNode } from "react";
import { useFetcher } from "react-router";
import { pendingForm, useFetcherErrorToast } from "~/calendar/lib/fetcher-pending";
import { Pencil, Trash2, Plus, Check, ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import { TimeField as TimeComboField } from "~/components/ui/TimeField";
import { Select, Tooltip } from "~/components/ui/floating";
import { useDialog } from "~/components/ui/dialog";
import { SearchInput } from "~/components/ui/SearchInput";
import { Checkbox } from "~/components/ui/Checkbox";
import { IconButton } from "~/components/ui/IconButton";
import { Button, buttonClasses } from "~/components/ui/Button";
import { cn } from "~/lib/cn";
import { DARTMOUTH_PERIODS, getPeriod, periodSummary, periodMeetings } from "~/calendar/lib/dartmouth-periods";
import {
  destinationValue,
  classRowSummary,
  dateRange,
  formatCourseTitle,
  formatCourseLocation,
  meetingLine,
} from "~/calendar/lib/class-format";
import { sessionLocation, sessionsToMeetings, type OfferingLevel, type OfferingSession } from "~/calendar/lib/offering";
import type { LoaderData, MemberClassDTO, CourseHitDTO } from "~/calendar/lib/types";
import { requirementName } from "~/calendar/lib/distributives";
import { minToHHMM, CUSTOM_WEEKDAYS, currentDestinationValue } from "~/calendar/lib/composer-fields";
import { TextInput } from "~/components/ui/TextInput";

const fieldButton =
  "w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-left inline-flex items-center justify-between gap-1 hover:bg-muted/40";

export function LevelBadge({ level }: { level: OfferingLevel | null }) {
  if (!level) return null;
  return (
    <span
      className={cn(
        "shrink-0 rounded-md px-1.5 py-px text-[11px] font-semibold",
        level === "Grad" ? "bg-[var(--os-role-violet-fill)] text-[var(--os-role-violet-ink)]" : "bg-[var(--os-role-slate-fill)] text-[var(--os-role-slate-ink)]",
      )}
    >
      {level}
    </span>
  );
}

function Tag({ children, title }: { children: string; title?: string | null }) {
  const tag = (
    <span className="shrink-0 rounded-md bg-os-well px-1.5 py-px text-[11px] font-semibold text-os-grey">
      {children}
    </span>
  );
  return title ? <Tooltip content={title}>{tag}</Tooltip> : tag;
}

export function requirementTags(hit: Pick<CourseHitDTO, "distributives" | "worldCulture">): string[] {
  const culture = (hit.worldCulture ?? "").split(",").map((c) => c.trim()).filter(Boolean);
  return [...hit.distributives, ...culture];
}

export function updatedCopy(summary: string): string {
  return `Updated. ${summary.replace(/\s*\(was [^)]*\)/g, "")}`;
}

export function ClassChangeNotice({ c }: { c: MemberClassDTO }) {
  const refresh = useFetcher<{ error?: string } | null>();
  const keep = useFetcher<{ error?: string } | null>();
  useFetcherErrorToast(refresh);
  useFetcherErrorToast(keep);
  const [done, setDone] = useState<string | null>(null);
  const lastSummary = useRef(c.pendingChange?.summary ?? "");
  if (c.pendingChange) lastSummary.current = c.pendingChange.summary;

  const wasUpdating = useRef(false);
  useEffect(() => {
    if (refresh.state !== "idle") wasUpdating.current = true;
    else if (wasUpdating.current) {
      wasUpdating.current = false;
      if (!refresh.data?.error) setDone(updatedCopy(lastSummary.current));
    }
  }, [refresh.state, refresh.data]);

  if (done) {
    return (
      <div className="flex items-center gap-3 bg-[var(--os-role-green-fill)] px-3 py-2 text-sm text-[var(--os-role-green-ink)]">
        <p className="min-w-0 flex-1">{done}</p>
        <button type="button" onClick={() => setDone(null)} className="shrink-0 text-xs font-semibold">
          Dismiss
        </button>
      </div>
    );
  }
  if (!c.pendingChange || pendingForm(keep)) return null;

  const updating = refresh.state !== "idle";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 bg-[var(--os-role-amber-fill)] px-3 py-2 text-sm text-[var(--os-role-amber-ink)]">
      <p className="min-w-0 flex-1">
        {updating ? (
          <>
            <span className="font-bold">Updating your calendar.</span> {c.pendingChange.summary}
          </>
        ) : (
          <>
            <span className="font-bold">Dartmouth changed this class.</span> {c.pendingChange.summary}
          </>
        )}
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <Button
          variant="secondary"
          size="xs"
          disabled={updating}
          onClick={() => refresh.submit({ intent: "class-refresh", classId: c.id }, { method: "post" })}
        >
          {updating && <RefreshCw className="h-3 w-3 animate-spin" aria-hidden />}
          {updating ? "Updating…" : "Update calendar"}
        </Button>
        {!updating && (
          <button
            type="button"
            className="text-xs font-semibold"
            onClick={() => keep.submit({ intent: "class-keep-mine", classId: c.id }, { method: "post" })}
          >
            Keep mine
          </button>
        )}
      </div>
    </div>
  );
}

export function ManagedClassRow({
  c,
  onEdit,
  onRemoved,
}: {
  c: MemberClassDTO;
  onEdit: () => void;
  onRemoved: () => void;
}) {
  const removeFetcher = useFetcher<{ error?: string } | null>();
  useFetcherErrorToast(removeFetcher);
  const dialog = useDialog();
  if (pendingForm(removeFetcher)) return null;
  const details = [
    classRowSummary(c.meetings),
    c.location,
    c.sectionDates ? dateRange(c.sectionDates.startDate, c.sectionDates.endDate) : null,
    c.destinationLabel,
    c.kept ? "Kept your version" : null,
  ].filter(Boolean);
  return (
    <li className="overflow-hidden rounded-os-card border border-os-container bg-os-bg">
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <span className="h-3 w-3 shrink-0 rounded-[3px] bg-navy" />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-semibold text-foreground">{c.title}</span>
            <LevelBadge level={c.level} />
            {c.sectionType && <span className="shrink-0 text-xs text-os-muted">{c.sectionType}</span>}
            {!c.offeringCrn && <span className="shrink-0 text-xs text-os-muted">Added by hand</span>}
          </div>
          <div className="truncate text-[13px] text-os-grey">{details.join(" · ")}</div>
        </div>
        <IconButton label={`Edit ${c.title}`} icon={Pencil} onClick={onEdit} />
        <IconButton
          label={`Remove ${c.title}`}
          icon={Trash2}
          tone="destructive"
          onClick={async () => {
            const ok = await dialog.confirm({
              title: `Remove "${c.title}"?`,
              description: c.destinationLabel?.startsWith("Google")
                ? "Removes this class from DALI and deletes the recurring event from your Google calendar."
                : "Removes this class from your DALI calendar.",
              tone: "destructive",
              confirmLabel: "Remove class",
            });
            if (ok) {
              onRemoved();
              removeFetcher.submit({ intent: "class-remove", classId: c.id }, { method: "post" });
            }
          }}
        />
      </div>
      <ClassChangeNotice c={c} />
    </li>
  );
}

export function QuickAddButton({
  added,
  disabled,
  fields,
}: {
  added: boolean;
  disabled: boolean;
  fields: Record<string, string>;
}) {
  const fetcher = useFetcher<{ error?: string } | null>();
  useFetcherErrorToast(fetcher);
  if (added || pendingForm(fetcher)) {
    return (
      <span className="flex h-7 shrink-0 items-center gap-1 px-2.5 text-xs text-muted-foreground">
        <Check className="h-3.5 w-3.5" /> Added
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => fetcher.submit(fields, { method: "post" })}
      disabled={disabled}
      className={buttonClasses("ghost", "xs")}
      title="Add this class now"
    >
      <Plus className="h-3.5 w-3.5" /> Add
    </button>
  );
}

const sessionLabel = (s: OfferingSession, periodCode: string | null) =>
  s.isXHour ? "X-hour" : periodCode && getPeriod(periodCode) ? `Period ${periodCode}` : "Meets";

function MeetingRows({ hit }: { hit: CourseHitDTO }) {
  const rows = [...hit.sessions].sort((a, b) => Number(a.isXHour) - Number(b.isXHour));
  return (
    <dl className="grid grid-cols-[4.5rem_1fr] gap-x-2 gap-y-0.5 text-[13px]">
      {rows.map((s, i) => (
        <div key={i} className="contents">
          <dt className="text-xs font-semibold leading-5 text-os-muted">{sessionLabel(s, hit.periodCode)}</dt>
          <dd className="leading-5 text-foreground">{meetingLine(s, sessionLocation(s))}</dd>
        </div>
      ))}
      {hit.instructors.length > 0 && (
        <div className="contents">
          <dt className="text-xs font-semibold leading-5 text-os-muted">Taught by</dt>
          <dd className="leading-5 text-foreground">{hit.instructors.map((p) => p.name ?? p.netid).join(", ")}</dd>
        </div>
      )}
    </dl>
  );
}

export function hitLocation(hit: CourseHitDTO): string {
  const main = hit.sessions.find((s) => !s.isXHour);
  return (main && sessionLocation(main)) || formatCourseLocation({ building: hit.building, room: hit.room });
}

export function hitSummary(hit: CourseHitDTO): string {
  const mains = hit.sessions
    .filter((s) => !s.isXHour)
    .sort((a, b) => b.days.length - a.days.length || Math.min(...a.days) - Math.min(...b.days));
  const when =
    mains.length > 0
      ? mains.map((m) => meetingLine(m, sessionLocation(m))).join(", ")
      : "Arranged with the instructor, no set time";
  const who = hit.instructors.find((p) => p.isPrimary) ?? hit.instructors[0];
  return [when, who ? who.name ?? who.netid : null].filter(Boolean).join(" · ");
}

function CourseResultRow({
  hit,
  expanded,
  onToggle,
  onPick,
  quickAdd,
}: {
  hit: CourseHitDTO;
  expanded: boolean;
  onToggle: () => void;
  onPick: () => void;
  quickAdd: ReactNode;
}) {
  const extras = [
    hit.enrollLimit != null ? `Limit ${hit.enrollLimit}` : null,
    hit.crosslist ? `Also ${hit.crosslist}` : null,
  ].filter(Boolean);
  return (
    <div className={cn("flex items-start gap-3 rounded-os-item px-2.5 py-2.5", expanded ? "bg-os-hover" : "hover:bg-os-hover")}>
      <button type="button" onClick={onPick} className="flex min-w-0 flex-1 flex-col gap-1.5 text-left">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 text-sm font-bold text-foreground">
            {hit.subject} {hit.number}.{hit.section}
          </span>
          <span className="truncate text-sm font-medium text-foreground">{hit.title}</span>
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <LevelBadge level={hit.level} />
          {hit.sectionType && <Tag>{hit.sectionType}</Tag>}
          {requirementTags(hit).map((d) => (
            <Tag key={d} title={requirementName(d)}>
              {d}
            </Tag>
          ))}
          {expanded ? (
            extras.length > 0 && <span className="text-xs text-os-muted">{extras.join(" · ")}</span>
          ) : (
            <span className="truncate text-[13px] text-os-grey">{hitSummary(hit)}</span>
          )}
        </span>
      </button>
      <div className="flex w-[7rem] shrink-0 items-center justify-end gap-1">
        {quickAdd}
        <IconButton
          label={expanded ? `Hide details for ${hit.subject} ${hit.number}.${hit.section}` : `Show details for ${hit.subject} ${hit.number}.${hit.section}`}
          icon={expanded ? ChevronUp : ChevronDown}
          onClick={onToggle}
        />
      </div>
    </div>
  );
}

function CourseDetails({ hit }: { hit: CourseHitDTO }) {
  return (
    <div className="flex flex-col gap-2 px-2.5 pb-3 pl-2.5 pr-[8.5rem]">
      {(hit.sessions.length > 0 || hit.instructors.length > 0) && <MeetingRows hit={hit} />}
      {(hit.description || hit.prerequisites) && (
        <div className="flex flex-col gap-1.5 rounded-os-item border border-os-container bg-os-bg px-3 py-2.5 text-[13px] leading-[19px] text-os-grey">
          {hit.description && <p>{hit.description}</p>}
          {hit.prerequisites && (
            <p>
              <span className="font-semibold text-foreground">Prerequisites</span> {hit.prerequisites}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

const TIMES_A_WEEK = ["", "once a week", "twice a week", "three times a week", "four times a week", "five times a week"];

export function repeatsCopy(hit: CourseHitDTO, includeXHour: boolean): string {
  const main = hit.sessions.filter((s) => !s.isXHour);
  const days = new Set(main.flatMap((s) => s.days)).size;
  const freq = TIMES_A_WEEK[days] ?? `${days} days a week`;
  const x = includeXHour && hit.sessions.some((s) => s.isXHour) ? " plus the x-hour" : "";
  const span = hit.startDate && hit.endDate ? ` from ${dateRange(hit.startDate, hit.endDate)}` : "";
  return `Repeats weekly${span}, ${freq}${x}`;
}

function PickedSection({
  hit,
  includeXHour,
  onToggleXHour,
  onClear,
  onSetTimes,
}: {
  hit: CourseHitDTO;
  includeXHour: boolean;
  onToggleXHour: () => void;
  onClear: () => void;
  onSetTimes: () => void;
}) {
  const main = hit.sessions.filter((s) => !s.isXHour);
  const xhour = hit.sessions.filter((s) => s.isXHour);
  const meta = [
    hit.startDate && hit.endDate ? dateRange(hit.startDate, hit.endDate) : null,
    hit.instructors.map((p) => p.name ?? p.netid).join(", ") || null,
  ].filter(Boolean);
  return (
    <div className="flex flex-col gap-2.5 rounded-os-item border border-os-container bg-os-bg p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="shrink-0 text-sm font-bold text-foreground">
              {hit.subject} {hit.number}.{hit.section}
            </span>
            <span className="truncate text-sm font-medium text-foreground">{hit.title}</span>
          </span>
          <span className="flex min-w-0 items-center gap-1.5">
            <LevelBadge level={hit.level} />
            {hit.sectionType && <Tag>{hit.sectionType}</Tag>}
            {meta.length > 0 && <span className="truncate text-xs text-os-muted">{meta.join(" · ")}</span>}
          </span>
        </div>
        <button type="button" onClick={onClear} className="shrink-0 text-[13px] font-semibold text-os-accent-ink">
          Clear
        </button>
      </div>
      <div className="h-px bg-os-container" />
      <div className="flex flex-col gap-2">
        {main.map((s, i) => (
          <div key={`m${i}`} className="flex items-center gap-2.5 text-[13px]">
            <Checkbox checked disabled onChange={() => {}} aria-label="Main meeting, always included" />
            <span className="w-[4.25rem] shrink-0 text-xs font-semibold text-os-muted">{sessionLabel(s, hit.periodCode)}</span>
            <span className="text-foreground">{meetingLine(s, sessionLocation(s))}</span>
          </div>
        ))}
        {xhour.map((s, i) => (
          <label key={`x${i}`} className="flex items-center gap-2.5 text-[13px]">
            <Checkbox checked={includeXHour} onChange={onToggleXHour} aria-label="Include the x-hour" />
            <span className="w-[4.25rem] shrink-0 text-xs font-semibold text-os-muted">X-hour</span>
            <span className="text-foreground">{meetingLine(s, sessionLocation(s))}</span>
          </label>
        ))}
      </div>
      <p className="text-[13px] text-os-muted">
        Meets at a different time?{" "}
        <button type="button" onClick={onSetTimes} className="font-semibold text-os-accent-ink">
          Set times yourself
        </button>
      </p>
    </div>
  );
}

function NotTakingClasses({ termId, termCode, optedOut }: { termId: string; termCode: string; optedOut: boolean }) {
  const fetcher = useFetcher<{ error?: string } | null>();
  useFetcherErrorToast(fetcher);
  const pending = Boolean(pendingForm(fetcher));
  const showOptedOut = pending ? fetcher.formData?.get("undo") !== "1" : optedOut;
  const submit = (undo: boolean) =>
    fetcher.submit({ intent: "class-term-optout", termId, ...(undo ? { undo: "1" } : {}) }, { method: "post" });
  if (showOptedOut) {
    return (
      <div className="flex items-center gap-3.5 rounded-os-item border border-os-container bg-os-bg p-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">You're not taking classes in {termCode}</p>
          <p className="text-[13px] text-os-grey">We won't remind you to add classes this term.</p>
        </div>
        <Button variant="secondary" size="sm" disabled={pending} onClick={() => submit(true)}>
          I'm taking classes
        </Button>
      </div>
    );
  }
  return (
    <p className="text-[13px] text-os-muted">
      Off this term?{" "}
      <button type="button" disabled={pending} onClick={() => submit(false)} className="font-semibold text-os-accent-ink">
        I'm not taking classes in {termCode}
      </button>
    </p>
  );
}

export function ClassesManagerBody({ data }: { data: LoaderData }) {
  const fetcher = useFetcher<{ error?: string } | null>();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState(""); // "" | period code | "custom" | "section"
  const [includeXHour, setIncludeXHour] = useState(false);
  const [customDays, setCustomDays] = useState<number[]>([]);
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [location, setLocation] = useState("");
  const [destination, setDestination] = useState(() => {
    const first = data.classDestinations[0];
    return first ? destinationValue(first) : "";
  });
  const [selectedTermId, setSelectedTermId] = useState(data.classTerm?.id ?? "");

  const courseFetcher = useFetcher<{ courses: CourseHitDTO[] }>();
  const [courseQuery, setCourseQuery] = useState("");
  const [showCourseResults, setShowCourseResults] = useState(false);
  const [expandedCrn, setExpandedCrn] = useState<string | null>(null);
  const [picked, setPicked] = useState<{
    crn: string;
    subject: string;
    number: string;
    section: string;
  } | null>(null);
  const [pickedHit, setPickedHit] = useState<CourseHitDTO | null>(null);
  const [unknownPeriodHint, setUnknownPeriodHint] = useState("");

  function resetForm() {
    setEditingId(null);
    setTitle("");
    setMode("");
    setIncludeXHour(false);
    setCustomDays([]);
    setCustomStart("");
    setCustomEnd("");
    setLocation("");
    setCourseQuery("");
    setShowCourseResults(false);
    setExpandedCrn(null);
    setPicked(null);
    setPickedHit(null);
    setUnknownPeriodHint("");
  }

  const prevState = useRef(fetcher.state);
  useEffect(() => {
    if (prevState.current !== "idle" && fetcher.state === "idle" && !fetcher.data?.error) resetForm();
    prevState.current = fetcher.state;
  }, [fetcher.state, fetcher.data]);

  function startEdit(c: MemberClassDTO) {
    setEditingId(c.id);
    setTitle(c.title);
    setLocation(c.location ?? "");
    setDestination(currentDestinationValue(c));
    setCourseQuery("");
    setShowCourseResults(false);
    setUnknownPeriodHint("");
    setPickedHit(null);
    setPicked(
      c.offeringCrn
        ? { crn: c.offeringCrn, subject: c.subject ?? "", number: c.courseNumber ?? "", section: c.section ?? "" }
        : null,
    );
    if (c.periodCode) {
      setMode(c.periodCode);
      setIncludeXHour(c.meetings.some((m) => m.kind === "xhour"));
    } else {
      setMode("custom");
      const main = c.meetings.find((m) => m.kind === "main");
      setCustomDays(main?.days ?? []);
      setCustomStart(main ? minToHHMM(main.startMin) : "");
      setCustomEnd(main ? minToHHMM(main.endMin) : "");
    }
  }

  const trimmedCourseQuery = courseQuery.trim();
  useEffect(() => {
    if (!selectedTermId || trimmedCourseQuery.length < 2) return;
    const t = setTimeout(() => {
      const params = new URLSearchParams({ termId: selectedTermId, q: trimmedCourseQuery });
      courseFetcher.load(`/api/timetable/courses?${params.toString()}`);
    }, 220);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trimmedCourseQuery, selectedTermId]);

  const courseHits = courseFetcher.data?.courses ?? [];
  const courseSearching = courseFetcher.state !== "idle";
  const addedCrns = new Set(
    data.memberClasses.filter((c) => c.termId === selectedTermId && c.offeringCrn).map((c) => c.offeringCrn),
  );
  const termCode = data.classTerms.find((t) => t.id === selectedTermId)?.code ?? data.classTerm?.code ?? "";
  const optedOut = data.notTakingClassTermIds?.includes(selectedTermId) ?? false;

  function pickCourse(c: CourseHitDTO) {
    setTitle(formatCourseTitle({ subject: c.subject, number: c.number, title: c.title }));
    setLocation(hitLocation(c));
    setPicked({ crn: c.crn, subject: c.subject, number: c.number, section: c.section });
    setIncludeXHour(c.sessions.some((s) => s.isXHour));
    if (c.sessions.length > 0) {
      setPickedHit(c);
      setMode("section");
      setUnknownPeriodHint("");
    } else {
      setPickedHit(null);
      setMode("");
      setUnknownPeriodHint(c.periodText || "Arranged with the instructor");
    }
    setCourseQuery("");
    setShowCourseResults(false);
    setExpandedCrn(null);
  }

  function setTimesYourself() {
    const main = pickedHit?.sessions.find((s) => !s.isXHour);
    setMode("custom");
    setCustomDays(main?.days ?? []);
    setCustomStart(main ? minToHHMM(main.startMin) : "");
    setCustomEnd(main ? minToHHMM(main.endMin) : "");
    setPickedHit(null);
  }

  const canQuickAdd = (c: CourseHitDTO) => c.sessions.length > 0 || Boolean(c.periodCode && getPeriod(c.periodCode));
  const quickAddFields = (c: CourseHitDTO) => ({
    intent: "class-add",
    title: formatCourseTitle({ subject: c.subject, number: c.number, title: c.title }),
    periodCode: c.periodCode && getPeriod(c.periodCode) ? c.periodCode : "",
    includeXHour: "",
    destination,
    termId: selectedTermId,
    location: hitLocation(c),
    offeringCrn: c.crn,
    courseSubject: c.subject,
    courseNumber: c.number,
    courseSection: c.section,
  });

  const isSection = mode === "section" && pickedHit !== null;
  const isPeriod = mode !== "" && mode !== "custom" && mode !== "section";
  const period = isPeriod ? getPeriod(mode) : undefined;
  const submitting = fetcher.state !== "idle";
  const canSubmit =
    title.trim() !== "" &&
    destination !== "" &&
    (isSection || isPeriod || (mode === "custom" && customDays.length > 0 && customStart !== "" && customEnd !== ""));

  const periodOptions = [
    { value: "", label: "Choose a class period…" },
    ...DARTMOUTH_PERIODS.map((p) => ({ value: p.code, label: periodSummary(p) })),
    { value: "custom", label: "Custom day & time…" },
  ];

  const hhmm = (s: string) => {
    const [h, m] = s.split(":").map(Number);
    return h * 60 + m;
  };
  const prospectiveMeetings: { days: number[]; startMin: number; endMin: number }[] = isSection
    ? sessionsToMeetings(pickedHit.sessions, includeXHour)
    : isPeriod
      ? periodMeetings(mode, includeXHour)
      : mode === "custom" && customDays.length > 0 && customStart !== "" && customEnd !== ""
        ? [{ days: customDays, startMin: hhmm(customStart), endMin: hhmm(customEnd) }]
        : [];
  const overlapClass = data.memberClasses.find(
    (c) =>
      c.termId === selectedTermId &&
      c.id !== editingId &&
      c.meetings.some((m) =>
        prospectiveMeetings.some(
          (p) => p.days.some((d) => m.days.includes(d)) && p.startMin < m.endMin && m.startMin < p.endMin,
        ),
      ),
  );
  const overlapDays = overlapClass
    ? [
        ...new Set(
          prospectiveMeetings.flatMap((p) =>
            p.days.filter((d) =>
              overlapClass.meetings.some((m) => m.days.includes(d) && p.startMin < m.endMin && m.startMin < p.endMin),
            ),
          ),
        ),
      ]
    : [];
  const DAY_PLURAL = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
  const overlapText = overlapDays
    .sort((a, b) => a - b)
    .map((d) => DAY_PLURAL[d])
    .join(" and ")
    .replace(/ and (?=.* and )/g, ", ");

  const termClasses = data.memberClasses.filter((c) => c.termId === selectedTermId);

  return (
    <>
      {!data.classTerm ? (
        <p className="text-sm text-muted-foreground">There's no active term to add classes to yet.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {termClasses.length > 0 && (
            <ul className="flex flex-col gap-1.5">
              {termClasses.map((c) => (
                <ManagedClassRow
                  key={c.id}
                  c={c}
                  onEdit={() => startEdit(c)}
                  onRemoved={() => {
                    if (editingId === c.id) resetForm();
                  }}
                />
              ))}
            </ul>
          )}

          {termClasses.length === 0 && optedOut && !editingId ? (
            <>
              {data.classTerms.length > 1 && (
                <label className="flex flex-col gap-1 text-sm">
                  <span className="text-muted-foreground">Term</span>
                  <Select
                    value={selectedTermId}
                    onChange={setSelectedTermId}
                    options={data.classTerms.map((t) => ({ value: t.id, label: t.code }))}
                    placeholder="Choose a term…"
                    buttonClassName={fieldButton}
                  />
                </label>
              )}
              <NotTakingClasses termId={selectedTermId} termCode={termCode} optedOut />
            </>
          ) : (
            <fetcher.Form method="post" className="flex flex-col gap-3">
              <input type="hidden" name="intent" value={editingId ? "class-update" : "class-add"} />
              {editingId && <input type="hidden" name="classId" value={editingId} />}
              <input
                type="hidden"
                name="periodCode"
                value={isPeriod ? mode : isSection && pickedHit.periodCode && getPeriod(pickedHit.periodCode) ? pickedHit.periodCode : ""}
              />
              <input
                type="hidden"
                name="includeXHour"
                value={(isSection && includeXHour) || (isPeriod && includeXHour && period?.xhour) ? "1" : ""}
              />
              <input type="hidden" name="customDays" value={mode === "custom" ? customDays.join(",") : ""} />
              <input type="hidden" name="customStart" value={mode === "custom" ? customStart : ""} />
              <input type="hidden" name="customEnd" value={mode === "custom" ? customEnd : ""} />
              <input type="hidden" name="destination" value={destination} />
              <input type="hidden" name="termId" value={selectedTermId} />
              <input type="hidden" name="offeringCrn" value={picked?.crn ?? ""} />
              <input type="hidden" name="courseSubject" value={picked?.subject ?? ""} />
              <input type="hidden" name="courseNumber" value={picked?.number ?? ""} />
              <input type="hidden" name="courseSection" value={picked?.section ?? ""} />
              {isSection && <input type="hidden" name="location" value={location} />}

              {termClasses.length > 0 && <p className="pt-2 text-[13px] font-bold text-foreground">Add a class</p>}

              {data.classTerms.length > 1 && (
                <label className="flex flex-col gap-1 text-sm">
                  <span className="text-muted-foreground">Term</span>
                  <Select
                    value={selectedTermId}
                    onChange={setSelectedTermId}
                    options={data.classTerms.map((t) => ({ value: t.id, label: t.code }))}
                    placeholder="Choose a term…"
                    buttonClassName={fieldButton}
                  />
                </label>
              )}

              <div className="relative flex flex-col gap-1 text-sm">
                <span className="text-muted-foreground">Find your course (optional)</span>
                <SearchInput
                  size="sm"
                  value={courseQuery}
                  onChange={(e) => {
                    setCourseQuery(e.target.value);
                    setShowCourseResults(true);
                  }}
                  onFocus={() => setShowCourseResults(true)}
                  placeholder="Search the timetable, e.g. COSC 52"
                  containerClassName="w-full"
                />
                {showCourseResults && trimmedCourseQuery.length >= 2 && (
                  <div className="absolute left-0 right-0 top-full z-20 mt-1 flex max-h-[28rem] flex-col overflow-y-auto rounded-[10px] border border-os-container bg-os-bg p-1 shadow-lg">
                    {courseHits.length > 0 ? (
                      <>
                        <div className="flex items-center justify-between px-2.5 pb-2 pt-1.5 text-xs text-os-muted">
                          <span>
                            {courseHits.length} {courseHits.length === 1 ? "section" : "sections"} in {termCode}
                          </span>
                          <span>From Dartmouth's timetable</span>
                        </div>
                        {courseHits.map((c) => {
                          const added = addedCrns.has(c.crn);
                          const expanded = expandedCrn === c.crn;
                          return (
                            <div key={c.crn} className={cn("rounded-os-item", expanded && "bg-os-hover")}>
                              <CourseResultRow
                                hit={c}
                                expanded={expanded}
                                onToggle={() => setExpandedCrn(expanded ? null : c.crn)}
                                onPick={() => pickCourse(c)}
                                quickAdd={
                                  added || canQuickAdd(c) ? (
                                    <QuickAddButton added={added} disabled={!destination} fields={quickAddFields(c)} />
                                  ) : null
                                }
                              />
                              {expanded && <CourseDetails hit={c} />}
                            </div>
                          );
                        })}
                      </>
                    ) : (
                      <p className="px-2.5 py-2 text-xs text-muted-foreground">
                        {courseSearching ? "Searching…" : "No matches. Type the class in yourself below."}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {isSection ? (
                <PickedSection
                  hit={pickedHit}
                  includeXHour={includeXHour}
                  onToggleXHour={() => setIncludeXHour((v) => !v)}
                  onClear={resetForm}
                  onSetTimes={setTimesYourself}
                />
              ) : (
                <>
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="text-muted-foreground">When</span>
                    <Select
                      value={mode}
                      onChange={setMode}
                      options={periodOptions}
                      placeholder="Choose a class period…"
                      buttonClassName={fieldButton}
                    />
                  </label>

                  {unknownPeriodHint && mode === "" && (
                    <p className="text-xs text-os-amber">
                      Dartmouth lists this as “{unknownPeriodHint}”. Pick a matching period above, or choose a custom
                      day and time.
                    </p>
                  )}

                  {isPeriod && period && (
                    <>
                      <p className="text-xs text-muted-foreground">{periodSummary(period)}</p>
                      {period.xhour && (
                        <label className="flex items-center gap-2 text-sm text-foreground">
                          <Checkbox checked={includeXHour} onChange={() => setIncludeXHour((v) => !v)} />
                          Include the x-hour
                        </label>
                      )}
                    </>
                  )}

                  {mode === "custom" && (
                    <div className="flex flex-col gap-2">
                      <div className="flex flex-wrap gap-1">
                        {CUSTOM_WEEKDAYS.map((d) => {
                          const on = customDays.includes(d.n);
                          return (
                            <button
                              key={d.n}
                              type="button"
                              onClick={() =>
                                setCustomDays((prev) => (on ? prev.filter((x) => x !== d.n) : [...prev, d.n]))
                              }
                              className={cn(
                                "rounded-full border px-2.5 py-1 text-xs",
                                on ? "border-transparent bg-os-accent text-os-bg" : "border-border text-muted-foreground",
                              )}
                            >
                              {d.label}
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex items-center gap-2 text-sm">
                        <TimeComboField value={customStart} onChange={setCustomStart} ariaLabel="Class start time" className="min-w-0 flex-1" />
                        <span className="text-muted-foreground">to</span>
                        <TimeComboField value={customEnd} onChange={setCustomEnd} ariaLabel="Class end time" className="min-w-0 flex-1" />
                      </div>
                    </div>
                  )}

                  <label className="flex flex-col gap-1 text-sm">
                    <span className="text-muted-foreground">Location (optional)</span>
                    <TextInput
                      name="location"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      placeholder="e.g. Kemeny 008"
                    />
                  </label>
                </>
              )}

              <div className="flex flex-col gap-3 sm:flex-row">
                <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
                  <span className="text-muted-foreground">{isSection ? "Name on your calendar" : "Class"}</span>
                  <TextInput
                    name="title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. COSC 52 Full-Stack Web Development"
                  />
                </label>
                {data.classDestinations.length > 0 && (
                  <label className="flex flex-col gap-1 text-sm sm:w-64">
                    <span className="text-muted-foreground">Add to</span>
                    <Select
                      value={destination}
                      onChange={setDestination}
                      options={data.classDestinations.map((d) => ({ value: destinationValue(d), label: d.label }))}
                      placeholder="Where should classes go?"
                      buttonClassName={fieldButton}
                    />
                  </label>
                )}
              </div>

              {data.classDestinations.length === 0 && (
                <p className="text-xs text-muted-foreground">Connect a Google calendar you can write to to add classes.</p>
              )}

              {overlapClass && (
                <p className="text-[13px] text-os-amber">
                  This overlaps {overlapClass.title}
                  {overlapText ? ` on ${overlapText}` : ""}.
                </p>
              )}

              {fetcher.data?.error && <p className="text-xs text-destructive">{fetcher.data.error}</p>}

              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" size="sm" disabled={!canSubmit || submitting}>
                  {editingId ? "Save class" : "Add class"}
                </Button>
                {editingId && (
                  <Button variant="ghost" size="sm" onClick={resetForm}>
                    Cancel
                  </Button>
                )}
                {isSection && <span className="text-[13px] text-os-muted">{repeatsCopy(pickedHit, includeXHour)}</span>}
              </div>

              {!editingId && termClasses.length === 0 && (
                <NotTakingClasses termId={selectedTermId} termCode={termCode} optedOut={false} />
              )}
            </fetcher.Form>
          )}
        </div>
      )}
    </>
  );
}
