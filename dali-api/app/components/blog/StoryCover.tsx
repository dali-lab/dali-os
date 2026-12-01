import { useEffect, useRef, useState } from "react";
import { DEFAULT_BLOG_COVER } from "~/blog/lib/blog-preview";
import { editorThumbSrc } from "~/components/doc/upload";

/** A story's cover, loading its small copy when `small` and one may exist. */
export function StoryCover({
  src,
  small = false,
  className,
}: {
  src: string | null;
  small?: boolean;
  className?: string;
}) {
  const full = src ?? DEFAULT_BLOG_COVER;
  const thumb = small && src ? editorThumbSrc(src) : null;
  const [missing, setMissing] = useState(false);
  const shown = thumb && !missing ? thumb : full;
  const ref = useRef<HTMLImageElement>(null);

  // An error that fires before hydration never reaches onError.
  useEffect(() => {
    const img = ref.current;
    if (img && shown === thumb && img.complete && img.naturalWidth === 0) setMissing(true);
  }, [shown, thumb]);

  return (
    <img
      ref={ref}
      src={shown}
      alt=""
      onError={() => shown === thumb && setMissing(true)}
      className={className}
    />
  );
}
