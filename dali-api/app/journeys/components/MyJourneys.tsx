import { Link } from "react-router";
import { SectionHeading } from "~/components/SectionHeading";
import { StatusTag } from "~/components/ui/Pill";
import { journeyTitle } from "~/journeys/lib/journey";
import type { MyJourney } from "~/journeys/lib/journeys.server";
import { editPath, journeyPath } from "~/journeys/lib/paths";

export function MyJourneys({ journeys }: { journeys: MyJourney[] }) {
  return (
    <section className="flex flex-col gap-2">
      <SectionHeading id="my-journeys-heading" title="My journeys" count={journeys.length} />
      {journeys.length === 0 ? (
        <p className="text-sm text-muted-foreground">Journeys you own or can edit show up here.</p>
      ) : (
        <ul aria-labelledby="my-journeys-heading" className="overflow-hidden rounded-os-card border border-border bg-card">
          {journeys.map((j) => (
            <li key={j.id} className="border-b border-border last:border-b-0">
              <Link
                to={j.isPublished ? journeyPath(j.domain.slug, j.id) : editPath(j.domain.slug, j.id)}
                className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-os-hover"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-foreground">{journeyTitle(j)}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {j.domain.name}, {j.role}
                  </span>
                </span>
                <StatusTag word={j.isPublished ? "Live" : "Draft"} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
