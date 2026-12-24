import { PROJECT_STATUS_TONES } from "~/projects/components/detail/StatusBadge";
import type { StatusMeaning } from "~/lib/status-meaning";
import { Link } from "react-router";
import { ProjectCoverImage } from "~/projects/components/ProjectCoverImage";
import { ProjectIcon } from "~/components/ProjectIcon";
import { Pill } from "~/components/ui/Pill";
import { OrgAvatar } from "~/partners/components/org/OrgAvatar";
import type { ShowcaseStatusValue } from "~/projects/lib/showcase-filter";

type ProjectStatus = "Active" | "Paused" | "Archived";

export type OsProjectCardProject = {
  id: string;
  name: string;
  iconEmoji: string | null;
  status: ProjectStatus;
  firstTermCode: string | null;
  imageUrl: string | null;
  thumbUrl?: string | null;
  partners: { name: string; logoUrl: string | null }[];
  showcaseStatus: ShowcaseStatusValue | null;
};

/** The tag sits on a cover photo, so it gets an opaque plate under its grey. */
function OnCover({ dot, title, children }: { dot: StatusMeaning; title?: string; children: string }) {
  return (
    <span title={title} className="inline-flex rounded-full bg-popover">
      <Pill dot={dot}>{children}</Pill>
    </span>
  );
}

export function OsStatusTag({ status }: { status: ProjectStatus }) {
  return <OnCover dot={PROJECT_STATUS_TONES[status]}>{status}</OnCover>;
}

// Only Published gets a badge: badging all five states would put a second tag
// on every row in a list that is mostly not published.
export function PublicPill({ status }: { status: ShowcaseStatusValue | null }) {
  if (status !== "Published") return null;
  return (
    <OnCover dot="done" title="Published on dali.website">
      Published
    </OnCover>
  );
}

/* The design's project card: cover-led, with the status riding the image and
   the term and partner reduced to one line each. Same fields as ProjectCard —
   status, publication state, term, partners — so nothing the list view can tell
   you is missing here; only the emphasis changes. */
export function OsProjectCard({
  project,
  fill = false,
  lazy = false,
}: {
  project: OsProjectCardProject;
  /** Stretch to the parent's height, the cover absorbing the flex. */
  fill?: boolean;
  lazy?: boolean;
}) {
  const [first, ...restPartners] = project.partners;
  const coverSize = fill ? "h-full min-h-24 w-full" : "h-[120px] w-full md:h-[183px]";
  return (
    // Hover: lift and shadow move together so the card reads as rising rather
    // than sliding, and the cover scales on a slower curve than the frame so
    // the two don't land on the same beat. Hover-in is quicker (200ms) than
    // the settle back out (300ms), which is what keeps it from feeling stepped.
    <Link
      to={`/projects/${project.id}`}
      className={`group flex flex-col overflow-hidden rounded-os-card bg-card transition-[background-color,transform,box-shadow] duration-300 ease-[cubic-bezier(0.2,0.8,0.3,1)] hover:bg-os-card-hover hover:shadow-[0_12px_28px_-10px_var(--color-os-shadow)] hover:duration-200 motion-safe:hover:-translate-y-1 ${fill ? "h-full" : ""}`}
    >
      <div className={`relative overflow-hidden ${fill ? "min-h-0 flex-1" : ""}`}>
        <ProjectCoverImage
          name={project.name}
          imageUrl={project.imageUrl}
          thumbUrl={project.thumbUrl}
          lazy={lazy}
          className={`${coverSize} object-cover transition-transform duration-500 ease-out motion-safe:group-hover:scale-[1.04]`}
          placeholderClassName={`${coverSize} transition-transform duration-500 ease-out motion-safe:group-hover:scale-[1.04]`}
        />
        <div className="absolute right-3 top-3 flex items-center gap-1.5">
          <PublicPill status={project.showcaseStatus} />
          <OsStatusTag status={project.status} />
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-[17px]">
        <span className="flex min-w-0 items-center gap-1.5 text-lg text-foreground">
          <ProjectIcon iconEmoji={project.iconEmoji} size="inherit" />
          <span className="truncate">{project.name}</span>
        </span>
        {project.firstTermCode && (
          <span className="flex items-center gap-2">
            <Pill>{project.firstTermCode}</Pill>
            <span className="text-xs text-muted-foreground">Start term</span>
          </span>
        )}
        <span className="mt-auto flex min-w-0 items-center gap-2.5 text-sm text-muted-foreground">
          {first ? (
            <>
              <OrgAvatar org={first} size="xs" />
              <span className="truncate">{first.name}</span>
              {restPartners.length > 0 && (
                <span
                  className="flex-shrink-0 text-xs"
                  title={restPartners.map((p) => p.name).join(", ")}
                >
                  +{restPartners.length}
                </span>
              )}
            </>
          ) : (
            <span className="text-os-muted">No partners</span>
          )}
        </span>
      </div>
    </Link>
  );
}
