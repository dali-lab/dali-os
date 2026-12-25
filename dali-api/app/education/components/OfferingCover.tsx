import { useEffect, useRef, useState } from "react";
import { CoverStudio } from "~/components/cover/CoverStudio";
import { CoverThumb } from "~/components/cover/CoverThumb";
import { parseCover } from "~/components/cover/CoverPattern";
import { uploadOfferingImage } from "~/education/lib/upload-offering-image";
import { Button } from "~/components/ui/Button";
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
    <div className="flex flex-wrap items-center gap-4">
      <input type="hidden" name="coverUrl" value={cover ?? ""} />
      <OfferingCoverArt src={src} className="h-14 w-24 shrink-0 rounded-os-item border border-border" />
      <div className="min-w-0 flex-1 basis-40">
        <p className="os-field-label">Cover</p>
        <p className="text-xs text-muted-foreground">Shows on the course page and in Offerings.</p>
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
          {cover ? "Change" : "Add cover"}
        </Button>
        {cover && (
          <Button variant="secondary" size="sm" onClick={() => setCover(null)}>
            Remove
          </Button>
        )}
      </div>
      {open && (
        <CoverStudio
          busy={false}
          heading="Course cover"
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
