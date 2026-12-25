import { Notice } from "~/components/ui/Notice";
import { useState } from "react";
import { cn } from "~/lib/cn";
import { renderEmail } from "~/lib/email";
import { lintTemplate, type TemplateSlot } from "~/hiring/lib/email-variables";
import type { RoomHoldConflict, RoomHoldConflictItem } from "~/hiring/lib/lead-cycle-types";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { type DecisionEmailDates } from "~/hiring/lib/decision-email-vars";
import { Button, buttonClasses } from "~/components/ui/Button";
import { formatInTimeZone } from "~/lib/timezone";
import { decisionEmailVars } from "~/hiring/lib/decision-email-vars";
import type { PendingDecision } from "~/hiring/lib/lead-cycle-types";

export function PreviewLintWarning({ unknown, unfilled }: { unknown: string[]; unfilled: string[] }) {
  return (
    <Notice tone="warning">
      <p className="font-semibold">Template warnings</p>
      {unknown.length > 0 && (
        <p>
          Unknown placeholder{unknown.length > 1 ? 's' : ''}:{' '}
          {unknown.map((t, i) => (
            <span key={t}>
              {i > 0 && ', '}
              <code className="font-mono bg-os-amber/15 px-1 rounded-md">{`{{${t}}}`}</code>
            </span>
          ))}
          . Will ship as literal text.
        </p>
      )}
      {unfilled.length > 0 && (
        <p>
          Not populated for this slot:{' '}
          {unfilled.map((t, i) => (
            <span key={t}>
              {i > 0 && ', '}
              <code className="font-mono bg-os-amber/15 px-1 rounded-md">{`{{${t}}}`}</code>
            </span>
          ))}
          . Will render as empty.
        </p>
      )}
    </Notice>
  );
}

export type EmailPreviewRecipient = { firstName: string; lastName: string; to: string | null; domain: string };

export function decisionPreviewRecipient(decision: PendingDecision): EmailPreviewRecipient {
  const user = decision.domainApplication.application.user
  return {
    firstName: user.firstName ?? '',
    lastName: user.lastName ?? '',
    to: user.dartmouthEmail ?? (user.netId ? `${user.netId}@dartmouth.edu` : null),
    domain: decision.domainApplication.domain?.name ?? '',
  }
}

export function DecisionEmailPreviewModal({ recipient, type, email, slot, dates, onClose }: {
  recipient: EmailPreviewRecipient;
  type: PendingDecision["type"];
  /** The decision's shared email, or null when none is written. */
  email: { subject: string; body: string } | null;
  slot: TemplateSlot;
  dates: DecisionEmailDates;
  onClose: () => void;
}) {
  const { firstName, domain } = recipient
  const tmpl = email
  const rendered = tmpl
    ? renderEmail(tmpl, { firstName, domain, ...decisionEmailVars(type, dates) })
    : null
  const lint = tmpl
    ? (() => {
        const subj = lintTemplate(tmpl.subject, slot)
        const body = lintTemplate(tmpl.body, slot)
        return {
          unknown: Array.from(new Set([...subj.unknown, ...body.unknown])),
          unfilled: Array.from(new Set([...subj.unfilled, ...body.unfilled])),
        }
      })()
    : null

  return (
    <Modal
      open
      onClose={onClose}
      labelledBy="email-preview-title"
      containerClassName={modalCardClass("large")}
    >
      <>
        <ModalHeader
          titleId="email-preview-title"
          title="Email preview"
          subtitle={
            <>
              {recipient.firstName} {recipient.lastName}
              {' · '}
              {domain}
              {' · '}
              <span className="font-medium">{type}</span>
            </>
          }
          onClose={onClose}
          closeLabel="Close preview"
          className="px-4 sm:px-6 py-3 sm:py-4 mb-0"
        />
        <div className="px-4 sm:px-6 py-4 space-y-4">
          {tmpl ? (
            <>
              {lint && (lint.unknown.length > 0 || lint.unfilled.length > 0) && (
                <PreviewLintWarning unknown={lint.unknown} unfilled={lint.unfilled} />
              )}
              <div>
                <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">From</h3>
                <p className="mt-1 text-sm text-foreground">applications@dali.dartmouth.edu</p>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">To</h3>
                <p className="mt-1 text-sm text-foreground">
                  {recipient.to ?? '(no address on file)'}
                </p>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Subject</h3>
                <p className="mt-1 text-sm text-foreground">{rendered?.subject ?? ''}</p>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Body</h3>
                <div
                  className="mt-1 prose prose-sm dark:prose-invert max-w-none text-foreground"
                  dangerouslySetInnerHTML={{ __html: rendered?.html ?? '' }}
                />
              </div>
            </>
          ) : (
            <div className="rounded-lg bg-[var(--os-role-orange-fill)] border border-[var(--os-role-orange-ink)]/30 p-4 text-sm text-[var(--os-role-orange-ink)]">
              <p className="font-medium">No email is written for {type}.</p>
              <p className="mt-1">Releasing it sends nothing. Write one on Setup under Decision emails.</p>
            </div>
          )}
        </div>
        <div className="px-4 sm:px-6 py-3 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className={buttonClasses("secondary")}
          >
            Close
          </button>
        </div>
      </>
    </Modal>
  )
}

export function RoomHoldConflictModal({ conflicts, timezone, saving, onKeep, onOverride }: {
  conflicts: RoomHoldConflict[];
  timezone: string;
  saving: boolean;
  onKeep: () => void;
  onOverride: () => void;
}) {
  const when = (item: RoomHoldConflictItem) => {
    const start = formatInTimeZone(item.start, timezone, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    const end = formatInTimeZone(item.end, timezone, { hour: 'numeric', minute: '2-digit' })
    return `${start} to ${end}`
  }
  const who = (item: RoomHoldConflictItem) =>
    [item.organizer.firstName, item.organizer.lastName].filter(Boolean).join(' ') || 'Unknown'

  return (
    <Modal open onClose={onKeep} labelledBy="room-hold-conflict-title">
      <ModalHeader
        titleId="room-hold-conflict-title"
        title="These bookings overlap the hold"
        onClose={onKeep}
      />
      <div className="space-y-4 max-h-[60vh] overflow-y-auto">
        {conflicts.map(conflict => (
          <div key={conflict.roomId}>
            <h3 className="text-sm font-medium text-foreground">{conflict.roomName}</h3>
            <ul className="mt-1 space-y-1">
              {conflict.items.map(item => (
                <li key={`${item.kind}-${item.id}-${item.start}`} className="text-sm text-muted-foreground">
                  {item.title} · {when(item)} · {who(item)}
                  {item.recurring && <span className="ml-1 text-xs">(Repeats)</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <ModalFooter onCancel={onKeep} cancelLabel="Keep their bookings">
        <Button
          onClick={onOverride}
          pending={saving}
          variant="destructive"
        >
          Release them and hold the rooms
        </Button>
      </ModalFooter>
    </Modal>
  )
}

export function CompleteConfirmModal({ cycleId, onClose, onCompleted, onError }: {
  cycleId: string;
  onClose: () => void;
  onCompleted: () => void;
  onError: (msg: string) => void;
}) {
  const [unfinished, setUnfinished] = useState<{ interviews: number; undecided: number } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function complete(force: boolean) {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/hiring/cycles/${cycleId}/status`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newStatus: 'Completed', force }),
      });
      if (res.ok) return onCompleted();
      const body = await res.json().catch(() => ({}));
      if (res.status === 409 && (body.pendingInterviews > 0 || body.undecidedApplications > 0)) {
        setUnfinished({ interviews: body.pendingInterviews ?? 0, undecided: body.undecidedApplications ?? 0 });
      } else {
        onError(body.error ?? "Couldn't complete the cycle.");
      }
    } catch {
      onError("Couldn't complete the cycle. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      labelledBy="complete-confirm-title"
      disableEscape={submitting}
      containerClassName={cn(modalCardClass("small"), "space-y-4")}
    >
      <h2 id="complete-confirm-title" className="text-lg font-semibold text-foreground">
        {unfinished ? 'Cycle has unfinished work' : 'Complete this cycle?'}
      </h2>
      {unfinished && (
        <div className="space-y-2">
          {unfinished.interviews > 0 && (
            <Notice tone="warning">
              <span className="font-semibold text-os-amber">{unfinished.interviews}</span>
              <span className="text-os-amber">interview{unfinished.interviews !== 1 ? 's' : ''} not yet completed</span>
            </Notice>
          )}
          {unfinished.undecided > 0 && (
            <Notice tone="warning">
              <span className="font-semibold text-os-amber">{unfinished.undecided}</span>
              <span className="text-os-amber">applicant{unfinished.undecided !== 1 ? 's' : ''} without a released decision</span>
            </Notice>
          )}
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        {unfinished
          ? "Finish these first, or complete the cycle anyway. You can't reopen it."
          : "This marks the cycle as finished. You can't reopen it."}
      </p>
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="secondary" onClick={onClose} disabled={submitting}>
          {unfinished ? 'Go back' : 'Cancel'}
        </Button>
        {unfinished ? (
          <Button variant="secondary" tone="danger" onClick={() => complete(true)} pending={submitting}>
            Complete anyway
          </Button>
        ) : (
          <Button onClick={() => complete(false)} pending={submitting}>
            Complete cycle
          </Button>
        )}
      </div>
    </Modal>
  );
}
