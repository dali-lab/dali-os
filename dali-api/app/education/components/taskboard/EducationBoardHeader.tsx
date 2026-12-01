import { Avatar } from "~/components/ui/Avatar";
import { Tooltip } from "~/components/ui/floating";
import { OsPageHeader } from "~/components/os-section";

export type BoardInstructor = { id: string; name: string; photoUrl: string | null };

export function teamLine(termCode: string | null, instructorCount: number): string {
  const team = `Team: ${instructorCount} ${instructorCount === 1 ? "instructor" : "instructors"} and Core`;
  return termCode ? `Term ${termCode} · ${team}` : team;
}

export function EducationBoardHeader({
  termCode,
  instructors,
}: {
  termCode: string | null;
  instructors: BoardInstructor[];
}) {
  return (
    <OsPageHeader
      title="Taskboard"
      description={
        <span className="inline-flex flex-wrap items-center gap-2">
          <span>{teamLine(termCode, instructors.length)}</span>
          {instructors.length > 0 && (
            <Tooltip content={instructors.map((i) => i.name).join(", ")}>
              <span className="inline-flex -space-x-1" data-testid="education-team-avatars">
                {instructors.slice(0, 5).map((i) => (
                  <Avatar key={i.id} name={i.name} photoUrl={i.photoUrl} size="xs" />
                ))}
              </span>
            </Tooltip>
          )}
        </span>
      }
    />
  );
}
