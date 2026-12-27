import { useState, type ReactNode } from "react";
import { useSubmit } from "react-router";
import { Check, QrCode, X } from "lucide-react";
import { SectionHeading } from "~/components/SectionHeading";
import { Button } from "~/components/ui/Button";
import { Drawer } from "~/components/ui/Drawer";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { Select } from "~/components/ui/floating";
import { Notice } from "~/components/ui/Notice";
import { Pill, StatusMark, StatusTag } from "~/components/ui/Pill";
import { Segmented } from "~/components/ui/Segmented";
import { ROW_CLASS, ROWS_CLASS, Table } from "~/components/ui/Table";
import { cn } from "~/lib/cn";
import { formatDateShort } from "~/lib/display";
import { FactRows, sessionName, sessionWhen } from "~/education/components/course/parts";
import { certificateRisk, sessionsForCertificate } from "~/education/lib/completion-rule";
import { moduleCell } from "~/education/lib/journey-activity";
import type { ManageOfferingData } from "~/education/lib/manage-offering.server";
import { isSessionPast } from "~/education/lib/session-time";
import { useCloseOnSave } from "./use-close-on-save";

type Mark = "Present" | "Absent" | "Excused";
const MARKS = ["Present", "Absent", "Excused"] as const satisfies readonly Mark[];

const MODULE_DOT = { done: "done", "in-progress": "active", "not-started": "unset" } as const;

export function AttendanceView({
  data,
  toggle,
  onSession,
}: {
  data: ManageOfferingData;
  toggle: ReactNode;
  onSession: (sessionId: string) => void;
}) {
  const { attendanceMatrix, roster, sessionCheckIn, assignmentsForPerformance: assignments, performanceByApp, journeyActivity } = data;
  const { sessions, students } = attendanceMatrix;
  const submit = useSubmit();
  const [marking, setMarking] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  if (sessions.length === 0 || students.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex">{toggle}</div>
        <EmptyState art="day-check" title={sessions.length === 0 ? "No sessions yet" : "Nobody is enrolled yet"}>
          {sessions.length === 0 ? "Add a session in Schedule. You take attendance for each one here." : "Accepted students show up here."}
        </EmptyState>
      </div>
    );
  }

  const active = sessions.find((s) => s.id === roster?.session.id) ?? sessions[0]!;
  const now = new Date();
  const held = sessions.filter((s) => isSessionPast(s, now)).length;
  const journeyByApp = new Map(journeyActivity?.students.map((s) => [s.applicationId, s]));
  const showJourney = (journeyActivity?.modules.length ?? 0) > 0;
  const student = students.find((s) => s.applicationId === openId) ?? null;
  const needed = sessionsForCertificate(data.offering, data.offering.sessions.length);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {toggle}
        <Select
          ariaLabel="Session"
          value={active.id}
          onChange={(id) => {
            setMarking(false);
            onSession(id);
          }}
          options={sessions.map((s) => ({ value: s.id, label: `Session ${s.sequence}, ${formatDateShort(s.datetime)}` }))}
          buttonClassName="min-w-[180px]"
        />
        <span className="ml-auto text-sm text-muted-foreground">
          {students.length} {students.length === 1 ? "student" : "students"}
        </span>
        {sessionCheckIn && !marking && (
          <Button
            variant="secondary"
            disabledReason={sessionCheckIn.ended && "This session has ended."}
            onClick={() =>
              submit(
                { intent: "set-session-check-in", sessionId: sessionCheckIn.sessionId, open: sessionCheckIn.open ? "false" : "true" },
                { method: "post" },
              )
            }
          >
            <QrCode className="size-icon" aria-hidden />
            {sessionCheckIn.open ? "Close self check-in" : "Open self check-in"}
          </Button>
        )}
        {!marking && <Button onClick={() => setMarking(true)}>Take attendance</Button>}
      </div>

      {sessionCheckIn?.open && sessionCheckIn.checkInQrSvg && sessionCheckIn.checkInUrl && (
        <section className="flex flex-wrap items-center gap-5 rounded-os-card border border-border bg-card p-5">
          <div
            className="h-44 w-44 shrink-0 rounded-os-item bg-white p-3 [&_svg]:h-full [&_svg]:w-full"
            dangerouslySetInnerHTML={{ __html: sessionCheckIn.checkInQrSvg }}
          />
          <div className="min-w-0 flex-1 basis-60">
            <SectionHeading title="Self check-in is open" />
            <p className="mt-1 text-sm text-muted-foreground">
              Show this code in the room. Students scan it while signed in, and it marks them present for session {active.sequence}.
            </p>
            <a
              href={sessionCheckIn.checkInUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-block break-all text-sm font-semibold text-os-accent-ink hover:underline"
            >
              {sessionCheckIn.checkInUrl}
            </a>
          </div>
        </section>
      )}

      {marking ? (
        <MarkingList key={active.id} sessionId={active.id} students={students} onDone={() => setMarking(false)} />
      ) : (
        <Table>
          <thead>
            <tr>
              <th className="sticky left-0 z-10">Student</th>
              {sessions.map((s) => (
                <th key={s.id} className="text-center" aria-current={s.id === active.id ? "true" : undefined}>
                  <button
                    type="button"
                    onClick={() => onSession(s.id)}
                    className={cn("whitespace-nowrap hover:underline", s.id === active.id && "font-bold text-foreground")}
                  >
                    Session {s.sequence}
                  </button>
                </th>
              ))}
              <th className="text-right">Attended</th>
              {assignments.length > 0 && <th className="whitespace-nowrap text-right">Handed in</th>}
              {showJourney && <th className="text-right">Journey</th>}
            </tr>
          </thead>
          <tbody>
            {students.map((st) => {
              const work = performanceByApp[st.applicationId] ?? {};
              const risk = data.completionByApp[st.applicationId] ? null : certificateRisk(needed, st.attended, sessions.length - held + st.unmarked, held - st.unmarked);
              const regrade = Object.values(work).some((w) => w.needsRegrade);
              return (
                <tr key={st.applicationId}>
                  <td className="sticky left-0 z-10 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setOpenId(st.applicationId)}
                      className="font-medium text-foreground hover:underline"
                    >
                      {st.name}
                    </button>
                  </td>
                  {sessions.map((s) => (
                    <td key={s.id} className="text-center">
                      <MarkCell mark={st.marks[s.id]} />
                    </td>
                  ))}
                  <td className="whitespace-nowrap text-right">
                    {risk && (
                      <Pill tone={risk === "out" ? "danger" : "warning"} className="mr-2">
                        {risk === "out" ? "Not enough sessions left" : "Can't miss another"}
                      </Pill>
                    )}
                    {st.attended} of {held}
                  </td>
                  {assignments.length > 0 && (
                    <td className="whitespace-nowrap text-right">
                      {regrade && (
                        <span className="mr-1.5 inline-flex align-middle">
                          <StatusMark meaning="waiting" />
                          <span className="sr-only">Needs a new grade, </span>
                        </span>
                      )}
                      {Object.keys(work).length} of {assignments.length}
                    </td>
                  )}
                  {showJourney && (
                    <td className="whitespace-nowrap text-right">
                      {journeyByApp.get(st.applicationId)?.done ?? 0} of {journeyByApp.get(st.applicationId)?.total ?? journeyActivity!.modules.length}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}

      {student && <StudentDrawer data={data} student={student} held={held} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function MarkCell({ mark }: { mark: Mark | undefined }) {
  if (mark === "Excused") return <span className="text-xs text-muted-foreground">Excused</span>;
  if (!mark) return <span className="sr-only">Not marked</span>;
  const Icon = mark === "Present" ? Check : X;
  return (
    <>
      <Icon className={cn("mx-auto size-icon", mark === "Present" ? "text-os-green" : "text-destructive")} aria-hidden />
      <span className="sr-only">{mark}</span>
    </>
  );
}

function StudentDrawer({
  data,
  student,
  held,
  onClose,
}: {
  data: ManageOfferingData;
  student: ManageOfferingData["attendanceMatrix"]["students"][number];
  held: number;
  onClose: () => void;
}) {
  const { offering, assignmentsForPerformance: assignments, performanceByApp, completionByApp, journeyActivity } = data;
  const work = performanceByApp[student.applicationId] ?? {};
  const progress = journeyActivity?.students.find((s) => s.applicationId === student.applicationId);
  const needed = sessionsForCertificate(offering, offering.sessions.length);
  const more = needed === null ? 0 : needed - student.attended;
  const certificate = completionByApp[student.applicationId]
    ? "Attended enough"
    : more > offering.sessions.length - held + student.unmarked
      ? "Not enough sessions left"
      : `Needs ${more} more`;
  return (
    <Drawer open onClose={onClose} title={student.name}>
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 pb-6">
        <FactRows
          rows={[
            ["Attended", held === 0 ? "No sessions yet" : `${student.attended} of ${held}, ${Math.round((student.attended / held) * 100)}%`],
            ...(needed === null ? [] : [["Certificate", certificate] as [string, string]]),
            ...(progress ? [["Last active in the journey", progress.lastActiveAt ? formatDateShort(progress.lastActiveAt) : "Not started"] as [string, string]] : []),
          ]}
        />
        <section className="flex flex-col gap-3">
          <SectionHeading level={3} title="Sessions" />
          <ul className={ROWS_CLASS}>
            {offering.sessions.map((s) => (
              <li key={s.id} className={cn(ROW_CLASS, "flex items-center justify-between gap-3 px-4 py-2.5 text-sm")}>
                <span className="min-w-0">
                  <span className="block truncate font-medium text-foreground">{sessionName(s)}</span>
                  <span className="block text-xs text-muted-foreground">{sessionWhen(s)}</span>
                </span>
                {student.marks[s.id] ? <StatusTag word={student.marks[s.id]!} /> : <span className="text-xs text-muted-foreground">Not marked</span>}
              </li>
            ))}
          </ul>
        </section>
        {assignments.length > 0 && (
          <section className="flex flex-col gap-3">
            <SectionHeading level={3} title="Assignments" info="Scores don't count toward the certificate. Only attendance does." />
            <ul className={ROWS_CLASS}>
              {assignments.map((a) => (
                <li key={a.id} className={cn(ROW_CLASS, "flex items-center justify-between gap-3 px-4 py-2.5 text-sm")}>
                  <span className="min-w-0 truncate font-medium text-foreground">{a.title}</span>
                  <AssignmentResult points={a.points} work={work[a.id]} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {progress && journeyActivity && journeyActivity.modules.length > 0 && (
          <section className="flex flex-col gap-3">
            <SectionHeading level={3} title="Journey" hint={`${progress.done} of ${progress.total} done`} />
            <ul className={ROWS_CLASS}>
              {journeyActivity.modules.map((m) => {
                const cell = moduleCell(progress.modules[m.id], m);
                return (
                  <li key={m.id} className={cn(ROW_CLASS, "flex items-center justify-between gap-3 px-4 py-2.5 text-sm")}>
                    <span className="min-w-0 truncate font-medium text-foreground">{m.title}</span>
                    <Pill dot={MODULE_DOT[cell.state]}>{cell.detail}</Pill>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </Drawer>
  );
}

function AssignmentResult({
  points,
  work,
}: {
  points: number | null;
  work: { grade: string | null; score: number | null; needsRegrade: boolean } | undefined;
}) {
  if (!work) return <span className="text-xs text-muted-foreground">Not handed in</span>;
  const score = points !== null && work.score !== null ? `${work.score}/${points}` : null;
  const result = [score, work.grade].filter(Boolean).join(", ");
  return (
    <span className="flex shrink-0 items-center gap-2">
      {result && <span className="tabular-nums text-foreground">{result}</span>}
      {work.needsRegrade ? <Pill dot="waiting">Needs a new grade</Pill> : !result && <StatusTag word="Submitted" />}
    </span>
  );
}

/** One session as a list, for marking a room from a phone. */
function MarkingList({
  sessionId,
  students,
  onDone,
}: {
  sessionId: string;
  students: ManageOfferingData["attendanceMatrix"]["students"];
  onDone: () => void;
}) {
  const [marks, setMarks] = useState<Record<string, Mark | undefined>>(() =>
    Object.fromEntries(students.map((st) => [st.applicationId, st.marks[sessionId]])),
  );
  const { Form, pending, error } = useCloseOnSave(onDone);
  return (
    <Form method="post" className={ROWS_CLASS}>
      <input type="hidden" name="intent" value="save-attendance" />
      <input type="hidden" name="sessionId" value={sessionId} />
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
        <span className="text-sm text-muted-foreground">Pick an answer for each student, then save.</span>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setMarks(Object.fromEntries(students.map((st) => [st.applicationId, "Present"])))}
        >
          Mark all present
        </Button>
      </div>
      <ul>
        {students.map((st) => (
          <li key={st.applicationId} className={cn(ROW_CLASS, "flex flex-wrap items-center justify-between gap-3 px-5 py-3")}>
            <span className="text-sm font-medium text-foreground">{st.name}</span>
            <Segmented
              name={`mark-${st.applicationId}`}
              value={marks[st.applicationId] ?? ""}
              onChange={(m) => setMarks((prev) => ({ ...prev, [st.applicationId]: m }))}
              ariaLabel={`Attendance for ${st.name}`}
              className="shrink-0"
              options={MARKS.map((m) => ({ value: m, label: m }))}
            />
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-4">
        {error && (
          <Notice tone="danger" className="w-full">
            {error}
          </Notice>
        )}
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" pending={pending}>
          Save attendance
        </Button>
      </div>
    </Form>
  );
}
