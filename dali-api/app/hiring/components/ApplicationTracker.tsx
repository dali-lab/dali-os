import { useState, useEffect, useCallback } from "react";
import { Pill, type PillTone } from "~/components/ui/Pill";
import { Link } from "react-router";
import type { DomainApplicationStatus } from "~/types";
import { InterviewSlotPicker } from "~/hiring/components/InterviewSlotPicker";
import { formatInterviewDate, formatInterviewTimeRangeDual } from "~/hiring/lib/interview-time";
import { APPLICATION_TZ, formatInTimeZone, formatInstantWithZoneLabel } from "~/lib/timezone";
import { APPLICATIONS_FROM_EMAIL } from "~/lib/app-env";
import { Button, buttonClasses } from "~/components/ui/Button";
import { Checkbox } from "~/components/ui/Checkbox";
import { useDialog } from "~/components/ui/dialog";
import { useInterviewSlots } from "~/hiring/components/useInterviewSlots";
import { InterviewSlotsNotice } from "~/hiring/components/InterviewSlotsNotice";
import { useToast } from "~/components/ui/toast";

// The applicant's per-domain tracker: a card per domain application with its
// stage pill and the view for that stage (review, interview booking and
// rescheduling, decision). Shared by the student tracker (/portal/hiring) and
// the member portals (/fellowship, /core/apply). Data comes from
// loadApplicationTracker in ~/hiring/lib/application-tracker.server.

// ─── Types ───────────────────────────────────────────────────────────────────

export interface DomainAppData {
  id: string;
  domainName: string;
  domainId: string;
  inferredStatus: DomainApplicationStatus;
  /** This domain's application window has closed. Undefined where the caller doesn't track it. */
  closed?: boolean;
  /** Effective close (own override or the cycle's), ISO. */
  closeDate?: string | null;
  submittedAt?: string | null;
  feedbackRequest?: { requestedAt: string; answeredAt: string | null } | null;
  interview: { id: string; startTime: string; endTime: string; status: string; rescheduleBy: string; cancelBy: string; room?: { name: string } | null; zoomJoinUrl?: string | null; videoUrl?: string | null } | null;
}

interface TimeSlot {
  id: string;
  date: string;
  time: string;
  isoStart: string;
  isoEnd: string;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function apiSlotToTimeSlot(
  slot: { startTime: string; endTime: string },
  index: number,
  viewerTz: string,
): TimeSlot {
  return {
    id: `slot-${index}`,
    date: formatInterviewDate(slot.startTime),
    time: formatInterviewTimeRangeDual(slot.startTime, slot.endTime, viewerTz),
    isoStart: slot.startTime,
    isoEnd: slot.endTime,
  };
}

function groupSlotsByDate(slots: TimeSlot[]): { date: string; slots: TimeSlot[] }[] {
  const map = new Map<string, TimeSlot[]>();
  for (const s of slots) {
    const group = map.get(s.date) ?? [];
    group.push(s);
    map.set(s.date, group);
  }
  return Array.from(map.entries()).map(([date, slots]) => ({ date, slots }));
}

function formatInterviewLocation(room?: { name: string } | null): string {
  return room ? `${room.name}, DALI Lab` : "Online";
}

// "Nov 13" — the per-domain close date shown next to "Not submitted". Pinned
// to APPLICATION_TZ (not the viewer's zone) since a close date is a calendar
// day in the lab's own timezone, same as the apply page's per-domain pills.
function formatShortDate(iso: string): string {
  return formatInTimeZone(iso, APPLICATION_TZ, { month: "short", day: "numeric" });
}

export function formatDeadline(iso: string, timeZone: string): string {
  // In the applicant's own zone (viewerTimeZone resolves to ET when unset), with
  // time + zone abbreviation. Date-only in a hardcoded ET showed the wrong day
  // for applicants far from ET (11:59 PM ET is the next calendar day in Tokyo).
  return formatInstantWithZoneLabel(iso, timeZone);
}

function formatRemaining(iso: string): { label: string; tone: "urgent" | "warn" | "ok" } | null {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return null;
  if (ms > 7 * 86_400_000) return null;
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor(ms / 3_600_000);
  if (days >= 2) return { label: `${days} days remaining`, tone: "ok" };
  if (hours >= 24) return { label: "1 day remaining", tone: "warn" };
  if (hours >= 1) return { label: `Closes in ${hours} hour${hours === 1 ? "" : "s"}`, tone: "urgent" };
  const mins = Math.max(1, Math.floor(ms / 60_000));
  return { label: `Closes in ${mins} minute${mins === 1 ? "" : "s"}`, tone: "urgent" };
}

// The countdown/extension state renders after hydration (it reads Date.now());
// the deadline label is formatted in the applicant's timezone (viewerTimeZone).
export function DeadlineLine({
  closeDate,
  originalCloseDate,
  timeZone,
}: {
  closeDate: string;
  originalCloseDate?: string | null;
  timeZone: string;
}) {
  const [label, setLabel] = useState<string>("");
  const [originalLabel, setOriginalLabel] = useState<string>("");
  const [remaining, setRemaining] = useState<{ label: string; tone: "urgent" | "warn" | "ok" } | null>(null);
  // True whenever an extension is configured and the new close hasn't
  // passed — covers both the pre-original-close window (so applicants don't
  // see the deadline jump silently) and the post-original-close window.
  // Only true on the client to avoid SSR/CSR mismatch on the strikethrough.
  const [showExtension, setShowExtension] = useState(false);
  useEffect(() => {
    setLabel(formatDeadline(closeDate, timeZone));
    setOriginalLabel(originalCloseDate ? formatDeadline(originalCloseDate, timeZone) : "");
    const tick = () => {
      setRemaining(formatRemaining(closeDate));
      if (originalCloseDate) {
        const orig = new Date(originalCloseDate).getTime();
        const close = new Date(closeDate).getTime();
        const now = Date.now();
        setShowExtension(orig < close && now < close);
      } else {
        setShowExtension(false);
      }
    };
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, [closeDate, originalCloseDate, timeZone]);
  if (!label) return null;
  const toneStyles: Record<"urgent" | "warn" | "ok", string> = {
    urgent: "text-destructive",
    warn: "text-os-amber",
    ok: "text-muted-foreground",
  };
  return (
    <div className={`text-sm mt-2 flex items-center gap-2 flex-wrap ${remaining ? toneStyles[remaining.tone] : "text-muted-foreground"}`}>
      <span>
        Applications close on{" "}
        {showExtension && originalLabel ? (
          <>
            <span className="line-through text-muted-foreground/70 mr-1">{originalLabel}</span>
            <span className="font-semibold">{label}</span>
          </>
        ) : (
          label
        )}
      </span>
      {showExtension && <Pill outline dot="warning">Deadline extended</Pill>}
      {remaining && (
        <Pill outline
          dot={
            remaining.tone === "urgent" ? "danger" : remaining.tone === "warn" ? "warning" : "accent"
          }
        >
          {remaining.label}
        </Pill>
      )}
    </div>
  );
}

// ─── Shared UI ───────────────────────────────────────────────────────────────

const cardBg = "bg-os-card";

function StatusBadge({ label, variant }: { label: string; variant: "blue" | "green" | "yellow" | "red" | "gray" }) {
  const dots: Record<typeof variant, PillTone> = {
    blue: "accent",
    green: "success",
    yellow: "warning",
    red: "danger",
    gray: "neutral",
  };
  return <Pill outline dot={dots[variant]}>{label}</Pill>;
}

function PulsingDot({ color }: { color: string }) {
  return <span className={`w-2 h-2 rounded-full ${color} animate-pulse`} />;
}

export function StageIndicator({
  stage,
  hasInterviews,
}: {
  stage: DomainApplicationStatus | "ApplicationsClosed";
  hasInterviews: boolean;
}) {
  const steps: { label: string; keys: (DomainApplicationStatus | "ApplicationsClosed")[] }[] = [
    { label: "Applied", keys: ["ApplicationOpen"] },
    { label: "Review", keys: ["Pending"] },
    ...(hasInterviews
      ? [{ label: "Interview", keys: ["InvitedToInterview", "InterviewScheduled", "PostInterviewPending", "Withdrawn"] as DomainApplicationStatus[] }]
      : []),
    { label: "Decision", keys: ["Accepted", "Rejected", "Waitlisted"] },
  ];

  const currentStep = steps.find(s => s.keys.includes(stage));
  if (!currentStep) return null;

  return (
    <div className="px-2.5 py-1 rounded-full text-xs font-medium bg-os-accent text-white">
      {currentStep.label}
    </div>
  );
}

// ─── Stage Views ─────────────────────────────────────────────────────────────

export function ApplicationOpenView({ cycleName, applyHref }: { cycleName: string; applyHref: string }) {
  return (
    <div className="max-w-2xl mx-auto text-center py-16">
      <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-os-green/15 flex items-center justify-center">
        <svg className="w-8 h-8 text-os-accent" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      </div>
      <h2 className="font-heading text-2xl font-bold text-foreground mb-3">Applications Are Open</h2>
      <p className="text-muted-foreground mb-8 leading-relaxed">
        The {cycleName} application cycle is now accepting applications. Start yours to join the DALI Lab!
      </p>
      <Link to={applyHref} className="px-8 py-3 rounded-full bg-os-accent text-os-bg font-semibold font-heading tracking-wider hover:bg-os-accent-hover transition shadow-lg hover:shadow-xl">
        Start Application
      </Link>
    </div>
  );
}

export function ApplicationDraftView({ cycleName, applyHref }: { cycleName: string; applyHref: string }) {
  return (
    <div className="max-w-2xl mx-auto text-center py-16">
      <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-os-green/15 flex items-center justify-center">
        <svg className="w-8 h-8 text-os-accent" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      </div>
      <h2 className="font-heading text-2xl font-bold text-foreground mb-3">Application In Progress</h2>
      <p className="text-muted-foreground mb-8 leading-relaxed">
        You have a draft application for {cycleName}. Complete and submit it to be considered!
      </p>
      <Link to={applyHref} className="px-8 py-3 rounded-full bg-os-accent text-os-bg font-semibold font-heading tracking-wider hover:bg-os-accent-hover transition shadow-lg hover:shadow-xl">
        Continue Application
      </Link>
    </div>
  );
}

// A domain the applicant selected but never submitted — either it's still
// open (an Edit link back to the apply page) or its own window closed before
// they submitted (no link; it's not coming back).
export function NotSubmittedView({
  applyHref,
  closed,
  closeDate,
}: {
  applyHref: string;
  closed: boolean;
  closeDate?: string | null;
}) {
  const closeLabel = closeDate ? formatShortDate(closeDate) : null;
  return (
    <div className="max-w-2xl mx-auto py-12 text-center">
      <h2 className="font-heading text-2xl font-bold text-foreground mb-3">
        {closed ? "Not Submitted" : "Not Submitted Yet"}
      </h2>
      <p className="text-muted-foreground leading-relaxed mb-6">
        {closed
          ? `This domain's window closed${closeLabel ? ` ${closeLabel}` : ""}. It wasn't submitted.`
          : `You haven't submitted for this domain yet${closeLabel ? `. It closes ${closeLabel}` : ""}.`}
      </p>
      {!closed && (
        <Link
          to={applyHref}
          className="px-8 py-3 rounded-full bg-os-accent text-os-bg font-semibold font-heading tracking-wider hover:bg-os-accent-hover transition shadow-lg hover:shadow-xl"
        >
          Edit Application
        </Link>
      )}
    </div>
  );
}

export function WithdrawnView({ cycleName, submissionHref }: { cycleName: string; submissionHref?: string }) {
  return (
    <div className="max-w-2xl mx-auto py-12">
      <div className="text-center mb-6">
        <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-muted flex items-center justify-center">
          <svg className="w-8 h-8 text-muted-foreground/70" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </div>
        <h2 className="font-heading text-2xl font-bold text-foreground mb-3">Application Withdrawn</h2>
        <p className="text-muted-foreground leading-relaxed">
          You withdrew your application for {cycleName}. If you change your mind, contact the DALI team.
        </p>
        {submissionHref && (
          <div className="mt-4">
            <Link to={submissionHref} className="text-sm text-os-accent hover:underline">
              View your submission →
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

export function PendingView({ cycleName }: { cycleName: string }) {
  return (
    <div className="max-w-2xl mx-auto py-12">
      <div className="text-center mb-10">
        <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-os-amber/15 flex items-center justify-center">
          <svg className="w-8 h-8 text-os-amber" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>
        <h2 className="font-heading text-2xl font-bold text-foreground mb-3">Application Pending Review</h2>
        <p className="text-muted-foreground leading-relaxed">
          Your application is being reviewed by the DALI team. We'll update you here once a decision has been made.
        </p>
        <div className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-full border border-os-container text-sm text-os-grey">
          <PulsingDot color="bg-os-amber" />
          Pending
        </div>
      </div>
    </div>
  );
}

export function RejectedView({
  cycleName,
  domainApplicationId,
  feedbackRequest,
  viewerTimeZone,
}: {
  cycleName: string;
  domainApplicationId: string;
  feedbackRequest?: DomainAppData["feedbackRequest"];
  viewerTimeZone: string;
}) {
  const toast = useToast();
  const [requestedAt, setRequestedAt] = useState<string | null>(feedbackRequest?.requestedAt ?? null);
  const [submitting, setSubmitting] = useState(false);
  const answeredAt = feedbackRequest?.answeredAt ?? null;
  const formatDay = (iso: string) =>
    formatInTimeZone(iso, viewerTimeZone, { month: "short", day: "numeric", year: "numeric" });

  async function requestFeedback() {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/hiring/domain-applications/${domainApplicationId}/feedback-request`, {
        method: "POST",
        credentials: "include",
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body.error ?? "Couldn't request feedback. Try again.");
        return;
      }
      setRequestedAt(body.requestedAt);
      toast.success("Feedback requested");
    } catch {
      toast.error("Couldn't request feedback. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto py-12">
      <div className="text-center mb-10">
        <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-muted flex items-center justify-center">
          <svg className="w-8 h-8 text-muted-foreground/70" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 12H4" />
          </svg>
        </div>
        <h2 className="font-heading text-2xl font-bold text-foreground mb-3">Thank you for applying</h2>
        <p className="text-muted-foreground leading-relaxed max-w-lg mx-auto">
          Unfortunately, we are unable to move your application forward for {cycleName}. The applicant pool was extremely competitive this cycle.
        </p>
      </div>

      <div className={`px-6 py-5 rounded-os-card ${cardBg}`}>
        <h3 className="font-heading text-sm font-bold text-foreground uppercase tracking-wider mb-2">
          Want to know more?
        </h3>
        <p className="text-sm text-muted-foreground mb-4">
          You can request feedback on your application for this role. A member of the DALI team will reply by email.
        </p>
        {answeredAt ? (
          <p className="flex items-center gap-2 text-sm text-os-green font-medium">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            Answered on {formatDay(answeredAt)}. Check your email for the reply.
          </p>
        ) : requestedAt ? (
          <p className="flex items-center gap-2 text-sm text-os-green font-medium">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            Feedback requested on {formatDay(requestedAt)}
          </p>
        ) : (
          <Button variant="secondary" onClick={requestFeedback} disabled={submitting}>
            {submitting ? "Requesting…" : "Request feedback"}
          </Button>
        )}
      </div>
    </div>
  );
}

export function InvitedToInterviewView({
  domainApp,
  cycleId,
  cycleName,
  viewerTimeZone,
  onBooked,
}: {
  domainApp: DomainAppData;
  cycleId: string;
  cycleName: string;
  viewerTimeZone: string;
  onBooked: () => void;
}) {
  const available = useInterviewSlots(cycleId, domainApp.domainId);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [booking, setBooking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const slots = available.slots.map((s, i) => apiSlotToTimeSlot(s, i, viewerTimeZone));
  const grouped = groupSlotsByDate(slots);
  const slot = slots.find(s => s.id === selectedSlot);

  async function handleConfirm() {
    if (!slot) return;
    setBooking(true);
    setError(null);
    try {
      const res = await fetch(`/api/hiring/domain-applications/${domainApp.id}/schedule-interview`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startTime: slot.isoStart }),
      });
      if (res.ok) {
        onBooked();
      } else {
        const body = await res.json().catch(() => ({}));
        setError(body.error ?? "That time couldn't be booked. Pick another time.");
        setSelectedSlot(null);
        await available.reload();
      }
    } catch {
      setError("That time couldn't be booked. Check your connection and try again.");
    } finally {
      setBooking(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto py-12">
      <div className="text-center mb-10">
        <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-os-green/15 flex items-center justify-center">
          <svg className="w-8 h-8 text-os-green" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
        </div>
        <h2 className="font-heading text-2xl font-bold text-foreground mb-3">You're invited to interview</h2>
        <p className="text-muted-foreground leading-relaxed">
          The DALI team would like to interview you for <span className="font-medium text-foreground">{domainApp.domainName}</span>. Pick a time below.
        </p>
      </div>

      {error && (
        <div className="mb-6 bg-destructive/10 border border-destructive/35 rounded-lg p-4 text-sm text-destructive">
          {error}
        </div>
      )}

      {available.status !== "ready" || slots.length === 0 ? (
        <InterviewSlotsNotice
          status={available.status === "ready" ? "empty" : available.status}
          emptyMessage="No interview times are open yet. The DALI team is still setting them up, so check back soon."
          onRetry={() => void available.reload()}
        />
      ) : (
        <>
          <div className="mb-8">
            <InterviewSlotPicker
              groups={grouped}
              variant="selectable"
              selectedSlotId={selectedSlot}
              onSelect={(s) => setSelectedSlot(s.id)}
            />
          </div>

          <Button
            variant="primary"
            size="md"
            onClick={handleConfirm}
            disabled={!selectedSlot || booking}
          >
            {booking ? "Booking…" : "Confirm time"}
          </Button>
        </>
      )}

      {available.mode === "in-person" && (
        <p className="text-sm text-muted-foreground mt-6">
          Can't attend in person?{" "}
          <a href={`mailto:${APPLICATIONS_FROM_EMAIL}`} className="underline text-foreground hover:text-os-accent">
            Email {APPLICATIONS_FROM_EMAIL}
          </a>{" "}
          to ask for an online interview.
        </p>
      )}
      {available.mode === "online" && (
        <p className="text-sm text-muted-foreground mt-6">
          This interview is online. You'll get a meeting link once you book.
        </p>
      )}
    </div>
  );
}

export function InterviewScheduledView({
  domainApp,
  cycleId,
  cycleName,
  viewerTimeZone,
  onCancelled,
  onRescheduled,
}: {
  domainApp: DomainAppData;
  cycleId: string;
  cycleName: string;
  slotDurationMinutes?: number;
  viewerTimeZone: string;
  onCancelled: () => void;
  onRescheduled: () => void;
}) {
  const interview = domainApp.interview!;
  const slot = apiSlotToTimeSlot(interview, 0, viewerTimeZone);
  const [rescheduling, setRescheduling] = useState(false);
  const rescheduleAvailable = useInterviewSlots(cycleId, domainApp.domainId, rescheduling);
  const rescheduleSlots = rescheduleAvailable.slots
    .map((s, i) => apiSlotToTimeSlot(s, i, viewerTimeZone))
    .filter((s) => s.isoStart !== slot.isoStart);
  const [selectedRescheduleSlotId, setSelectedRescheduleSlotId] = useState<string | null>(null);
  const [confirmingReschedule, setConfirmingReschedule] = useState(false);
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const dialog = useDialog();
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(new Date()), []);
  const started = now !== null && new Date(interview.startTime) <= now;
  const canReschedule = now !== null && new Date(interview.rescheduleBy) > now;
  const canCancel = now !== null && new Date(interview.cancelBy) > now;

  async function handleCancel() {
    setCancelling(true);
    try {
      await dialog.confirm({
        title: `Cancel and withdraw from ${domainApp.domainName}?`,
        description:
          `Cancelling your interview withdraws you from ${domainApp.domainName}. You won't be considered for it and you can't book another interview. To keep your place, reschedule instead.`,
        confirmLabel: "Cancel and withdraw",
        cancelLabel: "Go back",
        tone: "destructive",
        onConfirm: async () => {
          const res = await fetch("/api/hiring/my-interview/cancel", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ domainApplicationId: domainApp.id }),
          });
          if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            return body.error ?? "Your interview couldn't be cancelled. Try again.";
          }
          onCancelled();
        },
      });
    } finally {
      setCancelling(false);
    }
  }

  function exitRescheduling() {
    setRescheduling(false);
    setSelectedRescheduleSlotId(null);
    setRescheduleError(null);
  }

  async function handleConfirmReschedule() {
    const newSlot = rescheduleSlots.find(s => s.id === selectedRescheduleSlotId);
    if (!newSlot) return;
    setConfirmingReschedule(true);
    setRescheduleError(null);
    try {
      const res = await fetch("/api/hiring/my-interview/reschedule", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domainApplicationId: domainApp.id, newStart: newSlot.isoStart }),
      });
      if (res.ok) {
        setSelectedRescheduleSlotId(null);
        setRescheduling(false);
        onRescheduled();
      } else {
        const body = await res.json().catch(() => ({}));
        setRescheduleError(body.error ?? "That time couldn't be booked. Pick another time.");
        setSelectedRescheduleSlotId(null);
        await rescheduleAvailable.reload();
      }
    } catch {
      setRescheduleError("Your interview couldn't be moved. Check your connection and try again.");
    } finally {
      setConfirmingReschedule(false);
    }
  }

  if (rescheduling) {
    const grouped = groupSlotsByDate(rescheduleSlots);
    return (
      <div className="max-w-2xl mx-auto py-12">
        <h2 className="font-heading text-xl font-bold text-foreground mb-2">Reschedule interview</h2>
        <p className="text-sm text-muted-foreground mb-6">
          Currently scheduled: <strong>{slot.date}, {slot.time}</strong> ({formatInterviewLocation(interview.room)}). Choose a new time.
        </p>

        {rescheduleError && (
          <div className="mb-6 bg-destructive/10 border border-destructive/35 rounded-lg p-4 text-sm text-destructive">
            {rescheduleError}
          </div>
        )}

        {rescheduleAvailable.status !== "ready" || rescheduleSlots.length === 0 ? (
          <InterviewSlotsNotice
            status={rescheduleAvailable.status === "ready" ? "empty" : rescheduleAvailable.status}
            emptyMessage="No other interview times are open right now. Check back later."
            onRetry={() => void rescheduleAvailable.reload()}
          />
        ) : (
          <>
            <div className="mb-8">
              <InterviewSlotPicker
                groups={grouped}
                variant="selectable"
                selectedSlotId={selectedRescheduleSlotId}
                onSelect={(s) => setSelectedRescheduleSlotId(s.id)}
              />
            </div>

            <Button
              variant="primary"
              size="md"
              onClick={handleConfirmReschedule}
              disabled={!selectedRescheduleSlotId || confirmingReschedule}
              className="mr-3"
            >
              {confirmingReschedule ? "Rescheduling…" : "Confirm new time"}
            </Button>
          </>
        )}
        <Button variant="ghost" size="md" onClick={exitRescheduling}>
          Keep current time
        </Button>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto py-12">
      <div className="text-center mb-10">
        <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-os-green/15 flex items-center justify-center">
          <svg className="w-8 h-8 text-os-green" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <h2 className="font-heading text-2xl font-bold text-foreground mb-3">Interview confirmed</h2>
        <p className="text-muted-foreground leading-relaxed">
          You're all set for your <span className="font-medium text-foreground">{domainApp.domainName}</span> interview.
        </p>
      </div>

      <div className={`px-6 py-6 rounded-os-card ${cardBg} mb-6`}>
        <div className="flex items-start justify-between mb-4">
          <div>
            <span className="text-xs text-muted-foreground uppercase tracking-wider font-medium">Date and time</span>
            <p className="text-lg font-bold text-foreground mt-1">{slot.date}</p>
            <p className="text-sm text-foreground">{slot.time}</p>
          </div>
          <StatusBadge label="Scheduled" variant="green" />
        </div>
        <div className="pt-4 border-t border-border/60">
          <span className="text-xs text-muted-foreground uppercase tracking-wider font-medium">Location</span>
          <p className="text-sm text-foreground mt-1">{formatInterviewLocation(interview.room)}</p>
        </div>
        {!interview.room && (interview.videoUrl || interview.zoomJoinUrl) && (
          <div className="pt-4 border-t border-border/60">
            <span className="text-xs text-muted-foreground uppercase tracking-wider font-medium">Meeting link</span>
            <a href={interview.videoUrl ?? interview.zoomJoinUrl ?? undefined} target="_blank" rel="noopener noreferrer"
               className="flex items-center gap-1.5 text-sm text-os-accent hover:underline mt-1">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
              </svg>
              Join meeting
            </a>
          </div>
        )}
      </div>

      <p className="text-sm text-muted-foreground mb-4">A calendar invite has been sent to your Dartmouth email.</p>

      {started && (
        <p className="text-sm text-muted-foreground mb-4">
          Your interview time has passed. If you missed it,{" "}
          <a href={`mailto:${APPLICATIONS_FROM_EMAIL}`} className="underline text-foreground hover:text-os-accent">
            email {APPLICATIONS_FROM_EMAIL}
          </a>
          .
        </p>
      )}

      {now !== null && !started && (
        <div className="flex flex-wrap items-center gap-3">
          {canReschedule && (
            <Button variant="secondary" size="md" onClick={() => setRescheduling(true)}>
              Reschedule
            </Button>
          )}
          {canCancel && (
            <Button variant="ghost" tone="danger" size="md" onClick={() => void handleCancel()} disabled={cancelling}>
              {cancelling ? "Cancelling…" : `Cancel and withdraw from ${domainApp.domainName}`}
            </Button>
          )}
          {!canReschedule && !started && (
            <p className="text-sm text-muted-foreground">
              Need a different time?{" "}
              <a href={`mailto:${APPLICATIONS_FROM_EMAIL}`} className="underline text-foreground hover:text-os-accent">
                Email {APPLICATIONS_FROM_EMAIL}
              </a>
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function PostInterviewPendingView() {
  return (
    <div className="max-w-2xl mx-auto py-12 text-center">
      <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-os-accent/15 flex items-center justify-center">
        <svg className="w-8 h-8 text-os-accent" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
        </svg>
      </div>
      <h2 className="font-heading text-2xl font-bold text-foreground mb-3">Interview Complete</h2>
      <p className="text-muted-foreground leading-relaxed mb-4">
        Thanks for interviewing with us! The team is reviewing all candidates and will share a final decision soon.
      </p>
      <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-os-container text-sm text-os-grey">
        <PulsingDot color="bg-os-accent" />
        Decision pending
      </div>
    </div>
  );
}

// `forMembers`: the applicant is already in the lab (Interns, Lab members), so
// there's no new-member onboarding to walk through.
export function AcceptedView({ cycleName, forMembers = false }: { cycleName: string; forMembers?: boolean }) {
  const CHECKLIST = [
    { id: "ob1", label: "Accept your offer", description: "Confirm your acceptance by clicking the button below." },
    { id: "ob2", label: "Complete the new member form", description: "Fill out the onboarding form sent to your email." },
    { id: "ob3", label: "Join the DALI Slack workspace", description: "Use the invite link in your acceptance email to join Slack." },
    { id: "ob4", label: "Set up your development environment", description: "Follow the setup guide pinned in #onboarding on Slack." },
    { id: "ob5", label: "Attend the kickoff meeting", description: "Check your email for date and location details." },
    { id: "ob6", label: "Complete intro training modules", description: "Finish the assigned training modules before Week 2." },
  ];

  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const completedCount = Object.values(checked).filter(Boolean).length;

  if (forMembers) {
    return (
      <div className="max-w-2xl mx-auto py-12 text-center">
        <h2 className="font-heading text-3xl font-bold text-foreground mb-3">Congratulations!</h2>
        <p className="text-muted-foreground leading-relaxed text-lg">
          You've been accepted for {cycleName}.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto py-12">
      <div className="text-center mb-10">
        <div className="w-20 h-20 mx-auto mb-6 rounded-full bg-os-green/15 flex items-center justify-center">
          <svg className="w-10 h-10 text-os-green" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>
        <h2 className="font-heading text-3xl font-bold text-foreground mb-3">Congratulations!</h2>
        <p className="text-muted-foreground leading-relaxed text-lg">
          You've been accepted to DALI Lab for {cycleName}!
        </p>
      </div>

      <div className="mb-6">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-semibold text-foreground">Onboarding Progress</span>
          <span className="text-sm text-muted-foreground">{completedCount}/{CHECKLIST.length}</span>
        </div>
        <div className="h-2 rounded-full bg-muted overflow-hidden">
          <div
            className="h-full rounded-full bg-os-accent transition-all duration-400"
            style={{ width: `${(completedCount / CHECKLIST.length) * 100}%` }}
          />
        </div>
      </div>

      <div className="rounded-os-card border border-os-green/35 bg-os-card overflow-hidden">
        <div className="px-6 py-4 border-b border-os-green/35">
          <h3 className="font-heading text-base font-bold text-foreground">Onboarding Checklist</h3>
        </div>
        <div className="divide-y divide-os-green/20">
          {CHECKLIST.map(item => (
            <Checkbox
              key={item.id}
              checked={!!checked[item.id]}
              onChange={e => setChecked(prev => ({ ...prev, [item.id]: e.target.checked }))}
              label={
                <span className={`text-sm font-semibold transition-colors ${checked[item.id] ? "text-muted-foreground/70 line-through" : "text-foreground"}`}>
                  {item.label}
                </span>
              }
              description={
                <span className={`text-xs mt-0.5 transition-colors ${checked[item.id] ? "text-muted-foreground/50" : "text-muted-foreground"}`}>
                  {item.description}
                </span>
              }
              className="flex items-start gap-4 px-6 py-4 hover:bg-os-hover transition"
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export function WaitlistedView({ cycleName }: { cycleName: string }) {
  return (
    <div className="max-w-2xl mx-auto py-12">
      <div className="text-center mb-10">
        <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-os-amber/15 flex items-center justify-center">
          <svg className="w-8 h-8 text-os-amber" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>
        <h2 className="font-heading text-2xl font-bold text-foreground mb-3">You're on the Waitlist</h2>
        <p className="text-muted-foreground leading-relaxed max-w-lg mx-auto">
          You performed well in the interview process and we'd love to have you at DALI. We've placed you on the waitlist for {cycleName} and will reach out if a spot becomes available.
        </p>
      </div>

      <div className={`px-6 py-5 rounded-os-card ${cardBg}`}>
        <h3 className="font-heading text-sm font-bold text-foreground uppercase tracking-wider mb-3">What this means</h3>
        <ul className="space-y-2 text-sm text-muted-foreground">
          <li className="flex items-start gap-2">
            <span className="text-os-accent mt-0.5">-</span>
            <span>If a spot opens, we'll contact you by email. No action needed on your part.</span>
          </li>
          <li className="flex items-start gap-2">
            <span className="text-os-accent mt-0.5">-</span>
            <span>Waitlisted candidates are often extended offers for the following cycle.</span>
          </li>
        </ul>
      </div>
    </div>
  );
}

// ─── Per-Domain Card ────────────────────────────────────────────────────────

export function DomainApplicationCard({
  da,
  cycleId,
  cycleName,
  hasInterviews,
  slotDurationMinutes,
  viewerTimeZone,
  onRevalidate,
  submissionHref,
  applyHref,
  forMembers,
}: {
  da: DomainAppData;
  cycleId: string;
  cycleName: string;
  hasInterviews: boolean;
  // Where "View your submission" goes; omitted where there's no such page.
  submissionHref?: string;
  // Where the "not submitted yet" Edit link goes. Defaults to the Students
  // apply page; member portals pass their own portalPath.
  applyHref?: string;
  forMembers?: boolean;
  slotDurationMinutes: number;
  viewerTimeZone: string;
  onRevalidate: () => void;
}) {
  const stage = da.inferredStatus;
  const [isExpanded, setIsExpanded] = useState(false);
  const notSubmitted = stage === "ApplicationOpen";
  const closeLabel = da.closeDate ? formatShortDate(da.closeDate) : null;
  const resolvedApplyHref = applyHref ?? `/portal/apply/${cycleId}`;

  return (
    <div className="rounded-os-card border border-border overflow-hidden">
      <button
        type="button"
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full bg-os-card px-6 py-4 flex items-center justify-between cursor-pointer"
      >
        <h3 className="font-heading text-base font-bold text-foreground">{da.domainName}</h3>
        <div className="flex items-center gap-3">
          {notSubmitted ? (
            <span className="text-xs font-medium text-muted-foreground">
              Not submitted{closeLabel ? ` · ${da.closed ? "closed" : "closes"} ${closeLabel}` : ""}
            </span>
          ) : (
            <StageIndicator stage={stage} hasInterviews={hasInterviews} />
          )}
          <svg
            className={`w-5 h-5 text-muted-foreground transition-transform duration-200 ${isExpanded ? "rotate-180" : ""}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </button>
      {isExpanded && (
        <div className="px-2">
          {stage === "ApplicationOpen" && (
            <NotSubmittedView applyHref={resolvedApplyHref} closed={!!da.closed} closeDate={da.closeDate} />
          )}
          {stage === "Pending" && <PendingView cycleName={cycleName} />}
          {stage === "Rejected" && (
            <RejectedView
              cycleName={cycleName}
              domainApplicationId={da.id}
              feedbackRequest={da.feedbackRequest}
              viewerTimeZone={viewerTimeZone}
            />
          )}
          {stage === "InvitedToInterview" && (
            <InvitedToInterviewView domainApp={da} cycleId={cycleId} cycleName={cycleName} viewerTimeZone={viewerTimeZone} onBooked={onRevalidate} />
          )}
          {stage === "InterviewScheduled" && (
            <InterviewScheduledView
              domainApp={da}
              cycleId={cycleId}
              cycleName={cycleName}
              slotDurationMinutes={slotDurationMinutes}
              viewerTimeZone={viewerTimeZone}
              onCancelled={onRevalidate}
              onRescheduled={onRevalidate}
            />
          )}
          {stage === "Withdrawn" && <WithdrawnView cycleName={cycleName} submissionHref={submissionHref} />}
          {stage === "PostInterviewPending" && <PostInterviewPendingView />}
          {stage === "Accepted" && <AcceptedView cycleName={cycleName} forMembers={forMembers} />}
          {stage === "Waitlisted" && <WaitlistedView cycleName={cycleName} />}
        </div>
      )}
    </div>
  );
}

