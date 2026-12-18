import { useMemo, type ReactNode } from "react";
import { Lock } from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { ProgressBar } from "~/components/ui/ProgressBar";
import { cn } from "~/lib/cn";
import { attendanceSections, summarize } from "~/calendar/lib/attendance-summary";
import { inlineNote, lockedLine, TIMES_RULE } from "./attendance-copy";
import { AttendanceHoverCard } from "./AttendanceHoverCard";
import { ChangePopover } from "./ChangePopover";
import { LatePill, StatusPill } from "./StatusPill";
import { StatusMenu } from "./StatusMenu";
import type { MeetingAttendance } from "./useMeetingAttendance";
import type { AttendancePanelData, PanelRequest, PanelRow } from "./types";

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

export function summaryLine(parts: [number, string][]): string {
  return parts
    .filter(([n]) => n > 0)
    .map(([n, label]) => `${n} ${label}`)
    .join(" · ");
}

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <section className="flex flex-col gap-1" aria-label={title}>
      <h3 className="px-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-os-grey">
        {title} · {count}
      </h3>
      {children}
    </section>
  );
}

function Row({
  row,
  data,
  att,
  quoteReason,
  right,
}: {
  row: PanelRow;
  data: AttendancePanelData;
  att: MeetingAttendance;
  quoteReason: boolean;
  right?: ReactNode;
}) {
  const you = row.userId === data.viewerId;
  const note = inlineNote(row, data.viewerId);
  const reasonLine = row.reason ? `“${row.reason}”` : row.status === "Absent" && quoteReason ? "No reason given" : null;
  return (
    <li className="flex min-h-10 items-center gap-2.5 rounded-os-item px-2 py-1.5 transition-colors hover:bg-os-hover" data-testid="attendance-row">
      <Avatar photoUrl={row.photoUrl} name={row.name} size="compact" />
      <div className="min-w-0 flex-1">
        <AttendanceHoverCard row={row} startIso={data.startIso}>
          <span
            tabIndex={0}
            data-testid="attendance-name"
            className="inline-block max-w-full truncate align-top text-sm text-foreground focus-visible:underline focus-visible:outline-none"
          >
            {row.name}
            {you && <span className="text-os-muted"> (you)</span>}
          </span>
        </AttendanceHoverCard>
        {reasonLine && <p className="truncate text-xs text-os-grey">{reasonLine}</p>}
      </div>
      {note && <span className="hidden shrink-0 text-xs text-os-muted sm:inline">{note}</span>}
      {row.status === "Here" && row.late && <LatePill />}
      {right}
      {data.canChangeNow && !right && (
        <StatusMenu
          name={row.name}
          status={row.status}
          late={row.late}
          reason={row.reason}
          afterMeeting={Date.now() > new Date(data.endIso).getTime()}
          disabled={att.pendingIds.has(row.userId)}
          onPick={(choice) => void att.pick(row, choice)}
        />
      )}
    </li>
  );
}

/** Attendance for one sitting: Here, Absent, Excused, Not marked and Optional, for everyone invited. */
export function AttendancePanel({
  data,
  att,
  renderRequest,
  className,
}: {
  data: AttendancePanelData;
  att: MeetingAttendance;
  /** The organizer's approve and decline row for a pending "Can't make it". */
  renderRequest?: (request: PanelRequest) => ReactNode;
  className?: string;
}) {
  const rows = att.rows;
  const photoById = useMemo(() => new Map(rows.map((r) => [r.userId, r.photoUrl])), [rows]);
  const pendingIds = useMemo(() => new Set(data.pendingRequests.map((r) => r.userId)), [data.pendingRequests]);
  const summary = summarize({
    rows: rows.map((r) => ({ userId: r.userId, status: r.status, late: r.late })),
    invitedUserIds: rows.map((r) => r.userId),
    optionalUserIds: data.optionalUserIds,
  });
  const sections = attendanceSections({
    rows: [...rows].sort(byName),
    optionalUserIds: data.optionalUserIds,
  });
  const notMarked = sections.notMarked.filter((r) => !pendingIds.has(r.userId));
  const closedAbsent = data.selfCheckIn ? sections.absent.filter((r) => r.source === "System") : [];
  const otherAbsent = sections.absent.filter((r) => !closedAbsent.includes(r));
  const markedAfter = rows.filter((r) => r.markedAfterMeeting).length;
  const pct = summary.denominator > 0 ? (summary.here / summary.denominator) * 100 : 0;
  const locked = data.canMark && !data.canChangeNow;
  const deadline = Date.now() < new Date(data.changeWindowEndsAt).getTime() ? data.changeWindowEndsAt : null;
  const counts = summaryLine([
    [data.pendingRequests.length, "can’t make it"],
    [summary.excused, "excused"],
    [summary.absent, "absent"],
    [notMarked.length, "not marked"],
  ]);

  const changeButton = (row: PanelRow) =>
    data.canChangeNow ? (
      <ChangePopover
        name={row.name}
        startIso={data.startIso}
        endIso={data.endIso}
        deadlineIso={deadline}
        onSave={(c) => att.change(row, c)}
        trigger={
          <Button variant="secondary" size="xs" aria-label={`Change ${row.name}`}>
            Change
          </Button>
        }
      />
    ) : null;

  return (
    <div className={cn("flex flex-col gap-5", className)} data-testid="attendance-panel" data-attendance-boundary="">
      <div className="flex flex-col gap-2 px-2">
        <p className="font-heading text-2xl font-semibold tabular-nums text-foreground">
          {summary.here}
          <span className="font-normal text-os-grey"> of {summary.denominator} here</span>
        </p>
        <ProgressBar pct={pct} />
        <div className="text-xs text-os-grey">
          {counts && <p>{counts}</p>}
          {(summary.late > 0 || markedAfter > 0) && (
            <p>
              {summaryLine([
                [summary.late, "late"],
                [markedAfter, "marked after the meeting"],
              ])}
            </p>
          )}
        </div>
        {locked && (
          <p className="flex items-center gap-1.5 text-xs text-os-grey">
            <Lock className="h-3.5 w-3.5" aria-hidden /> {lockedLine(data.changeWindowEndsAt)}
          </p>
        )}
      </div>

      <Section title="Marked absent at close" count={closedAbsent.length}>
        <ul>
          {closedAbsent.map((r) => (
            <Row key={r.userId} row={r} data={data} att={att} quoteReason={false} right={changeButton(r)} />
          ))}
        </ul>
      </Section>

      <Section title="Can’t make it" count={data.pendingRequests.length}>
        <ul>
          {data.pendingRequests.map((q) => (
            <li key={q.id} className="px-2 py-1.5" data-testid="attendance-request-row">
              {renderRequest ? (
                renderRequest(q)
              ) : (
                <div className="flex items-center gap-2.5">
                  <Avatar photoUrl={photoById.get(q.userId) ?? null} name={q.name} size="compact" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-foreground">{q.name}</p>
                    <p className="truncate text-xs text-os-grey">“{q.reason}”</p>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Excused" count={sections.excused.length}>
        <ul>
          {sections.excused.map((r) => (
            <Row key={r.userId} row={r} data={data} att={att} quoteReason />
          ))}
        </ul>
      </Section>

      <Section title="Absent" count={otherAbsent.length}>
        <ul>
          {otherAbsent.map((r) => (
            <Row key={r.userId} row={r} data={data} att={att} quoteReason />
          ))}
        </ul>
      </Section>

      <Section title="Here" count={sections.here.length}>
        <ul>
          {sections.here.map((r) => (
            <Row key={r.userId} row={r} data={data} att={att} quoteReason={false} />
          ))}
        </ul>
      </Section>

      <Section title="Not marked" count={notMarked.length}>
        <ul>
          {notMarked.map((r) => (
            <Row key={r.userId} row={r} data={data} att={att} quoteReason={false} />
          ))}
        </ul>
      </Section>

      <Section title="Optional" count={sections.optional.length}>
        <ul>
          {sections.optional.map((r) => (
            <Row
              key={r.userId}
              row={r}
              data={data}
              att={att}
              quoteReason={false}
              right={
                <>
                  {r.status ? <StatusPill status={r.status} /> : <span className="text-xs text-os-muted">Not counted</span>}
                  {data.canChangeNow && (
                    <StatusMenu
                      name={r.name}
                      status={r.status}
                      late={r.late}
                      reason={r.reason}
                      afterMeeting={Date.now() > new Date(data.endIso).getTime()}
                      onPick={(choice) => void att.pick(r, choice)}
                    />
                  )}
                </>
              }
            />
          ))}
        </ul>
      </Section>

      {rows.length === 0 && <p className="px-2 text-sm text-os-grey">Nobody is invited to this meeting yet.</p>}

      <p className="border-t border-os-container px-2 pt-3 text-xs text-os-muted">{TIMES_RULE}</p>
    </div>
  );
}
