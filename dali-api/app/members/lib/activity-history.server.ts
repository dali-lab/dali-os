import { prisma } from "~/lib/db.server";
import type { OfferingType } from "~/education/lib/offering-type";
import { attendanceCopy, type AttendanceSummary } from "~/education/lib/session-time";
import { groupHistory, termForDate, type HistoryGroup } from "./activity-history";
import type { JoinedLab } from "./joined-lab";

type Education = {
  attended: Array<{
    offeringId: string;
    title: string;
    type: OfferingType;
    startsAt: Date | null;
    status: string;
    attendance: AttendanceSummary;
    certificateIssuedAt: Date | null;
  }>;
  taught: Array<{ offeringId: string; title: string; type: OfferingType; termCode: string }>;
  ceCredits: Array<{ termCode: string; count: number }>;
} | null;

export async function loadActivityHistory({
  targetId,
  joined,
  education,
  agreements = [],
  now = new Date(),
}: {
  targetId: string;
  joined: JoinedLab | null;
  education: Education;
  /** Signed agreements, when the viewer may see compliance. */
  agreements?: Array<{ signatureId: string; documentName: string; context: string; signedAt: string; href?: string }>;
  now?: Date;
}): Promise<HistoryGroup[]> {
  const startedRole = { userId: targetId, term: { startDate: { lte: now } } };
  const [assignments, coreRows, domainLeadRows, technigalaRows, terms] = await Promise.all([
    prisma.projectAssignment.findMany({
      where: { userId: targetId },
      select: {
        id: true,
        level: true,
        createdAt: true,
        project: { select: { id: true, name: true } },
        domain: { select: { name: true } },
        term: { select: { code: true, startDate: true, endDate: true } },
      },
    }),
    prisma.coreAssignment.findMany({
      where: startedRole,
      select: { id: true, leadTitle: true, term: { select: { code: true } } },
      orderBy: [{ leadTitle: "asc" }, { id: "asc" }],
    }),
    prisma.domainLeadAssignment.findMany({
      where: startedRole,
      select: { domain: { select: { displayName: true } }, term: { select: { code: true } } },
      orderBy: { domain: { displayName: "asc" } },
    }),
    prisma.technigalaAssignment.findMany({
      where: startedRole,
      select: { id: true, term: { select: { code: true } } },
    }),
    prisma.term.findMany({ select: { code: true, sortKey: true, startDate: true, endDate: true } }),
  ]);

  const historyTerms = terms.map((t) => ({
    code: t.code,
    sortKey: t.sortKey,
    startDate: t.startDate.toISOString(),
    endDate: t.endDate.toISOString(),
  }));

  const ledByTerm = new Map<string, string[]>();
  for (const d of domainLeadRows) {
    ledByTerm.set(d.term.code, [...(ledByTerm.get(d.term.code) ?? []), d.domain.displayName]);
  }

  const events = [
    ...assignments.map((a) => ({
      key: `project-${a.id}`,
      termCode: a.term.code,
      // A term start is a calendar day, so it goes as one and never shifts with the reader's time zone.
      date: a.createdAt > a.term.startDate && a.createdAt <= a.term.endDate ? a.createdAt.toISOString() : a.term.startDate.toISOString().slice(0, 10),
      verb: "Joined",
      title: a.project.name,
      meta: `Project · ${a.domain.name}`,
      level: a.level as string,
      strong: true,
      assignmentId: a.id,
      href: `/projects/${a.project.id}`,
    })),
    ...coreRows.map((c) => ({
      key: `core-${c.id}`,
      termCode: c.term.code,
      date: null,
      verb: "Served on",
      title: "Core",
      meta: c.leadTitle && c.leadTitle !== "Core" ? c.leadTitle : "Lab role",
      strong: true,
    })),
    ...[...ledByTerm].map(([termCode, names]) => ({
      key: `domain-lead-${termCode}`,
      termCode,
      date: null,
      verb: "Led",
      title: names.length === 1 ? names[0] : `${names.length} domains`,
      meta: names.length === 1 ? "Domain lead" : `Domain lead · ${names.join(", ")}`,
      strong: true,
    })),
    ...technigalaRows.map((t) => ({
      key: `technigala-${t.id}`,
      termCode: t.term.code,
      date: null,
      verb: "Supported",
      title: "Technigala",
      meta: "Lab role",
      strong: true,
    })),
    ...agreements.map((a) => ({
      key: `signed-${a.signatureId}`,
      date: a.signedAt,
      verb: "Signed",
      title: a.documentName,
      meta: a.context || "Agreement",
      strong: false,
      href: a.href,
    })),
    ...(education?.taught ?? []).map((o) => ({
      key: `taught-${o.offeringId}`,
      termCode: o.termCode,
      date: null,
      verb: "Taught",
      title: o.title,
      meta: o.type,
      strong: false,
      href: `/education/${o.offeringId}`,
    })),
    ...(education?.attended ?? []).map((o) => {
      const took = o.status === "Approved" && o.startsAt !== null && o.startsAt <= now;
      return {
        key: `took-${o.offeringId}`,
        date: o.startsAt?.toISOString() ?? null,
        verb: took ? "Took" : "Applied to",
        title: o.title,
        meta: [
          o.type,
          took ? o.attendance.total > 0 && attendanceCopy(o.attendance, "ratio") : o.status,
          took && o.certificateIssuedAt && "Certificate",
        ]
          .filter(Boolean)
          .join(" · "),
        strong: false,
        href: `/education/${o.offeringId}`,
      };
    }),
    ...(education?.ceCredits ?? []).map((c) => ({
      key: `ce-${c.termCode}`,
      termCode: c.termCode,
      date: null,
      verb: "Earned",
      title: `${c.count} CE credit${c.count === 1 ? "" : "s"}`,
      meta: "Continuing education",
      strong: false,
    })),
    ...(joined
      ? [{
          key: "joined-dali",
          termCode: termForDate(joined.at.toISOString(), historyTerms)?.code,
          date: joined.termOnly ? null : joined.at.toISOString(),
          verb: "Joined",
          title: "DALI",
          meta: "Lab member",
          strong: true,
        }]
      : []),
  ];

  return groupHistory(events, historyTerms);
}
