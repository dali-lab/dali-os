import { RecommendationPill } from "~/hiring/components/RecommendationPill";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { formatDateTime, formatSessionWhen } from "~/lib/display";
import type React from "react";
import { Link } from "react-router";
import { INTERVIEW_STATUS_TONES, INTERVIEW_STATUS_LABELS } from "~/hiring/lib/labels";
import { Pill } from "~/components/ui/Pill";
import { DocEditor } from "~/components/doc";
import { isEmptyBlocks } from "~/lib/blocks";
import { cn } from "~/lib/cn";

export interface InterviewNotesInterviewer {
  id: string;
  name: string;
  role?: string; // "InDomain" | "CrossDomain" etc.
  domainName?: string;
  notes?: string | null;
  notesUpdatedAt?: string | Date | null;
}

export interface InterviewNotesData {
  id: string;
  startTime: string | Date;
  endTime?: string | Date | null;
  status: string; // key into labels.INTERVIEW_STATUS_TONES
  room?: { name: string } | null;
  zoomJoinUrl?: string | null;
  videoUrl?: string | null;
  recommendation?: string | null;
  recommendationNotes?: string | null;
  jointNotes?: { blocks: unknown[]; updatedAt: string | Date | null } | null;
  interviewers?: InterviewNotesInterviewer[];
  openInInterviewerHref?: string; // omit to hide the link
  /** Rendered after the interviewers. */
  interviewersAction?: React.ReactNode;
}

function JointNotesBody({ interviewId, blocks }: { interviewId: string; blocks: unknown[] }) {
  return (
    <DocEditor key={interviewId} features="notes" density="compact" editable={false} initialContent={blocks} />
  );
}

function interviewerMetaLabel(a: InterviewNotesInterviewer): string {
  return a.role === "InDomain" ? a.domainName ?? "In-domain" : "Cross";
}

function interviewerNoteLabel(a: InterviewNotesInterviewer): string {
  if (a.role === "InDomain") return a.domainName ?? "In-domain";
  return a.domainName ? `Cross (${a.domainName})` : "Cross";
}

/** One interview, read only: when and where, who ran it, the notes and what they recommend. */
export function InterviewNotesCard({ interview }: { interview: InterviewNotesData }): React.ReactElement {
  const tz = useUserTimeZone();
  const start = new Date(interview.startTime);
  const end = interview.endTime != null ? new Date(interview.endTime) : null;
  const joint =
    interview.jointNotes && !isEmptyBlocks(interview.jointNotes.blocks) ? interview.jointNotes : null;
  const interviewers = interview.interviewers ?? [];
  const interviewersWithNotes = interviewers.filter((a) => a.notes?.trim());
  const meetLink = !interview.room && (interview.videoUrl ?? interview.zoomJoinUrl);
  const small = "text-xs font-normal text-muted-foreground";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold text-foreground">
            {end ? formatSessionWhen(start, end, tz) : formatDateTime(start, tz)}
          </p>
          <Pill dot={INTERVIEW_STATUS_TONES[interview.status] ?? "unset"}>
            {INTERVIEW_STATUS_LABELS[interview.status] ?? interview.status}
          </Pill>
        </div>
        {interview.room !== undefined && (
          <p className={small}>
            {interview.room?.name ?? "Online"}
            {meetLink && (
              <a
                href={meetLink}
                target="_blank"
                rel="noopener noreferrer"
                className="ml-2 font-semibold text-os-accent-ink hover:underline"
              >
                Join Google Meet
              </a>
            )}
          </p>
        )}
        <div className={cn(small, "flex flex-wrap items-center gap-1.5")}>
          {interviewers.length === 0
            ? "No interviewers assigned"
            : interviewers.map((a) => (a.role ? `${a.name} (${interviewerMetaLabel(a)})` : a.name)).join(", ")}
          {interview.interviewersAction}
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <h3 className={small}>Interview notes</h3>
          {interview.openInInterviewerHref && (
            <Link to={interview.openInInterviewerHref} className="text-xs font-semibold text-os-accent-ink hover:underline">
              Open your interview page
            </Link>
          )}
        </div>
        {joint ? (
          <>
            <JointNotesBody interviewId={interview.id} blocks={joint.blocks} />
            {joint.updatedAt != null && <p className={small}>Last edit {formatDateTime(joint.updatedAt, tz)}</p>}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">No interview notes yet.</p>
        )}
      </div>

      {(interview.recommendation || interview.recommendationNotes?.trim()) && (
        <div className="flex flex-col items-start gap-1">
          <h3 className={small}>Recommendation from the interviewers</h3>
          {interview.recommendation && <RecommendationPill value={interview.recommendation} />}
          {interview.recommendationNotes?.trim() && (
            <p className="whitespace-pre-wrap text-sm text-foreground">{interview.recommendationNotes}</p>
          )}
        </div>
      )}

      {interviewersWithNotes.map((a) => (
        <div key={a.id} className="flex flex-col gap-1">
          <h3 className={small}>
            {a.name}&rsquo;s notes{a.role && `, ${interviewerNoteLabel(a)}`}
          </h3>
          <p className="whitespace-pre-wrap text-sm text-foreground">{a.notes}</p>
          {a.notesUpdatedAt != null && <p className={small}>Last edit {formatDateTime(a.notesUpdatedAt, tz)}</p>}
        </div>
      ))}
    </div>
  );
}
