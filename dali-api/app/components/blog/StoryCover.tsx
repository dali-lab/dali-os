import type { ImgHTMLAttributes } from "react";
import { DEFAULT_BLOG_COVER } from "~/blog/lib/blog-preview";
import { editorThumbSrc } from "~/components/doc/upload";
import { ThumbImage } from "~/components/ThumbImage";

/** A story's cover, loading its small copy when `small` and one may exist.
 * A loader that already signed the copy passes it as `thumb`. */
export function StoryCover({
  src,
  small = false,
  thumb,
  className,
  loading,
  fetchPriority,
}: {
  src: string | null;
  small?: boolean;
  thumb?: string | null;
  className?: string;
  loading?: ImgHTMLAttributes<HTMLImageElement>["loading"];
  fetchPriority?: ImgHTMLAttributes<HTMLImageElement>["fetchPriority"];
}) {
  const shownThumb = thumb !== undefined ? thumb : small && src ? editorThumbSrc(src) : null;
  return (
    <ThumbImage
      src={src ?? DEFAULT_BLOG_COVER}
      thumb={src ? shownThumb : null}
      className={className}
      loading={loading}
      fetchPriority={fetchPriority}
      decoding="async"
    />
  );
}
