import { SaveStatus } from "~/components/ui/SaveStatus";
import { useEffect, useRef, useState } from "react";
import { Form, useFetcher } from "react-router";
import { ChevronUp, ChevronDown } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { useConfirmSubmit } from "~/components/ui/dialog";
import { ApplicationAnswers } from "./ApplicationAnswers";
import type { FormAnswerRow } from "~/forms/lib/answer-rows.server";
import { InfoTip, Tooltip } from "~/components/ui/floating";
import { TextArea } from "~/components/ui/TextArea";

// Reviewing applications is a read-then-decide loop, so the list and the thing
// you're deciding on sit side by side: pick a name on the left, their answers
// fill the right. The old accordion made you expand one applicant at a time and
// pushed everyone below them down the page, which is the wrong shape for
// comparing candidates.

export type ReviewApplication = {
  id: string;
  status: string;
  submittedAt: string | Date | null;
  waitlistRank: number | null;
  applicant: {
    id: string;
    firstName: string;
    lastName: string;
    daliEmail: string | null;
    dartmouthEmail: string | null;
    netId: string | null;
  };
  formSubmission: unknown | null;
  answerRows: FormAnswerRow[];
  note: { feedback: string | null; internalNote: string | null } | null;
};

const DECISIONS = ["Approved", "Waitlisted", "Rejected"] as const;

function applicantName(a: ReviewApplication) {
  return `${a.applicant.firstName} ${a.applicant.lastName}`.trim();
}

function applicantEmail(a: ReviewApplication) {
  return (
    a.applicant.daliEmail ??
    a.applicant.dartmouthEmail ??
    (a.applicant.netId ? `${a.applicant.netId}@dartmouth.edu` : "")
  );
}

/**
 * The waitlist, in the exact order seats are filled. Auto-promotion always
 * pulls #1 first, so the arrows here decide who's enrolled next when a seat
 * frees. Purely an ordering control — deciding on applicants (approve/reject)
 * still happens in the review list below. Shown only when someone's waitlisted.
 */
export function WaitlistOrder({ applications }: { applications: ReviewApplication[] }) {
  const waitlisted = applications
    .filter((a) => a.status === "Waitlisted")
    .sort((a, b) => (a.waitlistRank ?? 0) - (b.waitlistRank ?? 0));
  if (waitlisted.length === 0) return null;

  return (
    <section className="rounded-os-card bg-card p-5 border border-border">
      <div className="flex items-center gap-1.5">
        <h3 className="text-sm font-semibold text-foreground">
          Waitlist order
        </h3>
        <InfoTip content="When a seat opens before registration closes, students are enrolled automatically from the top of this list down. Use the arrows to change who's next in line." />
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        #1 is next up. Reordering only changes who gets promoted first. It
        doesn't approve, reject, or email anyone.
      </p>
      <ol className="mt-3 flex flex-col gap-1.5">
        {waitlisted.map((a, i) => (
          <li
            key={a.id}
            className="flex items-center gap-3 rounded-os-item bg-popover px-4 py-3 border border-border"
          >
            <span className="w-7 shrink-0 text-sm font-semibold tabular-nums text-muted-foreground">
              #{a.waitlistRank}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-foreground">
                {applicantName(a)}
              </span>
              <span className="block truncate text-sm text-muted-foreground">
                {applicantEmail(a)}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1">
              <ReorderButton
                applicationId={a.id}
                direction="up"
                disabled={i === 0}
                label={`Move ${applicantName(a)} up`}
              />
              <ReorderButton
                applicationId={a.id}
                direction="down"
                disabled={i === waitlisted.length - 1}
                label={`Move ${applicantName(a)} down`}
              />
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function ReorderButton({
  applicationId,
  direction,
  disabled,
  label,
}: {
  applicationId: string;
  direction: "up" | "down";
  disabled: boolean;
  label: string;
}) {
  return (
    <Form method="post">
      <input type="hidden" name="intent" value="move-waitlist-entry" />
      <input type="hidden" name="applicationId" value={applicationId} />
      <input type="hidden" name="direction" value={direction} />
      <button
        type="submit"
        disabled={disabled}
        aria-label={label}
        className="os-icon-btn disabled:cursor-not-allowed disabled:opacity-30"
      >
        {direction === "up" ? (
          <ChevronUp className="size-icon" />
        ) : (
          <ChevronDown className="size-icon" />
        )}
      </button>
    </Form>
  );
}

export function ApplicationsReview({
  applications,
  statusChip,
  formatSubmitted,
  hasCertificates,
}: {
  applications: ReviewApplication[];
  /** The page's own status chip, passed in so the two stay identical. */
  statusChip: (status: string) => React.ReactNode;
  formatSubmitted: (at: string | Date | null) => string;
  hasCertificates: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(
    applications[0]?.id ?? null,
  );
  // Follow the list when the selection disappears (filtered out, or decided on
  // and moved) rather than showing an empty panel.
  const selected =
    applications.find((a) => a.id === selectedId) ?? applications[0] ?? null;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] items-start">
      <ul className="flex flex-col gap-1 rounded-os-card bg-card p-2 lg:max-h-[70vh] lg:overflow-y-auto border border-border">
        {applications.map((a) => {
          const active = selected?.id === a.id;
          return (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => setSelectedId(a.id)}
                aria-current={active ? "true" : undefined}
                className={`w-full rounded-os-item border-l-2 px-3 py-2.5 text-left transition-colors ${
                  active
                    ? "border-l-os-accent-ink bg-os-well"
                    : "border-l-transparent hover:bg-os-well/60"
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className={`truncate text-sm font-medium ${
                      active ? "text-os-accent-ink" : "text-foreground"
                    }`}
                  >
                    {applicantName(a)}
                  </span>
                  {a.status === "Waitlisted" && a.waitlistRank != null && (
                    <Tooltip
                      content={`Waitlist position ${a.waitlistRank}. If a seat opens before registration closes, they're automatically promoted to Enrolled in rank order.`}
                      variant="rich"
                      placement="top"
                    >
                      <span className="shrink-0 cursor-default text-sm text-muted-foreground">
                        #{a.waitlistRank}
                      </span>
                    </Tooltip>
                  )}
                </span>
                <span className="mt-0.5 flex items-center gap-2 min-w-0">
                  {statusChip(a.status)}
                  <span className="truncate text-sm text-muted-foreground">
                    {applicantEmail(a)}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {selected ? (
        <ApplicationDetail
          key={selected.id}
          application={selected}
          statusChip={statusChip}
          formatSubmitted={formatSubmitted}
          hasCertificates={hasCertificates}
        />
      ) : (
        <p className="rounded-os-card bg-card p-5 text-sm italic text-muted-foreground border border-border">
          Pick an applicant to read their responses.
        </p>
      )}
    </div>
  );
}

function ApplicationDetail({
  application: a,
  statusChip,
  formatSubmitted,
  hasCertificates,
}: {
  application: ReviewApplication;
  statusChip: (status: string) => React.ReactNode;
  formatSubmitted: (at: string | Date | null) => string;
  hasCertificates: boolean;
}) {
  const confirmSubmit = useConfirmSubmit();
  return (
    <div className="flex flex-col gap-5 rounded-os-card bg-card p-5 border border-border">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-foreground">
            {applicantName(a)}
          </h3>
          <p className="text-sm text-muted-foreground">{applicantEmail(a)}</p>
        </div>
        <div className="flex items-center gap-2">
          {statusChip(a.status)}
          <span className="text-sm text-muted-foreground">
            {formatSubmitted(a.submittedAt)}
          </span>
        </div>
      </div>

      <div className="border-t border-border pt-5">
        {a.formSubmission ? (
          <ApplicationAnswers rows={a.answerRows} />
        ) : (
          <p className="text-sm text-muted-foreground">No answers recorded.</p>
        )}
      </div>

      <NotesFields application={a} hasCertificates={hasCertificates} />

      {/* Decisions sit last: you read the answers, write your note, then decide.
          Putting them above the notes asked for the verdict first. */}
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-5">
        {DECISIONS.filter((s) => s !== a.status).map((s) => (
          <Form
            key={s}
            method="post"
            onSubmit={confirmSubmit({
              title:
                s === "Approved"
                  ? `Approve ${applicantName(a)}?`
                  : s === "Waitlisted"
                    ? `Move ${applicantName(a)} to the waitlist?`
                    : `Reject ${applicantName(a)}?`,
              description: "Emails the applicant their decision.",
              confirmLabel:
                s === "Approved" ? "Approve" : s === "Waitlisted" ? "Waitlist" : "Reject",
              tone: s === "Rejected" ? "destructive" : undefined,
            })}
          >
            <input type="hidden" name="intent" value="decide-application" />
            <input type="hidden" name="applicationId" value={a.id} />
            <input type="hidden" name="status" value={s} />
            <Button type="submit" variant={s === "Approved" ? "primary" : "secondary"}>
              {s === "Approved" ? "Approve" : s === "Waitlisted" ? "Waitlist" : "Reject"}
            </Button>
          </Form>
        ))}
      </div>
    </div>
  );
}

/**
 * Feedback + internal note, saved on a debounce instead of behind a button.
 * A reviewer types a note and moves to the next applicant; a Save button there
 * is a step whose only job is to be forgotten.
 */
function NotesFields({ application: a, hasCertificates }: { application: ReviewApplication; hasCertificates: boolean }) {
  const fetcher = useFetcher();
  const [feedback, setFeedback] = useState(a.note?.feedback ?? "");
  const [internalNote, setInternalNote] = useState(a.note?.internalNote ?? "");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Skip the save that would otherwise fire from the initial mount.
  const dirty = useRef(false);

  useEffect(() => {
    if (!dirty.current) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      fetcher.submit(
        {
          intent: "save-student-note",
          applicationId: a.id,
          feedback,
          internalNote,
        },
        { method: "post" },
      );
    }, 800);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // fetcher identity changes each render; depending on it would re-arm the
    // timer forever.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feedback, internalNote, a.id]);

  const saving = fetcher.state !== "idle";

  return (
    <div className="os-form flex flex-col gap-4 border-t border-border pt-5">
      <div className="flex items-center justify-between gap-2">
        <span className="os-field-label">Notes</span>
        <SaveStatus state={saving ? "saving" : dirty.current ? "saved" : "idle"} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 items-start">
        <label className="block">
          <span className="os-field-label inline-flex items-center gap-1">
            {hasCertificates ? "Feedback to student, shared with their certificate" : "Feedback to student"}
            <InfoTip
              content={
                hasCertificates
                  ? "This note is visible to the student. It's included with their completion certificate and shown on their course page."
                  : "This note is visible to the student. It's shown on their course page."
              }
            />
          </span>
          <TextArea
            rows={4}
            value={feedback}
            onChange={(e) => {
              dirty.current = true;
              setFeedback(e.target.value);
            }}
            placeholder="Overall performance feedback the student will see…"
            className="mt-2"
          />
        </label>
        <label className="block">
          <span className="os-field-label inline-flex items-center gap-1 !text-os-amber">
            Internal note, hiring only, never shown to the student
            <InfoTip content="Visible only to instructors and Core members. Used as a hiring signal when this student applies to DALI. The student never sees it." />
          </span>
          <TextArea
            rows={4}
            value={internalNote}
            onChange={(e) => {
              dirty.current = true;
              setInternalNote(e.target.value);
            }}
            placeholder="Engagement/competency signal for future hiring…"
            className="mt-2 border-os-amber/40 bg-os-amber/10"
          />
        </label>
      </div>
    </div>
  );
}
