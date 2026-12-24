import { Link } from "react-router";
import { buttonClasses } from "~/components/ui/Button";
import { meetingOccurrenceHref } from "~/calendar/lib/meeting-href";
import { APPLICATION_TZ, formatInTimeZone } from "~/lib/timezone";

export type CancelledMeeting = {
  meetingId: string;
  meetingTitle: string;
  occurrenceIso: string;
  cancelledOnIso: string | null;
};

const shortDate = (iso: string) => formatInTimeZone(iso, APPLICATION_TZ, { month: "short", day: "numeric" });

export function cancelledMeetingLine(meeting: CancelledMeeting): string {
  if (meeting.cancelledOnIso) return `${meeting.meetingTitle} was cancelled on ${shortDate(meeting.cancelledOnIso)}.`;
  return `${meeting.meetingTitle} on ${shortDate(meeting.occurrenceIso)} was cancelled.`;
}

export function CancelledMeetingBanner({ meeting }: { meeting: CancelledMeeting }) {
  return (
    <div
      data-testid="cancelled-meeting-banner"
      className="flex items-center justify-between gap-3 rounded-os-card bg-os-raised px-4 py-3 border border-os-container"
    >
      <p className="text-sm text-foreground">{cancelledMeetingLine(meeting)}</p>
      <Link
        to={meetingOccurrenceHref(meeting.meetingId, meeting.occurrenceIso)}
        className={buttonClasses("ghost", "xs", "shrink-0 font-semibold text-os-accent")}
      >
        Meeting page
      </Link>
    </div>
  );
}
