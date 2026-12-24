import { useEffect, useRef, useState, type ReactNode } from "react";
import { HuntSpot } from "~/components/activities/HuntSpot";
import { useFetcher } from "react-router";
import { pendingForm, useFetcherErrorToast } from "~/calendar/lib/fetcher-pending";
import { Pencil, Trash2, Plus, Check, ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import { TimeField as TimeComboField } from "~/components/ui/TimeField";
import { Select, Tooltip } from "~/components/ui/floating";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { SearchInput } from "~/components/ui/SearchInput";
import { Checkbox } from "~/components/ui/Checkbox";
import { IconButton } from "~/components/ui/IconButton";
import { Button, buttonClasses } from "~/components/ui/Button";
import { TextInput } from "~/components/ui/TextInput";
import { Z } from "~/components/ui/z";
import { cn } from "~/lib/cn";
import { DARTMOUTH_PERIODS, getPeriod, periodSummary, periodMeetings } from "~/calendar/lib/dartmouth-periods";
import {
  destinationValue,
  dateRange,
  dayNames,
  formatCourseTitle,
  formatCourseLocation,
  meetingLine,
  normalizeCourseNumber,
} from "~/calendar/lib/class-format";
import { sessionLocation, type OfferingLevel, type OfferingSession } from "~/calendar/lib/offering";
import type { LoaderData, MemberClassDTO, CourseHitDTO } from "~/calendar/lib/types";
import { requirementName } from "~/calendar/lib/distributives";
import { minToHHMM, CUSTOM_WEEKDAYS, currentDestinationValue } from "~/calendar/lib/composer-fields";

const fieldButton =
  "w-full rounded-md border border-border bg-os-field px-2.5 py-1.5 text-left inline-flex items-center justify-between gap-1 hover:bg-muted/40";

type ActionResult = { error?: string; classId?: string } | null;

export function LevelBadge({ level }: { level: OfferingLevel | null }) {
  if (!level) return null;
  return (
    <span
      className={cn(
        "shrink-0 rounded-md px-1.5 py-px text-[11px] font-semibold",
        level === "Grad"
          ? "bg-[var(--os-role-violet-fill)] text-[var(--os-role-violet-ink)]"
          : "bg-[var(--os-role-slate-fill)] text-[var(--os-role-slate-ink)]",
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

/** "COSC 52" for a timetable class, else the class's own name. */
export function classShortName(c: { title: string; subject?: string | null; courseNumber?: string | null }): string {
  return c.subject && c.courseNumber ? `${c.subject} ${normalizeCourseNumber(c.courseNumber)}` : c.title;
}

/** "your Classes calendar" from a destination label like "a@x.edu · Classes calendar". */
export function calendarPhrase(label: string): string {
  if (label === "In DALI only") return "your DALI calendar";
  const name = label.split(" · ").pop()!.replace(/ calendar$/, "");
  return name === "Primary" ? "your primary calendar" : `your ${name} calendar`;
}

/** Runs `onDone` with the action's answer when a fetcher finishes without an error. */
function useOnDone(fetcher: { state: string; data?: unknown }, onDone: (data: ActionResult) => void) {
  const busy = useRef(false);
  useEffect(() => {
    if (fetcher.state !== "idle") {
      busy.current = true;
      return;
    }
    if (!busy.current) return;
    busy.current = false;
    const data = (fetcher.data ?? null) as ActionResult;
    if (!data?.error) onDone(data);
  }, [fetcher.state, fetcher.data]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function ClassChangeNotice({ c }: { c: MemberClassDTO }) {
  const refresh = useFetcher<{ error?: string } | null>();
  const keep = useFetcher<{ error?: string } | null>();
  useFetcherErrorToast(refresh);
  useFetcherErrorToast(keep);
  const [done, setDone] = useState<string | null>(null);
  const lastSummary = useRef(c.pendingChange?.summary ?? "");
  if (c.pendingChange) lastSummary.current = c.pendingChange.summary;
  useOnDone(refresh, () => setDone(updatedCopy(lastSummary.current)));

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
        <span className="font-bold">{updating ? "Updating your calendar." : "Dartmouth changed this class."}</span>{" "}
        {c.pendingChange.summary}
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

export function removeClassCopy(c: Pick<MemberClassDTO, "storage" | "destinationLabel" | "meetings">): string {
  if (c.storage !== "Google") return "Removes this class from your DALI calendar.";
  const events = c.meetings.some((m) => m.kind === "xhour") ? "class and X-hour events" : "class events";
  return `This deletes its ${events} from ${calendarPhrase(c.destinationLabel)} on Google. Notes or links you added to those events in Google are deleted too.`;
}

function XHourToggle({ c }: { c: MemberClassDTO }) {
  const fetcher = useFetcher<ActionResult>();
  const toast = useToast();
  useFetcherErrorToast(fetcher);
  const pending = pendingForm(fetcher);
  const on = pending ? pending.get("on") === "1" : c.meetings.some((m) => m.kind === "xhour");
  const asked = useRef(false);
  const submit = (next: boolean) => {
    asked.current = next;
    fetcher.submit({ intent: "class-xhour", classId: c.id, on: next ? "1" : "0" }, { method: "post" });
  };
  useOnDone(fetcher, () => {
    const turnedOn = asked.current;
    const where = c.storage === "Google" ? calendarPhrase(c.destinationLabel) : "your calendar";
    toast.success(
      turnedOn ? `Added the X-hour for ${classShortName(c)} to ${where}` : `Removed the X-hour for ${classShortName(c)} from ${where}`,
      { actions: [{ label: "Undo", onClick: () => submit(!turnedOn) }] },
    );
  });
  if (!c.xHour) return null;
  return (
    <div className="flex items-center gap-2 pt-0.5 text-[13px]">
      <Checkbox
        tone="os"
        checked={on}
        onChange={() => submit(!on)}
        aria-label={`Put the X-hour for ${c.title} on your calendar`}
      />
      <span className={cn("font-semibold", on ? "text-foreground" : "text-os-grey")}>X-hour</span>
      <span className={on ? "text-os-grey" : "text-os-muted"}>
        {meetingLine(c.xHour, c.xHour.location)}
        {!on && " · not on your calendar"}
      </span>
    </div>
  );
}

export function ManagedClassRow({
  c,
  highlighted,
  onEdit,
  onRemoved,
}: {
  c: MemberClassDTO;
  highlighted: boolean;
  onEdit: () => void;
  onRemoved: () => void;
}) {
  const removeFetcher = useFetcher<{ error?: string } | null>();
  useFetcherErrorToast(removeFetcher);
  const dialog = useDialog();
  if (pendingForm(removeFetcher)) return null;
  const main = c.meetings.filter((m) => m.kind === "main").map((m) => meetingLine(m));
  const details = [
    main.join(", "),
    c.location,
    c.sectionDates ? dateRange(c.sectionDates.startDate, c.sectionDates.endDate) : null,
    c.kept ? "Kept your version" : null,
  ].filter(Boolean);
  return (
    <li
      className={cn(
        "overflow-hidden rounded-os-card border bg-os-raised transition-colors",
        highlighted ? "border-os-accent-ink" : "border-os-container",
      )}
    >
      <div className="flex items-start gap-2.5 px-3 py-2.5">
        <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-os-accent-ink" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-semibold text-foreground">{c.title}</span>
            <LevelBadge level={c.level} />
            {c.sectionType && <span className="shrink-0 text-xs text-os-muted">{c.sectionType}</span>}
            {!c.offeringCrn && <span className="shrink-0 text-xs text-os-muted">Added by hand</span>}
          </div>
          <div className="truncate text-[13px] text-os-grey">{details.join(" · ")}</div>
          <XHourToggle c={c} />
        </div>
        <IconButton label={`Edit ${c.title}`} icon={Pencil} onClick={onEdit} />
        <IconButton
          label={`Remove ${c.title}`}
          icon={Trash2}
          tone="destructive"
          onClick={async () => {
            const ok = await dialog.confirm({
              title: `Remove ${classShortName(c)}?`,
              description: removeClassCopy(c),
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

const sessionLabel = (s: OfferingSession, periodCode: string | null) =>
  periodCode && getPeriod(periodCode) ? `Period ${periodCode}` : "Meets";

export function hitLocation(hit: CourseHitDTO): string {
  const main = hit.sessions.find((s) => !s.isXHour);
  return (main && sessionLocation(main)) || formatCourseLocation({ building: hit.building, room: hit.room });
}

export function hitSummary(hit: CourseHitDTO): string {
  const mains = hit.sessions
    .filter((s) => !s.isXHour)
    .sort((a, b) => b.days.length - a.days.length || Math.min(...a.days) - Math.min(...b.days));
  const x = hit.sessions.find((s) => s.isXHour);
  const when =
    mains.length > 0
      ? [...mains.map((m) => meetingLine(m, sessionLocation(m))), ...(x ? [`X-hour ${dayNames(x.days)}`] : [])].join(", ")
      : "Arranged with the instructor, no set time";
  const who = hit.instructors.find((p) => p.isPrimary) ?? hit.instructors[0];
  return [when, who ? who.name ?? who.netid : null].filter(Boolean).join(" · ");
}

const hitHasTimes = (c: CourseHitDTO) => c.sessions.length > 0 || Boolean(c.periodCode && getPeriod(c.periodCode));
const hitHasXHour = (c: CourseHitDTO) =>
  c.sessions.some((s) => s.isXHour) || (c.sessions.length === 0 && Boolean(c.periodCode && getPeriod(c.periodCode)?.xhour));

function hitFields(c: CourseHitDTO) {
  return {
    title: formatCourseTitle({ subject: c.subject, number: c.number, title: c.title }),
    location: hitLocation(c),
    offeringCrn: c.crn,
    courseSubject: c.subject,
    courseNumber: c.number,
    courseSection: c.section,
  };
}

function AddButton({
  hit,
  added,
  disabled,
  includeXHour,
  termId,
  destination,
  onAdded,
  onAddYourself,
}: {
  hit: CourseHitDTO;
  added: boolean;
  disabled: boolean;
  includeXHour: boolean;
  termId: string;
  destination: string;
  onAdded: (classId: string, includedXHour: boolean) => void;
  onAddYourself: () => void;
}) {
  const fetcher = useFetcher<ActionResult>();
  useFetcherErrorToast(fetcher);
  useOnDone(fetcher, (data) => {
    if (data?.classId) onAdded(data.classId, includeXHour && hitHasXHour(hit));
  });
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
      disabled={disabled}
      className={buttonClasses("ghost", "xs")}
      title={hitHasTimes(hit) ? "Add this class" : "Set its times, then add it"}
      onClick={() => {
        if (!hitHasTimes(hit)) return onAddYourself();
        fetcher.submit(
          {
            intent: "class-add",
            ...hitFields(hit),
            periodCode: hit.periodCode && getPeriod(hit.periodCode) ? hit.periodCode : "",
            includeXHour: includeXHour && hitHasXHour(hit) ? "1" : "",
            destination,
            termId,
          },
          { method: "post" },
        );
      }}
    >
      <Plus className="h-3.5 w-3.5" /> Add
    </button>
  );
}

function CourseDetails({
  hit,
  includeXHour,
  onToggleXHour,
}: {
  hit: CourseHitDTO;
  includeXHour: boolean;
  onToggleXHour: () => void;
}) {
  const rows = [...hit.sessions].sort((a, b) => Number(a.isXHour) - Number(b.isXHour));
  return (
    <div className="flex flex-col gap-2 px-2.5 pb-3 pr-[8.5rem]">
      <dl className="grid grid-cols-[4.5rem_1fr] items-center gap-x-2 gap-y-0.5 text-[13px]">
        {rows.map((s, i) => (
          <div key={i} className="contents">
            <dt className="text-xs font-semibold leading-5 text-os-muted">
              {s.isXHour ? (
                <Checkbox
                  tone="os"
                  checked={includeXHour}
                  onChange={onToggleXHour}
                  label="X-hour"
                  aria-label={`Add the X-hour for ${hit.subject} ${hit.number}.${hit.section}`}
                />
              ) : (
                sessionLabel(s, hit.periodCode)
              )}
            </dt>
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
      {(hit.description || hit.prerequisites) && (
        <div className="flex flex-col gap-1.5 rounded-os-item border border-os-container bg-os-raised px-3 py-2.5 text-[13px] leading-[19px] text-os-grey">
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

function CourseResult({
  hit,
  expanded,
  onToggle,
  add,
  includeXHour,
  onToggleXHour,
}: {
  hit: CourseHitDTO;
  expanded: boolean;
  onToggle: () => void;
  add: ReactNode;
  includeXHour: boolean;
  onToggleXHour: () => void;
}) {
  const code = `${hit.subject} ${hit.number}.${hit.section}`;
  const extras = [
    hit.enrollLimit != null ? `Limit ${hit.enrollLimit}` : null,
    hit.crosslist ? `Also ${hit.crosslist}` : null,
  ].filter(Boolean);
  return (
    <div className={cn("rounded-os-item", expanded && "bg-os-hover")}>
      <div className={cn("flex items-start gap-3 rounded-os-item px-2.5 py-2.5", !expanded && "hover:bg-os-hover")}>
        <button type="button" onClick={onToggle} className="flex min-w-0 flex-1 flex-col gap-1.5 text-left">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="shrink-0 text-sm font-bold text-foreground">{code}</span>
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
          {add}
          <IconButton
            label={expanded ? `Hide details for ${code}` : `Show details for ${code}`}
            icon={expanded ? ChevronUp : ChevronDown}
            onClick={onToggle}
          />
        </div>
      </div>
      {expanded && <CourseDetails hit={hit} includeXHour={includeXHour} onToggleXHour={onToggleXHour} />}
    </div>
  );
}

type FormPrefill = {
  classId: string | null;
  title: string;
  location: string;
  mode: string;
  includeXHour: boolean;
  customDays: number[];
  customStart: string;
  customEnd: string;
  destination: string;
  offering: { crn: string; subject: string; number: string; section: string } | null;
  hint: string;
};

const emptyPrefill = (destination: string): FormPrefill => ({
  classId: null,
  title: "",
  location: "",
  mode: "",
  includeXHour: true,
  customDays: [],
  customStart: "",
  customEnd: "",
  destination,
  offering: null,
  hint: "",
});

function prefillFromClass(c: MemberClassDTO): FormPrefill {
  const main = c.meetings.find((m) => m.kind === "main");
  return {
    classId: c.id,
    title: c.title,
    location: c.location ?? "",
    mode: c.periodCode && getPeriod(c.periodCode) ? c.periodCode : "custom",
    includeXHour: c.meetings.some((m) => m.kind === "xhour"),
    customDays: main?.days ?? [],
    customStart: main ? minToHHMM(main.startMin) : "",
    customEnd: main ? minToHHMM(main.endMin) : "",
    destination: currentDestinationValue(c),
    offering: c.offeringCrn
      ? { crn: c.offeringCrn, subject: c.subject ?? "", number: c.courseNumber ?? "", section: c.section ?? "" }
      : null,
    hint: "",
  };
}

function prefillFromHit(hit: CourseHitDTO, destination: string): FormPrefill {
  const f = hitFields(hit);
  return {
    ...emptyPrefill(destination),
    title: f.title,
    location: f.location,
    offering: { crn: hit.crn, subject: hit.subject, number: hit.number, section: hit.section },
    hint: hit.periodText || "Arranged with the instructor",
  };
}

const DAY_PLURAL = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
const hhmm = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return h * 60 + m;
};

function ClassForm({
  prefill,
  termId,
  classes,
  destinations,
  onCancel,
  onSaved,
}: {
  prefill: FormPrefill;
  termId: string;
  classes: MemberClassDTO[];
  destinations: LoaderData["classDestinations"];
  onCancel: () => void;
  onSaved: (classId: string | null, title: string, withXHour: boolean) => void;
}) {
  const fetcher = useFetcher<ActionResult>();
  const [title, setTitle] = useState(prefill.title);
  const [mode, setMode] = useState(prefill.mode);
  const [includeXHour, setIncludeXHour] = useState(prefill.includeXHour);
  const [customDays, setCustomDays] = useState(prefill.customDays);
  const [customStart, setCustomStart] = useState(prefill.customStart);
  const [customEnd, setCustomEnd] = useState(prefill.customEnd);
  const [location, setLocation] = useState(prefill.location);
  const [destination, setDestination] = useState(prefill.destination);
  useOnDone(fetcher, (data) =>
    onSaved(data?.classId ?? prefill.classId, title.trim(), Boolean(getPeriod(mode)?.xhour) && includeXHour),
  );

  const editing = prefill.classId !== null;
  const isPeriod = mode !== "" && mode !== "custom";
  const period = isPeriod ? getPeriod(mode) : undefined;
  const customReady = mode === "custom" && customDays.length > 0 && customStart !== "" && customEnd !== "";
  const canSubmit = title.trim() !== "" && destination !== "" && (isPeriod || customReady);
  const submitting = fetcher.state !== "idle";

  const prospective = isPeriod
    ? periodMeetings(mode, includeXHour)
    : customReady
      ? [{ days: customDays, startMin: hhmm(customStart), endMin: hhmm(customEnd) }]
      : [];
  const clash = (p: { days: number[]; startMin: number; endMin: number }, m: { days: number[]; startMin: number; endMin: number }) =>
    p.days.some((d) => m.days.includes(d)) && p.startMin < m.endMin && m.startMin < p.endMin;
  const overlapClass = classes.find((c) => c.id !== prefill.classId && c.meetings.some((m) => prospective.some((p) => clash(p, m))));
  const overlapText = overlapClass
    ? [
        ...new Set(
          prospective.flatMap((p) => p.days.filter((d) => overlapClass.meetings.some((m) => m.days.includes(d) && clash(p, m)))),
        ),
      ]
        .sort((a, b) => a - b)
        .map((d) => DAY_PLURAL[d])
        .join(" and ")
        .replace(/ and (?=.* and )/g, ", ")
    : "";

  const periodOptions = [
    { value: "", label: "Choose a class period…" },
    ...DARTMOUTH_PERIODS.map((p) => ({ value: p.code, label: periodSummary(p) })),
    { value: "custom", label: "Custom day & time…" },
  ];

  return (
    <fetcher.Form method="post" className="flex flex-col gap-3 rounded-os-card border border-os-container bg-os-raised p-3.5">
      <input type="hidden" name="intent" value={editing ? "class-update" : "class-add"} />
      {editing && <input type="hidden" name="classId" value={prefill.classId!} />}
      <input type="hidden" name="periodCode" value={isPeriod ? mode : ""} />
      <input type="hidden" name="includeXHour" value={isPeriod && includeXHour && period?.xhour ? "1" : ""} />
      <input type="hidden" name="customDays" value={mode === "custom" ? customDays.join(",") : ""} />
      <input type="hidden" name="customStart" value={mode === "custom" ? customStart : ""} />
      <input type="hidden" name="customEnd" value={mode === "custom" ? customEnd : ""} />
      <input type="hidden" name="destination" value={destination} />
      <input type="hidden" name="termId" value={termId} />
      <input type="hidden" name="offeringCrn" value={prefill.offering?.crn ?? ""} />
      <input type="hidden" name="courseSubject" value={prefill.offering?.subject ?? ""} />
      <input type="hidden" name="courseNumber" value={prefill.offering?.number ?? ""} />
      <input type="hidden" name="courseSection" value={prefill.offering?.section ?? ""} />

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-bold text-foreground">{editing ? `Edit ${prefill.title}` : "Add a class yourself"}</p>
        {!editing && !prefill.offering && (
          <p className="text-xs text-os-muted">For classes Dartmouth doesn't list, like an independent study</p>
        )}
      </div>

      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted-foreground">Name</span>
        <TextInput
          name="title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. COSC 99 Independent Study"
        />
      </label>

      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
          <span className="text-muted-foreground">When</span>
          <Select value={mode} onChange={setMode} options={periodOptions} buttonClassName={fieldButton} />
        </label>
        <label className="flex flex-col gap-1 text-sm sm:w-56">
          <span className="text-muted-foreground">Where (optional)</span>
          <TextInput name="location" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Kemeny 008" />
        </label>
      </div>

      {prefill.hint && mode === "" && (
        <p className="text-xs text-os-amber">
          Dartmouth lists this as “{prefill.hint}”. Pick a matching period, or choose a custom day and time.
        </p>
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
                  aria-pressed={on}
                  onClick={() => setCustomDays((prev) => (on ? prev.filter((x) => x !== d.n) : [...prev, d.n]))}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-xs",
                    on ? "border-transparent bg-os-accent text-os-on-accent" : "border-border text-muted-foreground",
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

      {period?.xhour && (
        <Checkbox
          tone="os"
          checked={includeXHour}
          onChange={() => setIncludeXHour((v) => !v)}
          label={
            <span className="text-[13px]">
              <span className="font-semibold">X-hour</span> <span className="text-os-grey">{meetingLine(period.xhour)}</span>
            </span>
          }
        />
      )}

      {editing && destinations.length > 1 && (
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground">Calendar</span>
          <Select
            value={destination}
            onChange={setDestination}
            options={destinations.map((d) => ({ value: destinationValue(d), label: d.label }))}
            buttonClassName={fieldButton}
          />
        </label>
      )}

      {overlapClass && (
        <p className="text-[13px] text-os-amber">
          This overlaps {overlapClass.title}
          {overlapText ? ` on ${overlapText}` : ""}.
        </p>
      )}

      {fetcher.data?.error && <p className="text-xs text-destructive">{fetcher.data.error}</p>}

      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={!canSubmit || submitting}>
          {editing ? "Save class" : "Add class"}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </fetcher.Form>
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
      <div className="flex items-center gap-3.5 rounded-os-item border border-os-container bg-os-raised p-4">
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

function AddYourselfLink({ onClick }: { onClick: () => void }) {
  return (
    <p className="text-[13px] text-os-muted">
      Not in the timetable?{" "}
      <button type="button" onClick={onClick} className="font-semibold text-os-accent-ink">
        Add it yourself
      </button>
    </p>
  );
}

export function ClassesManagerBody({ data }: { data: LoaderData }) {
  const toast = useToast();
  const undoFetcher = useFetcher<ActionResult>();
  useFetcherErrorToast(undoFetcher);
  const [selectedTermId, setSelectedTermId] = useState(data.classTerm?.id ?? "");
  const [destination, setDestination] = useState(() => {
    const first = data.classDestinations[0];
    return first ? destinationValue(first) : "";
  });
  const [form, setForm] = useState<FormPrefill | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const courseFetcher = useFetcher<{ courses: CourseHitDTO[] }>();
  const [courseQuery, setCourseQuery] = useState("");
  const [showResults, setShowResults] = useState(false);
  const [expandedCrn, setExpandedCrn] = useState<string | null>(null);
  const [xHourOff, setXHourOff] = useState<Set<string>>(() => new Set());

  const trimmedQuery = courseQuery.trim();
  useEffect(() => {
    if (!selectedTermId || trimmedQuery.length < 2) return;
    const t = setTimeout(() => {
      const params = new URLSearchParams({ termId: selectedTermId, q: trimmedQuery });
      courseFetcher.load(`/api/timetable/courses?${params.toString()}`);
    }, 220);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trimmedQuery, selectedTermId]);

  useEffect(() => {
    if (!highlightId) return;
    const t = setTimeout(() => setHighlightId(null), 4000);
    return () => clearTimeout(t);
  }, [highlightId]);

  if (!data.classTerm) {
    return <p className="text-sm text-muted-foreground">There's no active term to add classes to yet.</p>;
  }

  const courseHits = courseFetcher.data?.courses ?? [];
  const searching = courseFetcher.state !== "idle";
  const termClasses = data.memberClasses.filter((c) => c.termId === selectedTermId);
  const addedCrns = new Set(termClasses.filter((c) => c.offeringCrn).map((c) => c.offeringCrn));
  const termCode = data.classTerms.find((t) => t.id === selectedTermId)?.code ?? data.classTerm.code;
  const optedOut = data.notTakingClassTermIds?.includes(selectedTermId) ?? false;
  const canAdd = data.classDestinations.length > 0;
  const destLabel = data.classDestinations.find((d) => destinationValue(d) === destination)?.label ?? "";

  const announceAdded = (classId: string, name: string, withXHour: boolean) => {
    setHighlightId(classId);
    toast.success(`Added ${name}${withXHour ? " and its X-hour" : ""} to ${calendarPhrase(destLabel)}`, {
      actions: [{ label: "Undo", onClick: () => undoFetcher.submit({ intent: "class-remove", classId }, { method: "post" }) }],
    });
  };
  const openAddYourself = (prefill?: FormPrefill) => {
    setShowResults(false);
    setForm(prefill ?? emptyPrefill(destination));
  };

  const termPicker = data.classTerms.length > 1 && (
    <div className="w-24 shrink-0">
      <Select
        value={selectedTermId}
        onChange={setSelectedTermId}
        options={data.classTerms.map((t) => ({ value: t.id, label: t.code }))}
        ariaLabel="Term"
        buttonClassName={fieldButton}
      />
    </div>
  );

  if (termClasses.length === 0 && optedOut && !form) {
    return (
      <div className="flex flex-col gap-3">
        {termPicker}
        <NotTakingClasses termId={selectedTermId} termCode={termCode} optedOut />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <HuntSpot spot="calendar-classes" recheck={data.memberClasses.length} className="self-start" />
      <div className="flex flex-col gap-2">
        <div className="relative flex items-center gap-2">
          <SearchInput
            value={courseQuery}
            onChange={(e) => {
              setCourseQuery(e.target.value);
              setShowResults(true);
            }}
            onFocus={() => setShowResults(true)}
            disabled={!canAdd}
            placeholder="Add a class: search the timetable, e.g. COSC 52"
            containerClassName="min-w-0 flex-1"
          />
          {termPicker}
          {showResults && trimmedQuery.length >= 2 && (
            <div className={`absolute left-0 right-0 top-full ${Z.popover} mt-1 flex max-h-[28rem] flex-col overflow-y-auto rounded-[10px] border border-os-container bg-os-raised p-1 shadow-lg`}>
              {courseHits.length > 0 ? (
                <>
                  <div className="flex items-center justify-between px-2.5 pb-2 pt-1.5 text-xs text-os-muted">
                    <span>
                      {courseHits.length} {courseHits.length === 1 ? "section" : "sections"} in {termCode}
                    </span>
                    <span>From Dartmouth's timetable</span>
                  </div>
                  {courseHits.map((c) => {
                    const expanded = expandedCrn === c.crn;
                    const includeX = !xHourOff.has(c.crn);
                    return (
                      <CourseResult
                        key={c.crn}
                        hit={c}
                        expanded={expanded}
                        onToggle={() => setExpandedCrn(expanded ? null : c.crn)}
                        includeXHour={includeX}
                        onToggleXHour={() =>
                          setXHourOff((prev) => {
                            const next = new Set(prev);
                            if (next.has(c.crn)) next.delete(c.crn);
                            else next.add(c.crn);
                            return next;
                          })
                        }
                        add={
                          <AddButton
                            hit={c}
                            added={addedCrns.has(c.crn)}
                            disabled={!destination}
                            includeXHour={includeX}
                            termId={selectedTermId}
                            destination={destination}
                            onAdded={(classId, withX) =>
                              announceAdded(classId, `${c.subject} ${normalizeCourseNumber(c.number)}`, withX)
                            }
                            onAddYourself={() => openAddYourself(prefillFromHit(c, destination))}
                          />
                        }
                      />
                    );
                  })}
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-os-container px-2.5 py-2.5">
                    <AddYourselfLink onClick={() => openAddYourself()} />
                    {courseHits.some(hitHasXHour) && (
                      <span className="text-xs text-os-muted">X-hours are added unless you untick them</span>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex flex-col gap-1 px-2.5 py-2">
                  <p className="text-xs text-muted-foreground">{searching ? "Searching…" : "No matches in the timetable."}</p>
                  {!searching && <AddYourselfLink onClick={() => openAddYourself()} />}
                </div>
              )}
            </div>
          )}
        </div>

        {canAdd ? (
          <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-os-muted">
            <span>Classes go to</span>
            <div className="min-w-0">
              <Select
                value={destination}
                onChange={setDestination}
                options={data.classDestinations.map((d) => ({ value: destinationValue(d), label: d.label }))}
                ariaLabel="Calendar classes go to"
                buttonClassName="inline-flex items-center gap-1 font-semibold text-os-accent-ink hover:underline"
              />
            </div>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Connect a Google calendar you can write to to add classes.</p>
        )}
      </div>

      {termClasses.length > 0 && (
        <div className="flex flex-col gap-2 pt-2">
          <p className="text-[13px] font-bold text-foreground">Your {termCode} classes</p>
          <ul className="flex flex-col gap-1.5">
            {termClasses.map((c) =>
              form?.classId === c.id ? (
                <li key={c.id}>
                  <ClassForm
                    prefill={form}
                    termId={selectedTermId}
                    classes={termClasses}
                    destinations={data.classDestinations}
                    onCancel={() => setForm(null)}
                    onSaved={() => setForm(null)}
                  />
                </li>
              ) : (
                <ManagedClassRow
                  key={c.id}
                  c={c}
                  highlighted={highlightId === c.id}
                  onEdit={() => setForm(prefillFromClass(c))}
                  onRemoved={() => {
                    if (form?.classId === c.id) setForm(null);
                  }}
                />
              ),
            )}
          </ul>
        </div>
      )}

      {form && form.classId === null ? (
        <ClassForm
          prefill={form}
          termId={selectedTermId}
          classes={termClasses}
          destinations={data.classDestinations}
          onCancel={() => setForm(null)}
          onSaved={(classId, title, withXHour) => {
            setForm(null);
            if (classId) announceAdded(classId, title, withXHour);
          }}
        />
      ) : (
        canAdd && !form && <AddYourselfLink onClick={() => openAddYourself()} />
      )}

      {!form && termClasses.length === 0 && <NotTakingClasses termId={selectedTermId} termCode={termCode} optedOut={false} />}
    </div>
  );
}
