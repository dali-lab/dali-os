import { useState, type ReactNode } from "react";
import { Link, useFetcher } from "react-router";
import { ArrowRight, Bell, Circle, CircleCheck } from "lucide-react";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { SectionHeading } from "~/components/SectionHeading";
import { Button, buttonClasses } from "~/components/ui/Button";
import { InfoTip } from "~/components/ui/floating";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { cn } from "~/lib/cn";
import { formatDateShort } from "~/lib/display";
import type { HistoryEvent, HistoryGroup } from "~/members/lib/activity-history";
import type { ProfilePageData } from "~/members/lib/profile-page.server";
import { AnswerList } from "./DomainsCard";
import { PROFILE_CARD, TEXT_ACTION, TOUCH_TARGET } from "./profile-styles";

type Compliance = NonNullable<ProfilePageData["compliance"]>;
type StaffingForm = Compliance["staffingForms"][number];
type StandingItem = { key: string; done: boolean; title: string; info?: string; note: string; action: ReactNode };

export function standingItems(compliance: Compliance, isSelf: boolean, timeZone: string): StandingItem[] {
  const items: StandingItem[] = compliance.staffingForms.map((f) => ({
    key: f.slot,
    done: f.submitted,
    title: f.slotLabel,
    note: f.submitted ? (f.submittedAt ? `Submitted ${formatDateShort(f.submittedAt, timeZone)}` : "Submitted") : "Not submitted",
    // The fill link submits as whoever opens it, so only the member gets it.
    action: isSelf ? (
      <a href={f.fillLink} className={buttonClasses("secondary", "sm")}>
        {f.submitted ? "View or update" : "Fill out"}
      </a>
    ) : f.response ? (
      <ResponseButton form={f} response={f.response} />
    ) : null,
  }));
  const { ce } = compliance;
  if (ce) {
    const needsReflection = !ce.compliant && ce.credits > 0 && !ce.reflected;
    items.push({
      key: "ce",
      done: ce.compliant,
      title: "CE credit",
      info: "DALI requires 1 Continuing Education credit per term for all staffed members. Attend a course or workshop in the Education section to earn it.",
      note: needsReflection ? `${ce.credits} of 1 earned, reflection not submitted` : `${ce.credits} of 1 earned`,
      action: ce.compliant ? null : isSelf ? (
        <Link to={needsReflection ? "/education/ce-credit" : "/education"} className={buttonClasses("secondary", "sm")}>
          {needsReflection ? "Write your reflection" : "Find a course or workshop"}
          <ArrowRight className="size-icon-sm" aria-hidden />
        </Link>
      ) : (
        <NudgeButton />
      ),
    });
  }
  return items;
}

function ResponseButton({ form, response }: { form: StaffingForm; response: NonNullable<StaffingForm["response"]> }) {
  const [open, setOpen] = useState(false);
  const timeZone = useUserTimeZone();
  const titleId = `response-${form.slot}-title`;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`View ${form.slotLabel} answers`} className={cn("text-sm", TEXT_ACTION, TOUCH_TARGET)}>
        View
      </button>
      <Modal open={open} onClose={() => setOpen(false)} labelledBy={titleId} containerClassName={modalCardClass("small")}>
        <ModalHeader
          titleId={titleId}
          title={form.slotLabel}
          subtitle={form.submittedAt ? `Submitted ${formatDateShort(form.submittedAt, timeZone)}` : undefined}
          onClose={() => setOpen(false)}
        />
        <div className="flex flex-col gap-4">
          <AnswerList answers={response.answers} />
          <Link to={response.detailHref} className={cn("self-start text-sm", TEXT_ACTION)}>
            Open in Core
          </Link>
        </div>
      </Modal>
    </>
  );
}

function NudgeButton() {
  const fetcher = useFetcher<{ nudged?: boolean; error?: string }>();
  const sent = fetcher.data?.nudged === true;
  return (
    <span className="flex flex-col items-end gap-1">
      <Button
        variant="secondary"
        size="sm"
        pending={fetcher.state !== "idle"}
        disabledReason={sent && "They've been reminded about this term's credit."}
        onClick={() => void fetcher.submit({ intent: "nudge-ce" }, { method: "post" })}
      >
        <Bell className="size-icon-sm" aria-hidden />
        {sent ? "Nudged" : "Nudge"}
      </Button>
      {fetcher.data?.error && (
        <span role="alert" className="text-xs text-destructive">
          {fetcher.data.error}
        </span>
      )}
    </span>
  );
}

export function StandingCard({ compliance, isSelf, termCode }: { compliance: Compliance; isSelf: boolean; termCode: string | null }) {
  const items = standingItems(compliance, isSelf, useUserTimeZone());
  if (items.length === 0) return null;
  return (
    <section className={PROFILE_CARD}>
      <SectionHeading title={`${compliance.ce?.termCode ?? termCode ?? "This term"} standing`} />
      <ul className="flex flex-col">
        {items.map((item) => (
          <li key={item.key} className="flex items-center gap-3 border-b border-border py-3 last:border-b-0 last:pb-0">
            {item.done ? (
              <CircleCheck role="img" aria-label="Done" className="size-icon-lg shrink-0 text-os-green" />
            ) : (
              <Circle role="img" aria-label="Not done" className="size-icon-lg shrink-0 text-os-muted" />
            )}
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="inline-flex items-center gap-1 text-sm font-medium text-foreground">
                {item.title}
                {item.info && <InfoTip content={item.info} />}
              </span>
              <span className="text-sm text-muted-foreground">{item.note}</span>
            </span>
            {item.action && <span className="shrink-0">{item.action}</span>}
          </li>
        ))}
      </ul>
      {!compliance.ce && <p className="text-sm text-muted-foreground">No CE credit required. Not staffed on a project this term.</p>}
    </section>
  );
}

function EventRow({ event, trailing, last }: { event: HistoryEvent; trailing?: ReactNode; last: boolean }) {
  const timeZone = useUserTimeZone();
  const date = event.date && formatDateShort(event.date, event.isDay ? "UTC" : timeZone);
  const title = cn(event.strong ? "font-semibold" : "font-medium", "wrap-anywhere");
  return (
    <li className="relative flex gap-4 py-2.5">
      {/* The dot sits on the first line of text; each row draws the line down to the next dot. */}
      <span aria-hidden className="relative flex h-5 w-3 shrink-0 items-center justify-center">
        {!last && <span className="absolute left-1/2 top-[17px] h-[calc(100%+var(--history-gap,28px))] w-px -translate-x-1/2 bg-border" />}
        <span className="relative size-2.5 rounded-full bg-os-container-hi" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm text-foreground">
          <span className="text-muted-foreground">{event.verb}</span>{" "}
          {event.href ? (
            <Link to={event.href} className={cn(title, "hover:underline")}>
              {event.title}
            </Link>
          ) : (
            <span className={title}>{event.title}</span>
          )}
        </span>
        <span className="text-sm text-muted-foreground">
          {[event.meta, trailing ? null : event.level, date].filter(Boolean).join(" · ")}
        </span>
      </span>
      {trailing && <span className="shrink-0 self-start">{trailing}</span>}
    </li>
  );
}

export function HistoryTimeline({
  groups,
  renderTrailing,
}: {
  groups: HistoryGroup[];
  renderTrailing?: (event: HistoryEvent) => ReactNode;
}) {
  return (
    <section className={PROFILE_CARD}>
      <SectionHeading title="History" />
      {groups.length === 0 && <p className="text-sm text-muted-foreground">Nothing here yet.</p>}
      {groups.map((g) => (
        <div key={g.termCode} className="flex flex-col pt-2">
          <h3 className="text-xs font-semibold text-muted-foreground">{g.termCode}</h3>
          <ul className="flex flex-col">
            {g.events.map((e, i) => (
              <EventRow key={e.key} event={e} trailing={renderTrailing?.(e)} last={i === g.events.length - 1} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
