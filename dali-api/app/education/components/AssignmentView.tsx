import { PageTitle } from "~/components/PageTitle";
import { AssignmentWorkArea } from "~/education/components/AssignmentWorkArea";
import { formatDeadline } from "~/lib/display";
import type { OfferingSurface } from "~/education/lib/offering-surface";

type AssignmentViewProps = {
  surface: OfferingSurface;
  assignment: Parameters<typeof AssignmentWorkArea>[0]["assignment"] & { title: string; dueAt?: string | Date | null };
  submission: Parameters<typeof AssignmentWorkArea>[0]["submission"];
  canSubmit: boolean;
  collabToken: Parameters<typeof AssignmentWorkArea>[0]["collabToken"];
  userName: string;
};

export function AssignmentView({
  surface,
  assignment,
  submission,
  canSubmit,
  collabToken,
  userName,
}: AssignmentViewProps) {
  const portal = surface.kind === "portal";
  return (
    <div className={portal ? "w-full px-4 sm:px-6 py-8 flex flex-col gap-4" : "flex flex-col gap-4"}>
      <header>
        <PageTitle>{assignment.title}</PageTitle>
        <p className="text-sm text-muted-foreground mt-1">
          {assignment.dueAt
            ? `Due ${formatDeadline(assignment.dueAt)}`
            : "No due date"}
        </p>
      </header>
      <AssignmentWorkArea
        key={assignment.id}
        assignment={assignment}
        submission={submission}
        canSubmit={canSubmit}
        collabToken={collabToken}
        userName={userName}
      />
    </div>
  );
}
