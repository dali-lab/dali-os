import { vi } from "vitest";

export type FakeRow = { userId: string; occurrenceStart: Date; status: string | null; late: boolean; source: string | null };
export type FakeLog = { scheduledMeetingId: string; occurrenceStart: Date; userId: string; kind: string; sentAt: Date };

const same = (a: Date, b: Date) => a.getTime() === b.getTime();

export function fakeAttendanceDb(prisma: Record<string, Record<string, unknown>>) {
  const state = {
    rows: [] as FakeRow[],
    logs: [] as FakeLog[],
    pending: [] as { userId: string; occurrenceStart: Date }[],
    waiting: [] as Record<string, unknown>[],
    users: [] as { id: string; firstName: string; lastName: string; timeZone: string | null }[],
    logMeeting: undefined as unknown,
  };

  const logMatches = (log: FakeLog, where: Record<string, any>) =>
    (!where.scheduledMeetingId || log.scheduledMeetingId === where.scheduledMeetingId) &&
    (!where.occurrenceStart || same(log.occurrenceStart, where.occurrenceStart)) &&
    (!where.userId || log.userId === where.userId) &&
    (!where.kind ||
      (typeof where.kind === "string" ? log.kind === where.kind : (where.kind.in as string[]).includes(log.kind)));

  prisma.meetingAttendance = {
    findMany: vi.fn(async ({ where }: any) =>
      state.rows
        .filter(
          (r) =>
            same(r.occurrenceStart, where.occurrenceStart) &&
            (where.status === undefined || r.status === where.status) &&
            (where.source === undefined || r.source === where.source),
        )
        .map((r) => ({ ...r })),
    ),
  };
  prisma.meetingExcuseRequest = {
    findMany: vi.fn(async ({ where }: any) =>
      where.occurrenceStart instanceof Date
        ? state.pending.filter((p) => same(p.occurrenceStart, where.occurrenceStart)).map((p) => ({ userId: p.userId }))
        : state.waiting,
    ),
  };
  prisma.meetingReminderLog = {
    findFirst: vi.fn(async ({ where }: any) => state.logs.find((l) => logMatches(l, where)) ?? null),
    findMany: vi.fn(async ({ where }: any) =>
      state.logs.filter((l) => l.kind === where.kind).map((l) => ({ ...l, meeting: state.logMeeting })),
    ),
    create: vi.fn(async ({ data }: any) => {
      if (state.logs.some((l) => logMatches(l, data))) throw Object.assign(new Error("dup"), { code: "P2002" });
      state.logs.push({ ...data, sentAt: new Date() });
      return data;
    }),
    deleteMany: vi.fn(async ({ where }: any) => {
      const before = state.logs.length;
      state.logs = state.logs.filter((l) => !logMatches(l, where));
      return { count: before - state.logs.length };
    }),
  };
  (prisma.user as Record<string, unknown>).findMany = vi.fn(async ({ where }: any) =>
    state.users.filter((u) => (where.id.in as string[]).includes(u.id)),
  );

  const setStatus = vi.fn(async (input: any) => {
    let row = state.rows.find((r) => r.userId === input.userId && same(r.occurrenceStart, input.occurrenceStart));
    if (!row) {
      row = { userId: input.userId, occurrenceStart: input.occurrenceStart, status: null, late: false, source: null };
      state.rows.push(row);
    }
    if (input.expectedStatus !== undefined && row.status !== input.expectedStatus) {
      return { kind: "conflict", current: row };
    }
    row.status = input.status;
    row.source = input.source;
    return { kind: "ok", row, changed: true };
  });

  return { state, setStatus };
}
