import { prisma } from "~/lib/db.server";
import { APPLICATION_TZ, ymdFromDate } from "~/lib/timezone";
import { cachedTerms } from "~/lib/reference-cache.server";
import { cancelScheduledMeeting, canCancelMeeting } from "~/calendar/lib/scheduled-meeting.server";
import {
  describeCadence,
  formatDay,
  keepThroughFor,
  planSeriesEnd,
  snoozeUntil,
  termForStart,
  termYmd,
  type EndChoice,
  type EndChoicePreview,
  type EndSeriesPreview,
  type LockedOccurrence,
} from "~/calendar/lib/series-end";

type Failure = { ok: false; error: string; status: number };

const dayLabel = (d: Date, withWeekday = true) => formatDay(ymdFromDate(d, APPLICATION_TZ), withWeekday);

async function loadSeries(meetingId: string, actorUserId: string) {
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: meetingId },
    select: {
      id: true,
      title: true,
      organizerId: true,
      isCoreMeeting: true,
      status: true,
      selectedAt: true,
      recurrenceRule: true,
      participantUserIds: true,
      exceptions: { where: { cancelled: true }, select: { originalStart: true } },
      notePages: { select: { meetingOccurrenceStart: true } },
      recordings: { select: { occurrenceStart: true } },
      attendance: {
        where: { OR: [{ present: true }, { markedAt: { not: null } }] },
        select: { occurrenceStart: true },
      },
    },
  });
  if (!meeting || meeting.status === "Cancelled") return { ok: false, error: "Not found", status: 404 } as Failure;
  if (!(await canCancelMeeting(meeting.organizerId, actorUserId, true))) {
    return { ok: false, error: "Only the organizer can end this series", status: 403 } as Failure;
  }
  if (!meeting.recurrenceRule || !meeting.selectedAt) {
    return { ok: false, error: "This meeting does not repeat", status: 400 } as Failure;
  }
  const locked: LockedOccurrence[] = [
    ...meeting.attendance.map((a) => ({ at: a.occurrenceStart, reason: "attendance marked" as const })),
    ...meeting.recordings.flatMap((r) => (r.occurrenceStart ? [{ at: r.occurrenceStart, reason: "a recording" as const }] : [])),
    ...meeting.notePages.flatMap((n) => (n.meetingOccurrenceStart ? [{ at: n.meetingOccurrenceStart, reason: "notes" as const }] : [])),
  ];
  return { ok: true as const, meeting: { ...meeting, recurrenceRule: meeting.recurrenceRule, selectedAt: meeting.selectedAt }, locked };
}

function planFor(
  loaded: { meeting: { recurrenceRule: string; selectedAt: Date; exceptions: { originalStart: Date }[] }; locked: LockedOccurrence[] },
  choice: EndChoice,
  termEndYmd: string | null,
  dateYmd: string | null,
  now: Date,
) {
  const keepThrough = keepThroughFor(choice, { termEndYmd, todayYmd: ymdFromDate(now, APPLICATION_TZ), dateYmd });
  if (!keepThrough) return null;
  return planSeriesEnd({
    rule: loaded.meeting.recurrenceRule,
    start: loaded.meeting.selectedAt,
    cancelledStarts: loaded.meeting.exceptions.map((e) => e.originalStart),
    keepThrough,
    locked: loaded.locked,
  });
}

export async function previewEndSeries(
  meetingId: string,
  actorUserId: string,
  input: { date?: string | null; now?: Date },
): Promise<{ ok: true; preview: EndSeriesPreview } | Failure> {
  const loaded = await loadSeries(meetingId, actorUserId);
  if (!loaded.ok) return loaded;
  const { meeting } = loaded;
  const now = input.now ?? new Date();
  const term = termForStart(await cachedTerms(), ymdFromDate(meeting.selectedAt, APPLICATION_TZ));
  const termEndYmd = term ? termYmd(term.endDate) : null;
  const choices: EndChoice[] = [...(term ? (["term"] as const) : []), "today", ...(input.date ? (["date"] as const) : [])];
  const options = choices.map((choice): EndChoicePreview => {
    const plan = planFor(loaded, choice, termEndYmd, input.date ?? null, now);
    return {
      choice,
      lastLabel: plan?.lastBeforeChoice ? dayLabel(plan.lastBeforeChoice) : null,
      bumpedLabel: plan?.bumpedTo ? dayLabel(plan.bumpedTo, false) : null,
      bumpReason: plan?.bumpReason ?? null,
      nothingToEnd: !plan || plan.firstRemoved === null || plan.lastKept === null,
    };
  });
  return {
    ok: true,
    preview: {
      title: meeting.title,
      isCoreMeeting: meeting.isCoreMeeting,
      repeatLabel: describeCadence(meeting.recurrenceRule, meeting.selectedAt).label,
      sinceLabel: dayLabel(meeting.selectedAt, false),
      guestCount: new Set([meeting.organizerId, ...meeting.participantUserIds]).size,
      termCode: term?.code ?? null,
      options,
    },
  };
}

export async function endSeries(
  meetingId: string,
  actorUserId: string,
  input: { choice: EndChoice; date?: string | null; now?: Date },
): Promise<{ ok: true } | Failure> {
  const loaded = await loadSeries(meetingId, actorUserId);
  if (!loaded.ok) return loaded;
  const now = input.now ?? new Date();
  const term = termForStart(await cachedTerms(), ymdFromDate(loaded.meeting.selectedAt, APPLICATION_TZ));
  if (input.choice === "term" && !term) return { ok: false, error: "No term covers this series", status: 400 };
  if (input.choice === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(input.date ?? "")) {
    return { ok: false, error: "Pick an end date", status: 400 };
  }
  const plan = planFor(loaded, input.choice, term ? termYmd(term.endDate) : null, input.date ?? null, now);
  if (!plan) return { ok: false, error: "Could not work out the end of this series", status: 400 };
  if (!plan.lastKept) return { ok: false, error: "That date is before the first meeting", status: 400 };
  if (!plan.firstRemoved) return { ok: false, error: "This series already ends by then", status: 400 };
  const result = await cancelScheduledMeeting(meetingId, actorUserId, {
    allowCore: true,
    scope: "following",
    occurrenceStart: plan.firstRemoved.toISOString(),
  });
  return result.ok ? { ok: true } : result;
}

export async function snoozeEndNotice(
  meetingId: string,
  actorUserId: string,
  now: Date = new Date(),
): Promise<{ ok: true; until: Date } | Failure> {
  const loaded = await loadSeries(meetingId, actorUserId);
  if (!loaded.ok) return loaded;
  const until = snoozeUntil(await cachedTerms(), now);
  await prisma.scheduledMeeting.update({ where: { id: meetingId }, data: { endNoticeSnoozedUntil: until } });
  return { ok: true, until };
}
