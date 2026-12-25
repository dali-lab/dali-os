import { useState } from "react";
import { useOsChrome } from "~/components/os-chrome";
import { CalendarPlus, Video } from "lucide-react";
import { Button } from "~/components/ui/Button";
import type {
  PartnerMeetingGroups,
  PartnerMeetingRequestSummary,
  PartnerMeetingSummary,
} from "~/partners/lib/partner-meetings.server";

const TZ = "America/New_York";

const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: TZ,
  });

const PAST_SHOWN = 3;

function MeetingRow({ meeting, next }: { meeting: PartnerMeetingSummary; next?: boolean }) {
  return (
    <li className="flex items-center justify-between gap-3 py-2.5 text-sm">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium text-foreground">{meeting.title}</span>
          {next && (
            <span className="rounded-full bg-os-accent-ink/15 px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-os-accent-ink">
              Next
            </span>
          )}
        </div>
        <div className="text-xs text-muted-foreground">
          {fmtDateTime(meeting.startTime)} · {meeting.durationMinutes} min
        </div>
      </div>
      {next && meeting.meetingUrl && (
        <a
          href={meeting.meetingUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-os-accent-ink hover:underline"
        >
          <Video className="size-icon-sm" /> Join call
        </a>
      )}
    </li>
  );
}

export function PartnerMeetingsSection({
  meetings,
  pendingRequests,
  declinedRequests,
  onRequest,
  onRequestAnother,
  hint,
}: {
  meetings: PartnerMeetingGroups;
  pendingRequests: PartnerMeetingRequestSummary[];
  declinedRequests: PartnerMeetingRequestSummary[];
  onRequest?: () => void;
  onRequestAnother?: () => void;
  hint?: string;
}) {
  const chrome = useOsChrome();
  const [showAllPast, setShowAllPast] = useState(false);
  const { upcoming, past } = meetings;
  const shownPast = showAllPast ? past : past.slice(0, PAST_SHOWN);
  const hiddenPast = past.length - shownPast.length;
  const empty = upcoming.length === 0 && past.length === 0 && pendingRequests.length === 0 && declinedRequests.length === 0;

  return (
    <section id="meetings" className="scroll-mt-24 rounded-os-card bg-card p-5 border border-border">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className={chrome.sectionTitle}>Meetings</h2>
        {onRequest && (
          <Button variant="secondary" onClick={onRequest}>
            <CalendarPlus className="size-icon-sm" /> Request a meeting
          </Button>
        )}
      </div>
      {hint && <p className="mb-2 text-xs text-muted-foreground">{hint}</p>}
      {empty ? (
        <p className="text-sm text-muted-foreground">No meetings yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {upcoming.map((m, i) => (
            <MeetingRow key={m.id} meeting={m} next={i === 0} />
          ))}
          {pendingRequests.map((r) => (
            <li key={r.id} className="py-2.5 text-sm text-muted-foreground">
              Requested for {fmtDateTime(r.startTime)}, waiting on the team
            </li>
          ))}
          {declinedRequests.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <div className="min-w-0">
                <div className="text-foreground">Request for {fmtDateTime(r.startTime)} declined</div>
                {r.responseNote && <div className="mt-0.5 text-xs text-muted-foreground">{r.responseNote}</div>}
              </div>
              {onRequestAnother && (
                <button
                  type="button"
                  onClick={onRequestAnother}
                  className="shrink-0 text-xs font-medium text-os-accent-ink hover:underline"
                >
                  Request another time
                </button>
              )}
            </li>
          ))}
          {shownPast.map((m) => (
            <MeetingRow key={m.id} meeting={m} />
          ))}
        </ul>
      )}
      {hiddenPast > 0 && (
        <button
          type="button"
          onClick={() => setShowAllPast(true)}
          className="mt-2 text-xs font-medium text-os-accent-ink hover:underline"
        >
          Show {hiddenPast} earlier {hiddenPast === 1 ? "meeting" : "meetings"}
        </button>
      )}
    </section>
  );
}
