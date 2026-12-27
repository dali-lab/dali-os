import { formatDateShort, formatDeadline } from "~/lib/display";
import { Notice } from "~/components/ui/Notice";
import { useState, useEffect } from "react";
import { Check, PartyPopper, Video } from "lucide-react";
import { Pill } from "~/components/ui/Pill";
import { ResultMoment } from "~/components/ui/ResultMoment";
import { Link } from "react-router";
import type { DomainApplicationStatus } from "~/types";
import { InterviewSlotPicker } from "~/hiring/components/InterviewSlotPicker";
import { formatInterviewDate, formatInterviewTimeRangeDual } from "~/hiring/lib/interview-time";
import { APPLICATIONS_FROM_EMAIL } from "~/lib/app-env";
import { Button, buttonClasses } from "~/components/ui/Button";
import { applicantStatus, applicationSteps, isPast } from "~/hiring/lib/applicant-status";
import { ApplicationSteps } from "~/hiring/components/ApplicationSteps";
import { useDialog } from "~/components/ui/dialog";
import { useInterviewSlots } from "~/hiring/components/useInterviewSlots";
import { InterviewSlotsNotice } from "~/hiring/components/InterviewSlotsNotice";
import { useToast } from "~/components/ui/toast";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface DomainAppData {
  id: string;
  domainName: string;
  domainId: string;
  inferredStatus: DomainApplicationStatus;
  /** They withdrew from this domain alone. */
  withdrawnByApplicant?: boolean;
  /** The cycle and this domain still take changes. */
  open?: boolean;
  closed?: boolean;
  /** Effective close (own override or the cycle's), ISO. */
  closeDate?: string | null;
  submittedAt?: string | null;
  /** What still keeps an unsent domain from being sent. */
  missing?: string | null;
  hasInterviews?: boolean;
  invitedAt?: string | null;
  interviewedAt?: string | null;
  decidedAt?: string | null;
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
    time: formatInterviewTimeRangeDual(slot.startTime, slot.endTime, viewerTz, " – "),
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

function formatRemaining(iso: string, now: number): { label: string; tone: "urgent" | "warn" | "ok" } | null {
  const ms = new Date(iso).getTime() - now;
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

/** The deadline inside a sentence, with what it was moved from and how long is left. */
export function DeadlineLine({
  lead,
  closeDate,
  originalCloseDate,
}: {
  lead: string;
  closeDate: string;
  originalCloseDate?: string | null;
}) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, []);
  const extended =
    now !== null &&
    !!originalCloseDate &&
    new Date(originalCloseDate) < new Date(closeDate) &&
    now < new Date(closeDate).getTime();
  const remaining = now === null ? null : formatRemaining(closeDate, now);
  return (
    <>
      <span>
        {lead}{" "}
        {extended && (
          <>
            <s className="text-os-muted">{formatDeadline(originalCloseDate!)}</s>{" "}
          </>
        )}
        <span className={extended ? "font-semibold text-foreground" : undefined}>{formatDeadline(closeDate)}</span>.
      </span>
      {extended && <Pill dot="waiting">Deadline extended</Pill>}
      {remaining && (
        <Pill dot={remaining.tone === "urgent" ? "stopped" : remaining.tone === "warn" ? "waiting" : "active"}>
          {remaining.label}
        </Pill>
      )}
    </>
  );
}

export function RejectedView({
  domainName,
  cycleName,
  domainApplicationId,
  feedbackRequest,
  viewerTimeZone,
}: {
  domainName: string;
  cycleName: string;
  domainApplicationId: string;
  feedbackRequest?: DomainAppData["feedbackRequest"];
  viewerTimeZone: string;
}) {
  const toast = useToast();
  const [requestedAt, setRequestedAt] = useState<string | null>(feedbackRequest?.requestedAt ?? null);
  const [submitting, setSubmitting] = useState(false);
  const answeredAt = feedbackRequest?.answeredAt ?? null;
  const formatDay = (iso: string) => formatDateShort(iso, viewerTimeZone);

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
    <div className="space-y-3 text-sm">
      <p className="text-foreground">
        Thank you for applying. We won't be moving your {domainName} application forward for {cycleName}.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-[280px] text-muted-foreground">
          You can ask for feedback on this application. Someone from the DALI team replies by email.
        </p>
        {answeredAt ? (
          <p className="flex items-center gap-2 font-medium text-foreground">
            <Check className="size-icon-sm shrink-0 text-os-green" aria-hidden />
            Answered on {formatDay(answeredAt)}. Check your email for the reply.
          </p>
        ) : requestedAt ? (
          <p className="flex items-center gap-2 font-medium text-foreground">
            <Check className="size-icon-sm shrink-0 text-os-green" aria-hidden />
            Feedback requested on {formatDay(requestedAt)}
          </p>
        ) : (
          <Button variant="secondary" size="sm" onClick={requestFeedback} pending={submitting}>
            Request feedback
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
    <div>
      <p className="mb-4 text-sm text-foreground">
        Pick a time for your {domainApp.domainName} interview. All times are Eastern.
      </p>

      {error && (
        <Notice tone="danger" className="mb-6">
          {error}
        </Notice>
      )}

      {available.status !== "ready" || slots.length === 0 ? (
        <InterviewSlotsNotice
          status={available.status === "ready" ? "empty" : available.status}
          emptyMessage="No interview times are open yet. The DALI team is still setting them up, so check back soon."
          onRetry={() => void available.reload()}
        />
      ) : (
        <>
          <div className="mb-4">
            <InterviewSlotPicker
              groups={grouped}
              selectedSlotId={selectedSlot}
              onSelect={(s) => setSelectedSlot(s.id)}
            />
          </div>

          <Button
            variant="primary"
            onClick={handleConfirm}
            pending={booking} disabled={!selectedSlot}
          >
            Confirm time
          </Button>
        </>
      )}

      {available.mode === "in-person" && (
        <p className="text-sm text-muted-foreground mt-4">
          Can't attend in person?{" "}
          <a href={`mailto:${APPLICATIONS_FROM_EMAIL}`} className="underline text-foreground hover:text-os-accent-ink">
            Email {APPLICATIONS_FROM_EMAIL}
          </a>{" "}
          to ask for an online interview.
        </p>
      )}
      {available.mode === "online" && (
        <p className="text-sm text-muted-foreground mt-4">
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
        title: `Withdraw from ${domainApp.domainName}?`,
        description:
          `Cancelling your interview withdraws you from ${domainApp.domainName}. You won't be considered for it and you can't book another interview. To keep your place, reschedule instead.`,
        confirmLabel: "Withdraw",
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
      <div>
        <p className="text-sm text-muted-foreground mb-4">
          Currently scheduled: <strong>{slot.date}, {slot.time}</strong> ({formatInterviewLocation(interview.room)}). Choose a new time.
        </p>

        {rescheduleError && (
          <Notice tone="danger" className="mb-6">
            {rescheduleError}
          </Notice>
        )}

        {rescheduleAvailable.status !== "ready" || rescheduleSlots.length === 0 ? (
          <InterviewSlotsNotice
            status={rescheduleAvailable.status === "ready" ? "empty" : rescheduleAvailable.status}
            emptyMessage="No other interview times are open right now. Check back later."
            onRetry={() => void rescheduleAvailable.reload()}
          />
        ) : (
          <>
            <div className="mb-4">
              <InterviewSlotPicker
                groups={grouped}
                selectedSlotId={selectedRescheduleSlotId}
                onSelect={(s) => setSelectedRescheduleSlotId(s.id)}
              />
            </div>

            <Button
              variant="primary"
              onClick={handleConfirmReschedule}
              pending={confirmingReschedule} disabled={!selectedRescheduleSlotId}
              className="mr-3"
            >
              Confirm new time
            </Button>
          </>
        )}
        <Button variant="ghost" onClick={exitRescheduling}>
          Keep current time
        </Button>
      </div>
    );
  }

  const meetingLink = interview.room ? null : (interview.videoUrl ?? interview.zoomJoinUrl ?? null);

  return (
    <div className="text-sm">
      <dl className="mb-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2">
        <dt className="text-muted-foreground">When</dt>
        <dd className="text-foreground">
          <span className="font-semibold">{slot.date}</span>, {slot.time}
        </dd>
        <dt className="text-muted-foreground">Where</dt>
        <dd className="text-foreground">{formatInterviewLocation(interview.room)}</dd>
        {meetingLink && (
          <>
            <dt className="text-muted-foreground">Meeting link</dt>
            <dd>
              <a
                href={meetingLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-os-accent-ink hover:underline"
              >
                <Video className="size-icon-sm" aria-hidden />
                Join meeting
              </a>
            </dd>
          </>
        )}
      </dl>

      <p className="mb-4 text-muted-foreground">A calendar invite has been sent to your Dartmouth email.</p>

      {started && (
        <p className="text-sm text-muted-foreground mb-4">
          Your interview time has passed. If you missed it,{" "}
          <a href={`mailto:${APPLICATIONS_FROM_EMAIL}`} className="underline text-foreground hover:text-os-accent-ink">
            email {APPLICATIONS_FROM_EMAIL}
          </a>
          .
        </p>
      )}

      {now !== null && !started && (
        <div className="flex flex-wrap items-center gap-3">
          {canReschedule && (
            <Button variant="secondary" size="sm" onClick={() => setRescheduling(true)}>
              Reschedule
            </Button>
          )}
          {canCancel && (
            <Button variant="secondary" size="sm" tone="danger" onClick={() => void handleCancel()} pending={cancelling}>
              {`Cancel and withdraw from ${domainApp.domainName}`}
            </Button>
          )}
          {!canReschedule && !started && (
            <p className="text-sm text-muted-foreground">
              Need a different time?{" "}
              <a href={`mailto:${APPLICATIONS_FROM_EMAIL}`} className="underline text-foreground hover:text-os-accent-ink">
                Email {APPLICATIONS_FROM_EMAIL}
              </a>
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Per-Domain Card ────────────────────────────────────────────────────────

export function DomainApplicationCard({
  da,
  cycleId,
  cycleName,
  slotDurationMinutes,
  viewerTimeZone,
  onRevalidate,
  applyHref,
  forMembers = false,
}: {
  da: DomainAppData;
  cycleId: string;
  cycleName: string;
  applyHref?: string;
  forMembers?: boolean;
  slotDurationMinutes: number;
  viewerTimeZone: string;
  onRevalidate: () => void;
}) {
  const stage = da.inferredStatus;
  const open = da.open ?? !da.closed;
  const status = applicantStatus(stage, open);
  const [picking, setPicking] = useState(false);
  const steps = applicationSteps({
    status: stage,
    open,
    closeDate: da.closeDate,
    submittedAt: da.submittedAt,
    missing: da.missing,
    hasInterviews: da.hasInterviews ?? true,
    invitedAt: da.invitedAt,
    interviewAt: da.interview?.startTime ?? da.interviewedAt,
    decidedAt: da.decidedAt,
    emailsUpdates: !forMembers,
  });

  const action =
    stage === "ApplicationOpen" && open ? (
      <Link to={applyHref ?? `/portal/apply/${cycleId}`} className={buttonClasses("primary", "md", "w-full sm:w-auto")}>
        Finish and submit
      </Link>
    ) : stage === "InvitedToInterview" ? (
      <Button className="w-full sm:w-auto" aria-expanded={picking} onClick={() => setPicking(!picking)}>
        {picking ? "Close interview times" : "Pick an interview time"}
      </Button>
    ) : null;

  const message = stageMessage({ stage, open, da, cycleName, forMembers });
  const detail =
    stage === "InvitedToInterview" ? (
      picking && (
        <InvitedToInterviewView domainApp={da} cycleId={cycleId} cycleName={cycleName} viewerTimeZone={viewerTimeZone} onBooked={onRevalidate} />
      )
    ) : stage === "InterviewScheduled" ? (
      <InterviewScheduledView
        domainApp={da}
        cycleId={cycleId}
        cycleName={cycleName}
        slotDurationMinutes={slotDurationMinutes}
        viewerTimeZone={viewerTimeZone}
        onCancelled={onRevalidate}
        onRescheduled={onRevalidate}
      />
    ) : stage === "Rejected" ? (
      <RejectedView
        domainName={da.domainName}
        cycleName={cycleName}
        domainApplicationId={da.id}
        feedbackRequest={da.feedbackRequest}
        viewerTimeZone={viewerTimeZone}
      />
    ) : stage === "Accepted" ? (
      <ResultMoment as="h3" align="start" icon={PartyPopper} title="Congratulations!" className="pt-2">
        {message}
      </ResultMoment>
    ) : (
      message && <p className="text-sm text-foreground">{message}</p>
    );

  return (
    <section
      aria-label={da.domainName}
      className="grid grid-cols-1 gap-4 rounded-os-card border border-border bg-card px-5 py-5 sm:grid-cols-[minmax(0,1fr)_auto]"
    >
      <div className="flex min-h-[28px] min-w-0 items-center justify-between gap-2.5 sm:justify-start">
        <h2 className="min-w-0 truncate text-base font-semibold text-foreground">{da.domainName}</h2>
        <Pill dot={status.dot}>{status.label}</Pill>
      </div>
      {steps && (
        <div className="sm:col-span-2 sm:row-start-2">
          <ApplicationSteps steps={steps} label={`${da.domainName} progress`} />
        </div>
      )}
      {action && <div className="sm:col-start-2 sm:row-start-1">{action}</div>}
      {detail && <div className="sm:col-span-2">{detail}</div>}
    </section>
  );
}

function stageMessage({
  stage,
  open,
  da,
  cycleName,
  forMembers,
}: {
  stage: DomainApplicationStatus;
  open: boolean;
  da: DomainAppData;
  cycleName: string;
  forMembers: boolean;
}): string | null {
  const closedLine = `${da.domainName} closed${da.closeDate && isPast(da.closeDate) ? ` ${formatDateShort(da.closeDate)}` : ""}`;
  const messages: Partial<Record<DomainApplicationStatus, string | null>> = {
    ApplicationOpen: open
      ? null
      : da.submittedAt
        ? `${closedLine}. What you submitted goes back into review when you submit your application again.`
        : `${closedLine} and wasn't submitted.`,
    PostInterviewPending: "Thanks for interviewing with us. The team is reviewing everyone and will share a decision.",
    Accepted: `You're accepted to ${da.domainName} for ${cycleName}.${forMembers ? "" : " We'll email you about onboarding next."}`,
    Waitlisted: `Your ${da.domainName} application is on the waitlist for ${cycleName}. If a spot opens, we'll contact you by email. You don't need to do anything.`,
    AcceptedElsewhere: `You were accepted to another domain this cycle, so your ${da.domainName} application is closed.`,
    Withdrawn: `You withdrew from ${da.domainName}. If you change your mind, contact the DALI team.`,
  };
  return messages[stage] ?? null;
}
