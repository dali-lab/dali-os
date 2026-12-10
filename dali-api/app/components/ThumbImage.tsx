import { useEffect, useRef, useState, type ImgHTMLAttributes } from "react";

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "onError" | "ref"> & {
  src: string;
  thumb: string | null;
};

/** Shows `thumb`, falling back to `src` when the small copy is missing. */
export function ThumbImage({ src, thumb, alt = "", ...rest }: Props) {
  const [missing, setMissing] = useState(false);
  const shown = thumb && !missing ? thumb : src;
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
      alt={alt}
      onError={() => shown === thumb && setMissing(true)}
      {...rest}
    />
  );
}
