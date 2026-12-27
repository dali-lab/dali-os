import { InitialCover } from "~/components/cover/InitialCover";
import { CoverThumb } from "~/components/cover/CoverThumb";
import { parseCover } from "~/components/cover/CoverPattern";
import { ThumbImage } from "~/components/ThumbImage";

export function ProjectCoverImage({
  name,
  imageUrl,
  thumbUrl = null,
  lazy = false,
  className = "w-full h-28 object-cover",
  placeholderClassName = "w-full h-28",
}: {
  name: string;
  imageUrl: string | null | undefined;
  thumbUrl?: string | null;
  lazy?: boolean;
  className?: string;
  placeholderClassName?: string;
}) {
  if (parseCover(imageUrl)) return <CoverThumb url={imageUrl!} className={placeholderClassName} />;

  const placeholder = <InitialCover name={name} className={`${placeholderClassName} border-b border-border`} />;

  if (imageUrl) {
    return (
      <ThumbImage
        src={imageUrl}
        thumb={thumbUrl}
        loading={lazy ? "lazy" : undefined}
        decoding="async"
        className={className}
        fallback={placeholder}
      />
    );
  }

  return placeholder;
}
