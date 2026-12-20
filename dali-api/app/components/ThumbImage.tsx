import { useEffect, useRef, useState, type ReactNode, type ImgHTMLAttributes } from "react";

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "onError" | "ref"> & {
  src: string;
  thumb: string | null;
  fallback?: ReactNode;
};

/** Shows `thumb`, falling back to `src` when the small copy is missing. */
export function ThumbImage(props: Props) {
  return <ImageAttempt key={JSON.stringify([props.src, props.thumb])} {...props} />;
}

function ImageAttempt({ src, thumb, alt = "", fallback, ...rest }: Props) {
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);
  const shown = thumb && !missing ? thumb : src;
  const handleError = shown !== src ? () => setMissing(true) : () => setFailed(true);
  const ref = useRef<HTMLImageElement>(null);

  // An error that fires before hydration never reaches onError.
  useEffect(() => {
    const img = ref.current;
    if (img?.complete && !img.naturalWidth) {
      if (shown !== src) setMissing(true);
      else setFailed(true);
    }
  }, [shown, src]);

  if (failed && fallback !== undefined) return fallback;

  return (
    <img
      ref={ref}
      src={shown}
      alt={alt}
      onError={handleError}
      {...rest}
    />
  );
}
