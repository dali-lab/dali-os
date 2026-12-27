import { ManageAssignments, ManageMaterials } from "~/education/components/ManageCourseContent";
import type { ManageOfferingData } from "~/education/lib/manage-offering.server";
import { CurriculumJourneyPanel } from "./CurriculumJourneyPanel";

export function CurriculumTab({ data }: { data: ManageOfferingData }) {
  const { offering, journey, pairableJourneys, materials, offeringFiles, workspaceDocs, favoriteIds, assignments, attendanceMatrix, collabToken, userName } = data;
  const sessions = offering.sessions.map((s) => ({ id: s.id, sequence: s.sequence }));
  return (
    <div className="flex flex-col gap-8">
      <CurriculumJourneyPanel journey={journey} pairableJourneys={pairableJourneys} />
      <ManageMaterials
        offeringId={offering.id}
        materials={materials}
        files={offeringFiles}
        workspaceDocs={workspaceDocs}
        sessions={sessions}
        favoriteIds={favoriteIds}
      />
      <ManageAssignments
        assignments={assignments}
        sessions={sessions}
        studentCount={attendanceMatrix.students.length}
        collabToken={collabToken}
        userName={userName}
      />
    </div>
  );
}
