import { useState, type ReactNode } from "react";
import { Link, useFetcher } from "react-router";
import { ArrowRight, Bell, Circle, CircleCheck } from "lucide-react";
import { buttonClasses } from "~/components/ui/Button";
import { useOsChrome } from "~/components/os-chrome";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { cn } from "~/lib/cn";
import { formatDateShort } from "~/lib/display";
import { TEXT_ACTION, TOUCH_TARGET } from "./profile-styles";
import type { HistoryEvent, HistoryGroup } from "~/members/lib/activity-history";
import type { ProfilePageData } from "~/members/lib/profile-page.server";

type Compliance = NonNullable<ProfilePageData["compliance"]>;


// ─── Standing (boards 20d, 26) ────────────────────────────────────────────────

type StandingItem = { key: string; done: boolean; title: string; note: string; action: ReactNode };

export function standingItems(compliance: Compliance, isSelf: boolean, timeZone?: string): StandingItem[] {
  const items: StandingItem[] = compliance.staffingForms.map((f) => ({
    key: f.slot,
    done: f.submitted,
    title: f.slotLabel,
    note: f.submitted && f.submittedAt ? `Submitted ${formatDateShort(f.submittedAt, timeZone)}` : f.submitted ? "Submitted" : "Not submitted",
    // The member only needs a way in while it's still open; Core gets the
    // answers in a popup.
    action: isSelf ? (
      f.submitted ? null : (
        <a href={f.fillLink} className={cn("text-sm", TEXT_ACTION)}>
          Fill out
        </a>
      )
    ) : f.response ? (
      <ResponseButton form={f} />
    ) : null,
  }));
  if (compliance.ce) {
    const ce = compliance.ce;
    const needsReflection = !ce.compliant && ce.credits > 0 && !ce.reflected;
    items.push({
      key: "ce",
      done: ce.compliant,
      title: "CE credit",
      note: needsReflection ? "Reflection not submitted" : `${ce.credits} of 1 course`,
      action: ce.compliant ? null : isSelf && needsReflection ? (
          <Link to="/education/ce-credit" className={cn("text-sm", TEXT_ACTION)}>
            Write your reflection
          </Link>
        ) : isSelf ? (
          <Link to="/education" className={buttonClasses("secondary", "sm")}>
            Find a course
            <ArrowRight className="size-icon-sm" aria-hidden />
          </Link>
        ) : (
          <NudgeButton />
        ),
    });
  }
  return items;
}

type StaffingForm = Compliance["staffingForms"][number];

function ResponseButton({ form }: { form: StaffingForm }) {
  const [open, setOpen] = useState(false);
  const timeZone = useUserTimeZone();
  const response = form.response!;
  const titleId = `response-${form.slot}-title`;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn("text-sm", TEXT_ACTION, TOUCH_TARGET)}
      >
        View
      </button>
      <Modal open={open} onClose={() => setOpen(false)} labelledBy={titleId} containerClassName={modalCardClass("medium")}>
        <ModalHeader
          titleId={titleId}
          title={form.slotLabel}
          subtitle={form.submittedAt ? `Submitted ${formatDateShort(form.submittedAt, timeZone)}` : undefined}
          className="!mb-3"
          onClose={() => setOpen(false)}
        />
        <div className="flex flex-col gap-4">
          <dl className="flex flex-col">
            {response.answers.map((a, i) => (
              <div key={i} className="flex flex-col gap-1 border-b border-border py-3 last:border-b-0">
                <dt className="text-sm font-medium text-muted-foreground">{a.label}</dt>
                <dd className={cn("whitespace-pre-line text-base leading-[22px]", a.value ? "text-foreground" : "text-os-muted")}>
                  {a.value || "No answer"}
                </dd>
              </div>
            ))}
            {response.answers.length === 0 && <p className="text-sm text-os-muted">No answers recorded</p>}
          </dl>
          <Link to={response.detailHref} className={cn("text-sm", TEXT_ACTION)}>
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
      <button
        type="button"
        disabled={fetcher.state !== "idle" || sent}
        onClick={() => fetcher.submit({ intent: "nudge-ce" }, { method: "post" })}
        className={buttonClasses("secondary", "sm")}
      >
        {sent ? "Nudged" : "Nudge"}
        <Bell className="size-icon-sm" aria-hidden />
      </button>
      {fetcher.data?.error && <span className="text-xs text-destructive">{fetcher.data.error}</span>}
    </span>
  );
}

export function StandingCard({
  compliance,
  isSelf,
  termCode,
}: {
  compliance: Compliance;
  isSelf: boolean;
  termCode: string | null;
}) {
  const { sectionTitle } = useOsChrome();
  const items = standingItems(compliance, isSelf, useUserTimeZone());
  if (items.length === 0) return null;
  return (
    <section className="flex min-w-0 flex-1 flex-col gap-3 rounded-os-card border border-border bg-card p-5">
      <h3 className={sectionTitle}>{termCode ?? "This term"} standing</h3>
      <ul className="flex flex-col">
        {items.map((item) => (
          <li key={item.key} className="flex items-center gap-3 border-b border-border py-3 last:border-b-0 last:pb-0">
            {item.done ? (
              <CircleCheck aria-label="Done" className="size-icon-lg shrink-0 text-os-green" />
            ) : (
              <Circle aria-label="Not done" className="size-icon-lg shrink-0 text-os-muted" />
            )}
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-sm font-medium text-foreground">{item.title}</span>
              <span className="text-sm text-muted-foreground">{item.note}</span>
            </span>
            {item.action && <span className="shrink-0">{item.action}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ─── History (boards 20d, 23, 26) ─────────────────────────────────────────────

// The dot sits on the first line of text (a 20px line), 10px across, with a soft
// halo. Each row draws its own stretch of rail down to the next dot, so the
// last row ends the line at its own dot.
const DOT = 10;
const TEXT_LINE = 20;

function EventRow({ event, trailing, last }: { event: HistoryEvent; trailing?: ReactNode; last: boolean }) {
  const timeZone = useUserTimeZone();
  return (
    <li className="relative flex gap-4 py-3">
      <span className="relative flex w-3 shrink-0 justify-center" style={{ paddingTop: (TEXT_LINE - DOT) / 2 }}>
        {!last && (
          <span
            aria-hidden
            className="absolute left-1/2 w-px -translate-x-1/2 bg-muted"
            style={{ top: (TEXT_LINE + DOT) / 2, bottom: `calc(var(--spacing) * -6 - ${(TEXT_LINE - DOT) / 2}px)` }}
          />
        )}
        <span
          aria-hidden
          className="relative rounded-full bg-os-container-hi shadow-[0_0_0_3px_var(--color-os-card),0_0_0_4px_var(--color-os-container)]"
          style={{ width: DOT, height: DOT }}
        />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-sm leading-5 text-foreground">
          <span className="text-muted-foreground">{event.verb}</span>{" "}
          {event.href ? (
            <Link to={event.href} className="rounded-os-item font-medium underline-offset-2 hover:underline">
              {event.title}
            </Link>
          ) : (
            <span className={event.strong ? "font-semibold" : "font-medium"}>{event.title}</span>
          )}
        </span>
        <span className="text-sm text-muted-foreground">
          {[event.meta, trailing ? null : event.level, event.date ? formatDateShort(event.date, event.date.length === 10 ? "UTC" : timeZone) : null].filter(Boolean).join(" · ")}
        </span>
      </span>
      {trailing && <span className="shrink-0 self-start">{trailing}</span>}
    </li>
  );
}

export function HistoryTimeline({
  groups,
  plain = false,
  renderTrailing,
}: {
  groups: HistoryGroup[];
  /** Alone on the tab (no standing card beside it): no inner scroll. */
  plain?: boolean;
  renderTrailing?: (event: HistoryEvent) => ReactNode;
}) {
  const { sectionTitle, heading } = useOsChrome();
  return (
    <section
      className={cn(
        "flex min-w-0 flex-col gap-5 rounded-os-card border border-border bg-card p-5",
        !plain && "no-scrollbar os-scroll-fade overscroll-none xl:min-h-0 xl:flex-[1.35] xl:overflow-y-auto",
      )}
    >
      <h3 className={sectionTitle}>History</h3>
      {groups.length === 0 && <p className="text-sm text-os-muted">Nothing here yet</p>}
      {groups.map((g) => (
        <div key={g.termCode} className="flex flex-col gap-1">
          <h4 className={heading}>{g.termCode}</h4>
          <ul className="relative flex flex-col">
            {g.events.map((e, i) => (
              <EventRow key={e.key} event={e} trailing={renderTrailing?.(e)} last={i === g.events.length - 1} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
