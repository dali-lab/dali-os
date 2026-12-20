// Shared project cover / card image. When `imageUrl` is missing, render the
// same coral→green gradient + initial used by ProjectImageBanner so list and
// partner cards don't collapse to a title-only block.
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

  const initial = name.trim().charAt(0).toUpperCase() || "?";

  const placeholder = (
    <div
      className={`${placeholderClassName} bg-gradient-to-br from-os-accent/30 via-os-accent/15 to-os-green/20 flex items-center justify-center border-b border-border`}
      aria-hidden
    >
      <span className="font-heading font-bold text-3xl text-os-accent/70">
        {initial}
      </span>
    </div>
  );
  return imageUrl ? (
    <ThumbImage
      src={imageUrl}
      thumb={thumbUrl}
      loading={lazy ? "lazy" : undefined}
      decoding="async"
      className={className}
      fallback={placeholder}
    />
  ) : placeholder;
}
