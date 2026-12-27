import { useEffect, useRef, useState, type ImgHTMLAttributes, type ReactNode } from "react";

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "onError" | "ref"> & {
  src: string;
  thumb?: string | null;
  fallback?: ReactNode;
};

/** Shows `thumb`, then `src` when the small copy is missing, then `fallback` when neither loads. */
export function ThumbImage(props: Props) {
  return <ImageAttempt key={JSON.stringify([props.src, props.thumb])} {...props} />;
}

function ImageAttempt({ src, thumb = null, alt = "", fallback, ...rest }: Props) {
  const [failed, setFailed] = useState<readonly string[]>([]);
  const shown = thumb && !failed.includes(thumb) ? thumb : src;
  const ref = useRef<HTMLImageElement>(null);

  // An error that fires before hydration never reaches onError.
  useEffect(() => {
    const img = ref.current;
    if (img?.complete && img.naturalWidth === 0) setFailed((prev) => [...prev, shown]);
  }, [shown]);

  if (fallback !== undefined && failed.includes(src)) return fallback;

  return <img ref={ref} src={shown} alt={alt} onError={() => setFailed((prev) => [...prev, shown])} {...rest} />;
}
