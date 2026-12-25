import { useEffect, useRef, useState } from "react";
import { CoverStudio } from "~/components/cover/CoverStudio";
import { CoverThumb } from "~/components/cover/CoverThumb";
import { parseCover } from "~/components/cover/CoverPattern";
import { uploadOfferingImage } from "~/education/lib/upload-offering-image";
import { IconButton } from "~/components/ui/IconButton";
import { ImagePlus, Pencil } from "lucide-react";
import { cn } from "~/lib/cn";

export function OfferingCoverArt({
  src,
  className,
  children,
}: {
  src: string | null;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("relative overflow-hidden", className)}>
      {src && parseCover(src) ? (
        <CoverThumb url={src} className="absolute inset-0" />
      ) : src ? (
        <img src={src} alt="" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0 bg-[color-mix(in_srgb,var(--area-tint)_26%,var(--color-os-card))] dark:bg-os-well" />
      )}
      {children}
    </div>
  );
}

export function OfferingCoverField({
  initialCover,
  initialSrc,
}: {
  initialCover: string | null;
  initialSrc: string | null;
}) {
  const [cover, setCover] = useState(initialCover);
  const [open, setOpen] = useState(false);
  const previews = useRef(
    new Map<string, string>(initialCover && initialSrc ? [[initialCover, initialSrc]] : []),
  );
  useEffect(() => {
    const map = previews.current;
    return () => map.forEach((u) => u.startsWith("blob:") && URL.revokeObjectURL(u));
  }, []);
  const src = cover ? (previews.current.get(cover) ?? cover) : null;

  return (
    <div className="relative mt-1.5 min-h-[120px] w-full flex-1">
      <input type="hidden" name="coverUrl" value={cover ?? ""} />
      {cover ? (
        <>
          <OfferingCoverArt src={src} className="absolute inset-0 rounded-os-item border border-border" />
          <IconButton
            label="Edit cover"
            icon={Pencil}
            onClick={() => setOpen(true)}
            className="absolute right-1.5 top-1.5 h-7 w-7 rounded-full bg-popover/90 text-foreground hover:bg-popover"
          />
        </>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-os-item border-2 border-dashed border-border text-sm text-muted-foreground transition-colors hover:border-os-container-hi hover:text-foreground"
        >
          <ImagePlus className="size-icon" aria-hidden />
          Add cover
        </button>
      )}
      {open && (
        <CoverStudio
          busy={false}
          heading="Offering cover"
          submitLabel="Use cover"
          initialCover={cover}
          onClose={() => setOpen(false)}
          imageSrc={(value) => previews.current.get(value) ?? value}
          uploadImage={async (file) => {
            const key = await uploadOfferingImage("offering-covers", file);
            previews.current.set(key, URL.createObjectURL(file));
            return key;
          }}
          onSubmit={(next) => {
            setCover(next);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}
