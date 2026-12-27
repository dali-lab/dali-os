import { prisma } from "~/lib/db.server";
import type { OfferingType } from "~/education/lib/offering-type";
import { attendanceCopy, type AttendanceSummary } from "~/education/lib/session-time";
import { groupHistory, type HistoryGroup } from "./activity-history";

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

/** The Activity tab's History: projects joined, offerings taught and taken
 *  (only when the viewer may see education), and joining the lab. */
export async function loadActivityHistory({
  targetId,
  onboardedAt,
  education,
  agreements = [],
  linkAgreements = false,
}: {
  targetId: string;
  onboardedAt: Date | null;
  education: Education;
  /** Signed agreements, when the viewer may see compliance. */
  agreements?: Array<{ signatureId: string; bindingId: string; documentName: string; context: string; signedAt: string }>;
  /** The signed copy opens only for the person who signed it. */
  linkAgreements?: boolean;
}): Promise<HistoryGroup[]> {
  const [assignments, terms] = await Promise.all([
    prisma.projectAssignment.findMany({
      where: { userId: targetId },
      select: {
        id: true,
        level: true,
        createdAt: true,
        project: { select: { id: true, name: true } },
        domain: { select: { name: true } },
        term: { select: { code: true, startDate: true } },
      },
    }),
    prisma.term.findMany({ select: { code: true, sortKey: true, startDate: true, endDate: true } }),
  ]);

  const events = [
    ...assignments.map((a) => ({
      key: `project-${a.id}`,
      termCode: a.term.code,
      date: (a.createdAt > a.term.startDate ? a.createdAt : a.term.startDate).toISOString(),
      isDay: a.createdAt <= a.term.startDate,
      verb: "Joined",
      title: a.project.name,
      meta: `Project · ${a.domain.name}`,
      level: a.level as string,
      strong: true,
      assignmentId: a.id,
      href: `/projects/${a.project.id}`,
    })),
    ...agreements.map((a) => ({
      key: `signed-${a.signatureId}`,
      date: a.signedAt,
      verb: "Signed",
      title: a.documentName,
      meta: a.context || "Agreement",
      strong: false,
      ...(linkAgreements ? { href: `/sign/${a.bindingId}` } : {}),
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
    ...(education?.attended ?? []).map((o) => ({
      key: `took-${o.offeringId}`,
      date: o.startsAt?.toISOString() ?? null,
      verb: o.status === "Approved" ? "Took" : "Applied to",
      title: o.title,
      meta: [
        o.type,
        o.status !== "Approved" ? o.status : o.attendance.total > 0 ? attendanceCopy(o.attendance, "ratio") : null,
        o.certificateIssuedAt ? "Certificate" : null,
      ]
        .filter(Boolean)
        .join(" · "),
      strong: false,
    })),
    ...(education?.ceCredits ?? []).map((c) => ({
      key: `ce-${c.termCode}`,
      termCode: c.termCode,
      date: null,
      verb: "Earned",
      title: `${c.count} CE credit${c.count === 1 ? "" : "s"}`,
      meta: "Continuing education",
      strong: false,
    })),
    ...(onboardedAt
      ? [{ key: "joined-dali", date: onboardedAt.toISOString(), verb: "Joined", title: "DALI", meta: "Lab member", strong: true }]
      : []),
  ];

  return groupHistory(
    events,
    terms.map((t) => ({ code: t.code, sortKey: t.sortKey, startDate: t.startDate.toISOString(), endDate: t.endDate.toISOString() })),
  );
}
