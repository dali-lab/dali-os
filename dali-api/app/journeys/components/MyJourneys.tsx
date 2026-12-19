import { Link } from "react-router";
import { Card } from "~/components/ui/Card";
import { Pill } from "~/components/ui/Pill";
import { journeyTitle } from "~/journeys/lib/journey";
import type { MyJourney } from "~/journeys/lib/journeys.server";
import { editPath, journeyPath } from "~/journeys/lib/paths";

export function MyJourneys({ journeys }: { journeys: MyJourney[] }) {
  return (
    <Card className="p-4">
      <h2 id="my-journeys-heading" className="flex items-center gap-2 font-heading text-base font-semibold text-foreground">
        My journeys
        <span className="text-sm font-normal text-os-muted">{journeys.length}</span>
      </h2>
      {journeys.length === 0 ? (
        <p className="mt-2 text-sm text-os-grey">Journeys you own or can edit show up here.</p>
      ) : (
        <ul aria-labelledby="my-journeys-heading" className="mt-3 flex flex-col gap-1">
          {journeys.map((j) => (
            <li key={j.id}>
              <Link
                to={j.isPublished ? journeyPath(j.domain.slug, j.id) : editPath(j.domain.slug, j.id)}
                className="flex flex-col gap-1 rounded-os-item px-2 py-2 transition-colors hover:bg-os-hover"
              >
                <span className="truncate text-sm font-medium text-foreground">{journeyTitle(j)}</span>
                <span className="flex items-center gap-2 text-xs text-os-grey">
                  <span className="truncate">{j.domain.name}</span>
                  <Pill size="xs" dot={j.isPublished ? "success" : "warning"}>{j.isPublished ? "Published" : "Draft"}</Pill>
                  <span className="ml-auto shrink-0">{j.role === "owner" ? "Owner" : "Editor"}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
