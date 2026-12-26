import type { EduApplicationStatus } from "~/generated/prisma/enums";
import { collabDocToHtml } from "~/collab/export";
import { certificateRule, sessionsForCertificate } from "~/education/lib/completion-rule";
import { getOfferingDetail, registrationOpen } from "~/education/lib/offerings.server";

type Detail = NonNullable<Awaited<ReturnType<typeof getOfferingDetail>>>;

/** What the header of every version of the course page needs. */
export function courseHeaderData(offering: Omit<Detail, "coverSrc" | "photos"> & { coverSrc: string | null }) {
  return {
    id: offering.id,
    title: offering.title,
    type: offering.type,
    iconEmoji: offering.iconEmoji,
    coverSrc: offering.coverSrc,
    status: offering.status,
    closedOutAt: offering.closedOutAt,
    registrationOpensAt: offering.registrationOpensAt,
    registrationClosesAt: offering.registrationClosesAt,
    endsAt: offering.endsAt,
    capacity: offering.capacity,
    approvedCount: offering.approvedCount,
    certificate: certificateRule(offering),
    sessionsForCertificate: sessionsForCertificate(offering, offering.sessions.length),
    sessions: offering.sessions.map((s) => ({ datetime: s.datetime, endsAt: s.endsAt, location: s.location })),
  };
}

export type CourseHeaderData = ReturnType<typeof courseHeaderData>;

export async function offeringPageData(
  offering: Detail,
  myStatus: EduApplicationStatus | null,
  isManager: boolean,
  waitlistRank: number | null = null,
  now = new Date(),
) {
  const open = registrationOpen(offering, now);
  const opensLater = offering.status === "Published" && offering.registrationOpensAt > now;
  return {
    offering: {
      id: offering.id,
      title: offering.title,
      type: offering.type,
      status: offering.status,
      coverSrc: offering.coverSrc,
      photos: offering.photos,
      registrationOpensAt: offering.registrationOpensAt,
      registrationClosesAt: offering.registrationClosesAt,
      requiresReview: offering.requiresReview,
      sessions: offering.sessions.map((s) => ({
        id: s.id,
        sequence: s.sequence,
        title: s.title,
        datetime: s.datetime,
        endsAt: s.endsAt,
        location: s.location,
      })),
      instructors: offering.instructors,
    },
    descriptionHtml: offering.descriptionDocId ? await collabDocToHtml(offering.descriptionDocId) : "",
    myStatus,
    myWaitlistRank: myStatus === "Waitlisted" ? waitlistRank : null,
    isManager,
    signUpsOpen: open,
    opensAt: opensLater ? offering.registrationOpensAt : null,
    now: now.toISOString(),
    canApply: open && (myStatus === null || myStatus === "Withdrawn" || myStatus === "Submitted"),
  };
}
