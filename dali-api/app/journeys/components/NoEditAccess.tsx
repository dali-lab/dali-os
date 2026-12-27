import { PageTitle } from "~/components/PageTitle";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Lock } from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { buttonClasses } from "~/components/ui/Button";
import type { JourneyCollaborator } from "~/journeys/lib/journeys.server";

export function NoEditAccess({
  journeyName,
  owners,
  backHref,
  viewHref,
  duplicate,
}: {
  journeyName: string;
  owners: JourneyCollaborator[];
  backHref: string;
  viewHref?: string;
  duplicate?: ReactNode;
}) {
  return (
    <div className="max-w-md">
      <Lock className="size-icon-xl text-os-muted" aria-hidden />
      <PageTitle className="mt-4">You can't edit this journey</PageTitle>
      <p className="mt-2 leading-7 text-muted-foreground">
        Only its owners and the people they add can edit <span className="text-foreground">{journeyName}</span>.
        {owners.length > 0 && " Ask an owner to add you:"}
      </p>
      {owners.length > 0 && (
        <ul className="mt-4 divide-y divide-border">
          {owners.map((o) => (
            <li key={o.id} className="flex items-center gap-3 py-3">
              <Avatar photoUrl={o.photoUrl} name={o.name} size="sm" />
              <span className="min-w-0">
                <span className="block truncate text-sm text-foreground">{o.name}</span>
                {o.email && (
                  <a href={`mailto:${o.email}`} className="block truncate text-xs text-os-accent-ink hover:underline">
                    {o.email}
                  </a>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-8 flex flex-wrap gap-3">
        {viewHref && (
          <Link to={viewHref} className={buttonClasses("primary")}>
            Open journey
          </Link>
        )}
        {duplicate}
        <Link to={backHref} className={buttonClasses(viewHref ? "ghost" : "secondary")}>
          Back to journeys
        </Link>
      </div>
    </div>
  );
}
