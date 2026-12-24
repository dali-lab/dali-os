import { CoverCard } from "~/components/ui/CoverCard";
import { PROJECT_STATUS_TONES } from "~/projects/components/detail/StatusBadge";
import { ProjectCoverImage } from "~/projects/components/ProjectCoverImage";
import { ProjectIcon } from "~/components/ProjectIcon";
import { Pill } from "~/components/ui/Pill";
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

export function OsStatusTag({ status }: { status: ProjectStatus }) {
  return <Pill dot={PROJECT_STATUS_TONES[status]}>{status}</Pill>;
}

// Only Published gets a badge: badging all five states would put a second tag
// on every row in a list that is mostly not published.
export function PublicPill({ status }: { status: ShowcaseStatusValue | null }) {
  if (status !== "Published") return null;
  return (
    <span title="Published on dali.website">
      <Pill dot="done">Published</Pill>
    </span>
  );
}

export function OsProjectCard({
  project,
  fill = false,
  lazy = false,
}: {
  project: OsProjectCardProject;
  fill?: boolean;
  lazy?: boolean;
}) {
  const partners = project.partners.map((p) => p.name).join(", ") || "No partners";
  return (
    <CoverCard
      to={`/projects/${project.id}`}
      fill={fill}
      cover={
        <ProjectCoverImage
          name={project.name}
          imageUrl={project.imageUrl}
          thumbUrl={project.thumbUrl}
          lazy={lazy}
          className="h-full w-full object-cover"
          placeholderClassName="h-full w-full"
        />
      }
      icon={<ProjectIcon iconEmoji={project.iconEmoji} size="inherit" />}
      title={project.name}
      status={
        <>
          <PublicPill status={project.showcaseStatus} />
          <OsStatusTag status={project.status} />
        </>
      }
      facts={[partners, project.firstTermCode].filter(Boolean).join(", ")}
    />
  );
}
