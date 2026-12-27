import { CoverCard } from "~/components/ui/CoverCard";
import { ProjectCoverImage } from "~/projects/components/ProjectCoverImage";
import type { ShowcaseCardData } from "~/projects/lib/showcase-view.server";

/* The dali.website project card as it appears inside DALI OS: the public
   showcase fields rather than internal lifecycle state. */
export function ShowcaseCard({ showcase }: { showcase: ShowcaseCardData }) {
  return (
    <CoverCard
      to={`/projects/${showcase.id}/showcase`}
      fill
      cover={
        <ProjectCoverImage
          name={showcase.name}
          imageUrl={showcase.coverUrl}
          thumbUrl={showcase.coverThumbUrl}
          lazy
          className="h-full w-full object-cover"
          placeholderClassName="h-full w-full"
        />
      }
      title={showcase.name}
      facts={showcase.tagline || [showcase.year, ...showcase.partners].filter(Boolean).join(", ")}
    />
  );
}
