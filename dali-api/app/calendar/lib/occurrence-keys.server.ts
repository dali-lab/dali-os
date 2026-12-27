import type { EventTx } from "~/lib/events/emit.server";

export const OCCURRENCE_KEYED = [
  { model: "MeetingAttendance", keyColumn: "occurrenceStart", meetingColumn: "scheduledMeetingId" },
  { model: "MeetingAttendanceChange", keyColumn: "occurrenceStart", meetingColumn: "scheduledMeetingId" },
  { model: "MeetingExcuseRequest", keyColumn: "occurrenceStart", meetingColumn: "scheduledMeetingId" },
  { model: "TimeEntry", keyColumn: "occurrenceStart", meetingColumn: "scheduledMeetingId" },
  { model: "MeetingRecording", keyColumn: "occurrenceStart", meetingColumn: "scheduledMeetingId" },
  { model: "MeetingReminderLog", keyColumn: "occurrenceStart", meetingColumn: "scheduledMeetingId" },
  { model: "Notification", keyColumn: "occurrenceStart", meetingColumn: "scheduledMeetingId" },
  { model: "DisplayScanSession", keyColumn: "occurrenceStart", meetingColumn: "scheduledMeetingId" },
  { model: "MeetingException", keyColumn: "originalStart", meetingColumn: "scheduledMeetingId" },
  { model: "Page", keyColumn: "meetingOccurrenceStart", meetingColumn: "meetingNoteId" },
] as const;

export async function occurrenceKeysOf(
  meetingId: string,
  db: { $queryRawUnsafe: <T>(query: string, ...values: unknown[]) => Promise<T> },
): Promise<number[]> {
  const sql = OCCURRENCE_KEYED.map(
    ({ model, keyColumn, meetingColumn }) => `SELECT "${keyColumn}" AS "k" FROM "${model}" WHERE "${meetingColumn}" = $1 AND "${keyColumn}" IS NOT NULL`,
  ).join(" UNION ");
  const rows = await db.$queryRawUnsafe<{ k: Date }[]>(sql, meetingId);
  return rows.map((r) => r.k.getTime());
}

export type RekeyOp =
  | { kind: "shift"; ms: number; from?: Date }
  | { kind: "move"; toMeetingId: string; fromKey: Date; shiftMs?: number }
  | { kind: "snap"; from: Date; to: Date };

const PARK_MS = 100 * 365 * 24 * 60 * 60_000;

const interval = (ms: number) => `${ms} milliseconds`;

// A shift runs in two hops because the unique keys are checked row by row:
// moving a weekly meeting a week later would land week 1 on week 2 before
// week 2 had moved. The first hop parks every key far past anything real.
export async function rekeyOccurrences(meetingId: string, op: RekeyOp, tx: EventTx): Promise<void> {
  if (op.kind === "shift") {
    if (op.ms === 0) return;
    const from = op.from?.toISOString() ?? null;
    const hops = [
      { shift: interval(PARK_MS), floor: from },
      { shift: interval(op.ms - PARK_MS), floor: from && new Date(op.from!.getTime() + PARK_MS).toISOString() },
    ];
    for (const hop of hops) {
      for (const { model, keyColumn, meetingColumn } of OCCURRENCE_KEYED) {
        await tx.$executeRawUnsafe(
          `UPDATE "${model}" SET "${keyColumn}" = "${keyColumn}" + $1::interval WHERE "${meetingColumn}" = $2 AND ($3::timestamp IS NULL OR "${keyColumn}" >= $3::timestamp)`,
          hop.shift,
          meetingId,
          hop.floor,
        );
      }
    }
    return;
  }
  if (op.kind === "snap") {
    for (const { model, keyColumn, meetingColumn } of OCCURRENCE_KEYED) {
      await tx.$executeRawUnsafe(
        `UPDATE "${model}" SET "${keyColumn}" = $1::timestamp WHERE "${meetingColumn}" = $2 AND "${keyColumn}" = $3::timestamp`,
        op.to.toISOString(),
        meetingId,
        op.from.toISOString(),
      );
    }
    return;
  }
  for (const { model, keyColumn, meetingColumn } of OCCURRENCE_KEYED) {
    await tx.$executeRawUnsafe(
      `UPDATE "${model}" SET "${meetingColumn}" = $1, "${keyColumn}" = "${keyColumn}" + $2::interval WHERE "${meetingColumn}" = $3 AND "${keyColumn}" >= $4::timestamp`,
      op.toMeetingId,
      interval(op.shiftMs ?? 0),
      meetingId,
      op.fromKey.toISOString(),
    );
  }
}
