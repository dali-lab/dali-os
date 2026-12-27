import { CalendarPlus, Check, FileText } from "lucide-react";
import { Link } from "react-router";
import { formatLong, googleCalendarUrl, whereText } from "~/booking/lib/guest-time";
import type { ManageView } from "~/booking/lib/types";
import { buttonClasses } from "~/components/ui/Button";
import { GuestFooter } from "./GuestShell";

export function ConfirmBurst() {
  return (
    <div className="relative h-[92px] w-[136px]" aria-hidden="true">
      <div className="absolute left-3.5 top-[14px] h-2.5 w-3 rotate-[20deg] bg-accent-yellow-light" />
      <div className="absolute left-[66px] top-2.5 h-2 w-2 rounded-full bg-accent-teal-light" />
      <div className="absolute left-0 top-11 h-11 w-11 bg-accent-teal" />
      <div className="absolute left-11 top-11 flex h-11 w-11 items-center justify-center rounded-tr-[22px] bg-dark-blue text-[#ffffff]">
        <Check className="size-icon" strokeWidth={3} />
      </div>
      <div className="absolute left-[88px] top-11 h-11 w-11 rounded-b-[22px] bg-accent-yellow" />
      <div className="absolute left-[88px] top-0 h-11 w-11 rounded-full bg-accent-coral-light" />
    </div>
  );
}

export function ConfirmedStep({
  booking,
  email,
  note,
  hostFirstName,
  manageToken,
}: {
  booking: ManageView;
  email: string;
  note: string;
  hostFirstName: string;
  manageToken?: string;
}) {
  const calendarUrl = googleCalendarUrl({
    title: `${booking.link.title} with ${booking.link.host.name}`,
    start: booking.start,
    end: booking.end,
    details: booking.meetingUrl ?? undefined,
    location: booking.meetingUrl ?? booking.location,
  });
  return (
    <>
      <div className="flex flex-col gap-6 md:pt-6">
        <ConfirmBurst />
        <h2 className="text-3xl font-bold text-foreground">
          You&apos;re booked with {hostFirstName}
        </h2>
        <p className="max-w-[520px] text-base leading-[26px] text-muted-foreground">
          {formatLong(booking.start, booking.end, booking.timezone)}.{" "}
          {booking.link.locationKind === "Meet"
            ? `A calendar invite with the Google Meet link was sent to ${email}.`
            : `A calendar invite for ${whereText(booking.link)} was sent to ${email}.`}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <a
            href={calendarUrl}
            target="_blank"
            rel="noreferrer"
            className={buttonClasses("primary")}
          >
            <CalendarPlus aria-hidden="true" />
            Add to calendar
          </a>
          {manageToken ? (
            <>
              <Link
                to={`/book/manage/${manageToken}`}
                className={buttonClasses("secondary")}
              >
                Reschedule
              </Link>
              <Link to={`/book/manage/${manageToken}`} className={buttonClasses("ghost")}>
                Cancel booking
              </Link>
            </>
          ) : null}
        </div>
        {note ? (
          <div className="flex max-w-[520px] items-start gap-3 rounded-os-card border border-border bg-background px-[18px] py-4 dark:bg-card">
            <FileText className="mt-0.5 size-icon-sm shrink-0 text-muted-foreground" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">
              Your note for {hostFirstName}: &quot;{note}&quot;
            </p>
          </div>
        ) : null}
      </div>
      <GuestFooter left="The confirmation email also has links to reschedule or cancel." />
    </>
  );
}
