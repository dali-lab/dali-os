import { Check, FileText } from "lucide-react";
import { Link } from "react-router";
import { formatLong, googleCalendarUrl, whereText } from "~/booking/lib/guest-time";
import type { ManageView } from "~/booking/lib/types";
import { GuestFooter } from "./GuestShell";

export function ConfirmBurst() {
  return (
    <div className="relative h-[92px] w-[136px]" aria-hidden="true">
      <div className="absolute left-3.5 top-[14px] h-2.5 w-3 rotate-[20deg] bg-accent-yellow-light" />
      <div className="absolute left-[66px] top-2.5 h-2 w-2 rounded-full bg-accent-teal-light" />
      <div className="absolute left-0 top-11 h-11 w-11 bg-accent-teal" />
      <div className="absolute left-11 top-11 flex h-11 w-11 items-center justify-center rounded-tr-[22px] bg-guest-pick text-guest-on-pick">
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
        <h2 className="font-heading text-[40px] font-bold leading-[44px] tracking-[-0.01em] text-guest-ink">
          You&apos;re booked with {hostFirstName}
        </h2>
        <p className="max-w-[520px] font-os text-base leading-[26px] text-os-grey">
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
            className="inline-flex h-[42px] items-center rounded-lg bg-guest-pick px-[18px] font-os text-sm font-bold text-guest-on-pick"
          >
            Add to calendar
          </a>
          {manageToken ? (
            <>
              <Link
                to={`/book/manage/${manageToken}`}
                className="inline-flex h-[42px] items-center rounded-lg border border-os-container px-[18px] font-os text-sm font-bold text-guest-ink"
              >
                Reschedule
              </Link>
              <Link to={`/book/manage/${manageToken}`} className="px-3 font-os text-sm font-bold text-os-grey">
                Cancel booking
              </Link>
            </>
          ) : null}
        </div>
        {note ? (
          <div className="flex max-w-[520px] items-start gap-3 rounded-xl bg-os-card px-[18px] py-4">
            <FileText className="mt-0.5 size-icon-sm shrink-0 text-accent-teal" aria-hidden="true" />
            <p className="font-os text-sm leading-[22px] text-os-grey">
              Your note for {hostFirstName}: &quot;{note}&quot;
            </p>
          </div>
        ) : null}
      </div>
      <GuestFooter left="The confirmation email also has links to reschedule or cancel." />
    </>
  );
}
