import { prisma } from "~/lib/db.server";
import { resolvePhotoUrl } from "~/lib/photo";
import { buildGrid, type GridMenteeRow } from "~/mentorship/lib/mentor-grid.server";
import { getEnv } from "~/lib/env.server";
import { blocksToPlainText } from "~/mentorship/lib/note-preview";
import { readMentorNoteBlocks } from "~/mentorship/lib/note-body.server";
import { detailsKey, loadPairDetails, type PairGoal } from "~/mentorship/lib/pair-details.server";
import type { OneOnOne } from "~/mentorship/lib/one-on-one";
import type { Vibe } from "~/mentorship/lib/vibe";
import { canViewMentorNote, canViewMentorship } from "~/mentorship/lib/visibility";

export type MentorshipMode = "self" | "admin" | "public";

export type MentorshipPerson = {
  id: string;
  firstName: string;
  name: string;
  photoUrl: string | null;
  /** "Engineering · P3" — their level in the pairing's domain. */
  role: string;
  /** Self only: opens a Slack DM with them. */
  slackUrl: string | null;
};

export type MentorshipNoteRow = { id: string; weekOfIso: string; vibe: Vibe | null; text: string };

export type CurrentPairing = {
  pairId: string;
  person: MentorshipPerson;
  projectName: string;
  /** The first term these two were paired. */
  sinceTermCode: string;
  oneOnOne: OneOnOne | null;
  /** Weekly notes the mentor has written this term. */
  checkIns: number;
  /** The pairing's row of week cells, for the views that show check-ins. */
  row: GridMenteeRow | null;
  /** Admin only: the mentor's notes, newest first. */
  notes: MentorshipNoteRow[];
  /** Self only: the mentee's goals and the shared notepad. */
  goals: PairGoal[];
  sharedPageId: string | null;
};

export type PastPairing = { person: MentorshipPerson; projectName: string; termCode: string };

export type ProfileMentorship = {
  mode: MentorshipMode;
  termId: string | null;
  termCode: string | null;
  currentWeek: number | null;
  weekCount: number;
  /** The member's mentors this term, one entry per person. */
  mentors: CurrentPairing[];
  /** The member's mentees this term, when they mentor. */
  mentees: CurrentPairing[];
  pastMentors: PastPairing[];
  pastMentees: PastPairing[];
};

const NOTE_LIMIT = 10;

export function hasMentorship(m: ProfileMentorship): boolean {
  return m.mentors.length > 0 || m.mentees.length > 0 || m.pastMentors.length > 0 || m.pastMentees.length > 0;
}

export async function loadProfileMentorship({
  viewerId,
  targetId,
  mode,
  currentTerm,
}: {
  viewerId: string;
  targetId: string;
  mode: MentorshipMode;
  currentTerm: { id: string; startDate: Date } | null;
}): Promise<ProfileMentorship> {
  const pairs = await prisma.mentorshipPair.findMany({
    where: { OR: [{ mentorUserId: targetId }, { menteeUserId: targetId }] },
    select: {
      id: true,
      mentorUserId: true,
      menteeUserId: true,
      domainId: true,
      termId: true,
      term: { select: { id: true, code: true, startDate: true, endDate: true } },
      project: { select: { name: true } },
      domain: { select: { displayName: true } },
      mentor: { select: { id: true, firstName: true, lastName: true, photoUrl: true, slackUserId: true } },
      mentee: { select: { id: true, firstName: true, lastName: true, photoUrl: true, slackUserId: true } },
    },
  });
  const slackTeam = mode === "self" ? getEnv().SLACK_TEAM_ID : null;

  const counterpartIds = [...new Set(pairs.map((p) => (p.mentorUserId === targetId ? p.menteeUserId : p.mentorUserId)))];
  const [eligibilities, photos] = await Promise.all([
    prisma.domainEligibility.findMany({
      where: { userId: { in: counterpartIds } },
      select: { userId: true, domainId: true, level: true },
    }),
    Promise.all(
      [...new Map(pairs.flatMap((p) => [[p.mentor.id, p.mentor.photoUrl], [p.mentee.id, p.mentee.photoUrl]] as const))].map(
        async ([id, raw]) => [id, await resolvePhotoUrl(raw)] as const,
      ),
    ).then((rows) => new Map(rows)),
  ]);
  const levelOf = new Map(eligibilities.map((e) => [`${e.userId}:${e.domainId}`, e.level as string]));

  const personFor = (p: (typeof pairs)[number]): MentorshipPerson => {
    const u = p.mentorUserId === targetId ? p.mentee : p.mentor;
    const level = levelOf.get(`${u.id}:${p.domainId}`);
    return {
      id: u.id,
      firstName: u.firstName,
      name: `${u.firstName} ${u.lastName}`.trim(),
      photoUrl: photos.get(u.id) ?? null,
      role: level ? `${p.domain.displayName} · ${level}` : p.domain.displayName,
      slackUrl:
        slackTeam && u.slackUserId
          ? `https://slack.com/app_redirect?team=${encodeURIComponent(slackTeam)}&channel=${encodeURIComponent(u.slackUserId)}`
          : null,
    };
  };

  const current = pairs.filter((p) => p.termId === currentTerm?.id);
  const term = current[0]?.term ?? null;
  const ongoing = new Set(current.map((p) => `${p.mentorUserId}:${p.menteeUserId}`));
  const pastBefore = currentTerm?.startDate ?? new Date();
  const past = pairs
    .filter((p) => p.termId !== currentTerm?.id && p.term.startDate < pastBefore)
    .filter((p) => !ongoing.has(`${p.mentorUserId}:${p.menteeUserId}`))
    .sort((a, b) => b.term.startDate.getTime() - a.term.startDate.getTime());

  const showCells = mode !== "public";
  const grid =
    term && showCells
      ? await buildGrid({
          term,
          pairScope: { OR: [{ mentorUserId: targetId }, { menteeUserId: targetId }] },
          noteScope: mode === "admin" ? {} : { mentorId: targetId },
          viewerId,
        })
      : null;
  const rows = grid?.mentors.flatMap((g) => g.rows) ?? [];
  await markOpenable(viewerId, rows);
  const rowByPair = new Map(rows.map((r) => [r.pairId, r] as const));

  const people = current.map((p) => ({ mentorId: p.mentorUserId, menteeId: p.menteeUserId, termId: p.termId }));
  const details = mode === "public" ? new Map() : await loadPairDetails(people);

  const counts = term
    ? await prisma.mentorNote.groupBy({
        by: ["mentorId", "menteeId"],
        where: { termId: term.id, OR: [{ mentorId: targetId }, { menteeId: targetId }] },
        _count: { _all: true },
      })
    : [];
  const countOf = new Map(counts.map((c) => [`${c.mentorId}:${c.menteeId}`, c._count._all]));

  const notesByPair = new Map<string, MentorshipNoteRow[]>();
  if (mode === "admin" && term) {
    const notes = await prisma.mentorNote.findMany({
      where: { termId: term.id, OR: [{ mentorId: targetId }, { menteeId: targetId }] },
      orderBy: { weekOf: "desc" },
      select: { id: true, mentorId: true, menteeId: true, weekOf: true, vibe: true, pageId: true },
    });
    const kept = new Map<string, typeof notes>();
    for (const n of notes) {
      const k = `${n.mentorId}:${n.menteeId}`;
      const list = kept.get(k) ?? [];
      if (list.length < NOTE_LIMIT) list.push(n);
      kept.set(k, list);
    }
    for (const [k, list] of kept) {
      notesByPair.set(
        k,
        await Promise.all(
          list.map(async (n) => ({
            id: n.id,
            weekOfIso: n.weekOf.toISOString(),
            vibe: n.vibe as Vibe | null,
            text: blocksToPlainText(await readMentorNoteBlocks(n), 300),
          })),
        ),
      );
    }
  }

  const firstTerm = new Map<string, { code: string; start: Date }>();
  for (const p of pairs) {
    const k = `${p.mentorUserId}:${p.menteeUserId}`;
    const seen = firstTerm.get(k);
    if (!seen || p.term.startDate < seen.start) firstTerm.set(k, { code: p.term.code, start: p.term.startDate });
  }

  const toCurrent = (p: (typeof current)[number]): CurrentPairing => {
    const people = { mentorId: p.mentorUserId, menteeId: p.menteeUserId, termId: p.termId };
    const d = details.get(detailsKey(people));
    const isSelfView = mode === "self";
    return {
      pairId: p.id,
      person: personFor(p),
      projectName: p.project.name,
      sinceTermCode: firstTerm.get(`${p.mentorUserId}:${p.menteeUserId}`)?.code ?? p.term.code,
      oneOnOne: d?.oneOnOne ?? null,
      checkIns: countOf.get(`${p.mentorUserId}:${p.menteeUserId}`) ?? 0,
      row: rowByPair.get(p.id) ?? null,
      notes: notesByPair.get(`${p.mentorUserId}:${p.menteeUserId}`) ?? [],
      goals: isSelfView ? d?.goals ?? [] : [],
      sharedPageId: isSelfView ? d?.sharedPageId ?? null : null,
    };
  };
  const byName = (a: CurrentPairing, b: CurrentPairing) => a.person.name.localeCompare(b.person.name);
  const toPast = (p: (typeof past)[number]): PastPairing => ({
    person: personFor(p),
    projectName: p.project.name,
    termCode: p.term.code,
  });

  return {
    mode,
    termId: term?.id ?? null,
    termCode: term?.code ?? null,
    currentWeek: grid?.currentWeek ?? null,
    weekCount: grid?.weeks.length ?? 0,
    mentors: [...new Map(current.filter((p) => p.menteeUserId === targetId).map((p) => [p.mentorUserId, p])).values()]
      .map(toCurrent)
      .sort(byName),
    mentees: current.filter((p) => p.mentorUserId === targetId).map(toCurrent).sort(byName),
    pastMentors: past.filter((p) => p.menteeUserId === targetId).map(toPast),
    pastMentees: past.filter((p) => p.mentorUserId === targetId).map(toPast),
  };
}

/** Which check-in cells the viewer can open or start, by the same checks the
 *  note page and the create endpoint make, so no cell links to a 403. */
async function markOpenable(viewerId: string, rows: GridMenteeRow[]) {
  const cells = rows.flatMap((r) => r.cells);
  if (cells.length === 0) return;
  const area = await canViewMentorship(viewerId);
  const ids = cells.flatMap((c) => (c.noteId ? [c.noteId] : []));
  const notes =
    area && ids.length > 0
      ? await prisma.mentorNote.findMany({ where: { id: { in: ids } }, select: { id: true, mentorId: true, pageId: true } })
      : [];
  const allowed = await Promise.all(notes.map(async (n) => ((await canViewMentorNote(viewerId, n)) ? n.id : null)));
  const open = new Set(allowed.filter(Boolean));
  for (const c of cells) {
    if (c.noteId) c.canOpen = open.has(c.noteId);
    if (!area) c.canCreate = false;
  }
}
