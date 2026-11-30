import { useState, type ReactNode } from "react";
import { Link, useFetcher } from "react-router";
import { ArrowRight, Bell } from "lucide-react";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import type { HistoryEvent, HistoryGroup } from "~/members/lib/activity-history";
import type { ProfilePageData } from "~/members/lib/profile-page.server";

type Compliance = NonNullable<ProfilePageData["compliance"]>;

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

// ─── Standing (boards 20d, 26) ────────────────────────────────────────────────

type StandingItem = { key: string; done: boolean; title: string; note: string; action: ReactNode };

export function standingItems(compliance: Compliance, isSelf: boolean): StandingItem[] {
  const items: StandingItem[] = compliance.staffingForms.map((f) => ({
    key: f.slot,
    done: f.submitted,
    title: f.slotLabel,
    note: f.submitted && f.submittedAt ? `Submitted ${shortDate(f.submittedAt)}` : f.submitted ? "Submitted" : "Not submitted",
    // The member only needs a way in while it's still open; Core gets the
    // answers in a popup.
    action: isSelf ? (
      f.submitted ? null : (
        <a href={f.fillLink} className="text-[13px] font-bold text-os-accent underline underline-offset-2">
          Fill out
        </a>
      )
    ) : f.response ? (
      <ResponseButton form={f} />
    ) : null,
  }));
  if (compliance.ce) {
    const ce = compliance.ce;
    items.push({
      key: "ce",
      done: ce.compliant,
      title: "CE credit",
      note: `${ce.credits} of 1 course${ce.credits === 1 ? "" : "s"}`,
      action: ce.compliant ? null : isSelf ? (
          <Link
            to="/education"
            className="inline-flex items-center gap-1.5 rounded-full bg-os-green/15 px-3 py-1.5 text-sm font-bold text-os-green"
          >
            Find a course
            <ArrowRight className="size-3.5" aria-hidden />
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
  const response = form.response!;
  const titleId = `response-${form.slot}-title`;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-[13px] font-bold text-os-accent underline underline-offset-2"
      >
        View
      </button>
      <Modal open={open} onClose={() => setOpen(false)} labelledBy={titleId} containerClassName={modalCardClass("max-w-[480px]")}>
        <ModalHeader
          titleId={titleId}
          title={form.slotLabel}
          subtitle={form.submittedAt ? `Submitted ${shortDate(form.submittedAt)}` : undefined}
          className="!mb-3"
          onClose={() => setOpen(false)}
        />
        <div className="flex flex-col gap-4">
          <dl className="flex flex-col">
            {response.answers.map((a, i) => (
              <div key={i} className="flex flex-col gap-1 border-b border-os-container/60 py-3 last:border-b-0">
                <dt className="text-[13px] font-bold text-os-grey">{a.label}</dt>
                <dd className={cn("whitespace-pre-line text-[15px] leading-[22px]", a.value ? "text-foreground" : "text-os-muted")}>
                  {a.value || "No answer"}
                </dd>
              </div>
            ))}
            {response.answers.length === 0 && <p className="text-sm italic text-os-muted">No answers recorded</p>}
          </dl>
          <Link to={response.detailHref} className="text-sm font-semibold text-os-accent underline underline-offset-2">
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
        className="inline-flex items-center gap-1.5 rounded-full bg-os-green/15 px-3 py-1.5 text-sm font-bold text-os-green disabled:opacity-70"
      >
        {sent ? "Nudged" : "Nudge"}
        <Bell className="size-3.5" aria-hidden />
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
  const items = standingItems(compliance, isSelf);
  if (items.length === 0) return null;
  return (
    <section className="flex min-w-0 flex-1 flex-col gap-4 rounded-[14px] bg-os-bg px-6 py-5">
      <h3 className="text-lg font-extrabold leading-6 text-foreground">{termCode ?? "This term"} standing</h3>
      <ul className="flex flex-col">
        {items.map((item, i) => (
          <li
            key={item.key}
            className={cn("flex items-center gap-3 py-2.5", i < items.length - 1 ? "border-b border-os-green/20" : "pb-0")}
          >
            {item.done ? (
              <span aria-label="Done" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-os-green text-os-bg">
                <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
                  <path d="M5 12l5 5 9-10" fill="none" stroke="currentColor" strokeWidth="3" />
                </svg>
              </span>
            ) : (
              <span aria-label="Not done" className="size-8 shrink-0 rounded-full border-2 border-dashed !border-os-green" />
            )}
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-[15px] font-extrabold leading-5 text-foreground">{item.title}</span>
              <span className="text-[13px] leading-[18px] text-os-grey">{item.note}</span>
            </span>
            {item.action && <span className="shrink-0">{item.action}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ─── History (boards 20d, 23, 26) ─────────────────────────────────────────────

function EventRow({ event, trailing }: { event: HistoryEvent; trailing?: ReactNode }) {
  return (
    <li className="relative flex gap-3.5 py-1.5">
      <span className="flex w-4 shrink-0 justify-center pt-[22px]">
        <span aria-hidden className="size-2.5 shrink-0 rounded-full border-2 !border-os-muted bg-os-bg" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[13px] leading-[18px] text-os-muted">{event.date ? shortDate(event.date) : " "}</span>
        <span className={cn("text-[15px] leading-5 text-foreground", event.strong ? "font-extrabold" : "font-semibold")}>
          <span className="font-medium text-os-grey">{event.verb}</span> {event.title}
        </span>
        <span className="text-[13px] leading-[18px] text-os-grey">{event.meta}</span>
      </span>
      {trailing && <span className="shrink-0 self-start pl-3 pt-[20px]">{trailing}</span>}
    </li>
  );
}

export function HistoryTimeline({
  groups,
  plain = false,
  renderTrailing,
}: {
  groups: HistoryGroup[];
  /** Public view: straight on the grey sheet, with white term bands. */
  plain?: boolean;
  renderTrailing?: (event: HistoryEvent) => ReactNode;
}) {
  const band = plain ? "bg-os-bg" : "bg-os-card";
  return (
    <section
      className={cn(
        "flex min-w-0 flex-col gap-1",
        !plain && "rounded-[14px] bg-os-bg px-6 py-5 no-scrollbar overscroll-none xl:min-h-0 xl:flex-[1.35] xl:overflow-y-auto",
      )}
    >
      {!plain && <h3 className="pb-3 text-lg font-extrabold leading-6 text-foreground">History</h3>}
      {groups.length === 0 && <p className="text-sm italic text-os-muted">Nothing here yet</p>}
      {groups.map((g) => (
        <div key={g.termCode} className="flex flex-col">
          <div className={cn("rounded-lg px-3 py-2 text-[13px] font-extrabold leading-4 tracking-[0.08em] text-foreground", band)}>
            {g.termCode}
          </div>
          <ul className="relative flex flex-col pb-4 pt-1.5">
            <span aria-hidden className="absolute inset-y-5 left-[7px] w-0.5 bg-os-container" />
            {g.events.map((e) => (
              <EventRow key={e.key} event={e} trailing={renderTrailing?.(e)} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
