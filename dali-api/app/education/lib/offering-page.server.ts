import type { EduApplicationStatus } from "~/generated/prisma/enums";
import { collabDocToHtml } from "~/collab/export";
import { getOfferingDetail, registrationOpen } from "~/education/lib/offerings.server";

type Detail = NonNullable<Awaited<ReturnType<typeof getOfferingDetail>>>;

export async function offeringPageData(
  offering: Detail,
  myStatus: EduApplicationStatus | null,
  isManager: boolean,
  canViewMaterials = false,
) {
  const open = registrationOpen(offering);
  return {
    offering: {
      id: offering.id,
      title: offering.title,
      type: offering.type,
      status: offering.status,
      coverSrc: offering.coverSrc,
      photos: offering.photos,
      registrationClosesAt: offering.registrationClosesAt,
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
    isManager,
    canViewMaterials,
    signUpsOpen: open,
    canApply: open && (myStatus === null || myStatus === "Withdrawn" || myStatus === "Submitted"),
  };
}
