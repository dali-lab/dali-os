import { prisma } from "~/lib/db.server";
import { listUpcomingMeetings } from "~/calendar/lib/upcoming-meetings-list.server";
import { meetingOccurrenceHref } from "~/calendar/lib/meeting-href";
import { fullName } from "~/lib/display";
import { resolvePhotoUrl } from "~/lib/photo";
import { LAB_MEMBER_WHERE } from "~/lib/prisma-shapes";
import type { OpenToChoices } from "~/members/lib/open-to";
import type { TermGap, TimelineEvent, TimelineProjects, ProjectPeer } from "~/components/home/timeline/term-timeline";

export const TIMELINE_EVENT_LIMIT = 3;
const DALI_WINDOW_DAYS = 90;
const FACES_SHOWN = 3;

export async function loadHomeEvents(
  viewer: { id: string; hasAlumniView: boolean },
  now: Date = new Date(),
): Promise<TimelineEvent[]> {
  const [rows, meetings, me] = await Promise.all([
    prisma.communityEvent.findMany({
      where: {
        cancelledAt: null,
        endsAt: { gte: now },
        ...(viewer.hasAlumniView ? {} : { audience: "alumni_and_students" }),
      },
      orderBy: { startsAt: "asc" },
      take: TIMELINE_EVENT_LIMIT,
      select: {
        id: true,
        title: true,
        startsAt: true,
        online: true,
        placeName: true,
        host: { select: { firstName: true, lastName: true } },
        rsvps: {
          orderBy: { createdAt: "asc" },
          select: {
            userId: true,
            user: { select: { classYear: true, firstName: true, lastName: true, photoUrl: true } },
          },
        },
      },
    }),
    listUpcomingMeetings(viewer.id, now, new Date(now.getTime() + DALI_WINDOW_DAYS * 86_400_000)),
    prisma.user.findUnique({ where: { id: viewer.id }, select: { classYear: true } }),
  ]);

  const alumni = await Promise.all(rows.map(async (r): Promise<TimelineEvent> => {
    const others = r.rsvps.filter((g) => g.userId !== viewer.id);
    return {
      id: r.id,
      source: "alumni",
      title: r.title,
      startsAt: r.startsAt.toISOString(),
      hostName: fullName(r.host) || null,
      location: r.online ? "Online" : r.placeName,
      goingCount: r.rsvps.length,
      classmates:
        me?.classYear == null ? 0 : others.filter((g) => g.user.classYear === me.classYear).length,
      viewerGoing: r.rsvps.some((g) => g.userId === viewer.id),
      attendees: await Promise.all(
        others.slice(0, FACES_SHOWN).map(async (g) => ({
          id: g.userId,
          name: fullName(g.user) || "Member",
          photoUrl: await resolvePhotoUrl(g.user.photoUrl),
        })),
      ),
      href: null,
    };
  }));

  const dali = meetings
    .filter((m) => m.source === "dali")
    .map(
      (m): TimelineEvent => ({
        id: `dali:${m.id}:${m.occurrenceStart}`,
        source: "dali",
        title: m.title,
        startsAt: m.startsAt,
        hostName: null,
        location: m.location ?? (m.meetingUrl ? "Online" : null),
        goingCount: m.attendeeCount,
        classmates: 0,
        viewerGoing: false,
        attendees: [],
        href: meetingOccurrenceHref(m.id, m.occurrenceStart),
      }),
    );

  return [...alumni, ...dali]
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .slice(0, TIMELINE_EVENT_LIMIT);
}

export async function loadTermProjects(userId: string, termId: string): Promise<TimelineProjects> {
  const [count, mine] = await Promise.all([
    prisma.projectTerm.count({ where: { termId } }),
    prisma.projectAssignment.findFirst({
      where: { userId, termId: { not: termId }, project: { projectTerms: { some: { termId } } } },
      orderBy: { createdAt: "desc" },
      select: { project: { select: { name: true } } },
    }),
  ]);
  return { count, oldProject: mine?.project.name ?? null };
}

export async function loadTermGap(now: Date = new Date()): Promise<TermGap | null> {
  const [next, last] = await Promise.all([
    prisma.term.findFirst({ where: { startDate: { gt: now } }, orderBy: { startDate: "asc" }, select: { code: true, startDate: true } }),
    prisma.term.findFirst({ where: { endDate: { lt: now } }, orderBy: { endDate: "desc" }, select: { code: true } }),
  ]);
  if (!next) return null;
  return { next: next.code, nextStarts: next.startDate.toISOString(), last: last?.code ?? null };
}

export const PROJECT_PEER_LIMIT = 3;

export async function loadProjectPeers(userId: string): Promise<ProjectPeer[]> {
  const mine = await prisma.projectAssignment.findMany({
    where: { userId, project: { kind: "Standard" } },
    select: { projectId: true, termId: true },
  });
  if (mine.length === 0) return [];
  const sameTerm = new Set(mine.map((a) => `${a.projectId}:${a.termId}`));
  const rows = await prisma.projectAssignment.findMany({
    where: {
      userId: { not: userId },
      projectId: { in: [...new Set(mine.map((a) => a.projectId))] },
      user: LAB_MEMBER_WHERE,
    },
    orderBy: { term: { sortKey: "desc" } },
    select: {
      projectId: true,
      termId: true,
      project: { select: { name: true } },
      term: { select: { code: true } },
      user: { select: { id: true, firstName: true, lastName: true, classYear: true, currentLocationCity: true } },
    },
  });
  const ranked = [...rows].sort(
    (a, b) => Number(sameTerm.has(`${b.projectId}:${b.termId}`)) - Number(sameTerm.has(`${a.projectId}:${a.termId}`)),
  );
  const seen = new Set<string>();
  const peers: ProjectPeer[] = [];
  for (const r of ranked) {
    if (seen.has(r.user.id)) continue;
    seen.add(r.user.id);
    peers.push({
      id: r.user.id,
      name: fullName(r.user),
      classYear: r.user.classYear,
      city: r.user.currentLocationCity,
      project: r.project.name,
      term: r.term.code,
      sameTerm: sameTerm.has(`${r.projectId}:${r.termId}`),
    });
    if (peers.length === PROJECT_PEER_LIMIT) break;
  }
  return peers;
}

export async function loadOpenTo(userId: string): Promise<OpenToChoices> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      openToCoffeeChats: true,
      openToResumeReviews: true,
      openToPortfolioReviews: true,
      openToMentoring: true,
      openToSpeaking: true,
    },
  });
  return {
    coffeeChats: u?.openToCoffeeChats ?? false,
    resumeReviews: Boolean(u?.openToResumeReviews || u?.openToPortfolioReviews),
    mentoring: u?.openToMentoring ?? false,
    speaking: u?.openToSpeaking ?? false,
  };
}
