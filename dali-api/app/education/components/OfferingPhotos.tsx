import { Skeleton } from "~/components/ui/Skeleton";
import { useRef, useState } from "react";
import { useFetcher } from "react-router";
import { ImagePlus, X } from "lucide-react";
import { uploadOfferingImage, OFFERING_IMAGE_ACCEPT } from "~/education/lib/upload-offering-image";
import { Button } from "~/components/ui/Button";
import { SectionHeading } from "~/components/SectionHeading";
import { useDialog } from "~/components/ui/dialog";
import { Modal } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { IconButton } from "~/components/ui/IconButton";

export type OfferingPhoto = { key: string; src: string };

const MAX_PHOTOS = 20;

export function OfferingPhotosField({ photos }: { photos: OfferingPhoto[] }) {
  const fetcher = useFetcher<{ error?: string }>();
  const fileRef = useRef<HTMLInputElement>(null);
  const [keys, setKeys] = useState<string[]>(() => photos.map((p) => p.key));
  const latest = useRef(keys);
  const srcByKey = new Map(photos.map((p) => [p.key, p.src]));
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = (next: string[]) => {
    latest.current = next;
    setKeys(next);
    const form = new FormData();
    form.set("intent", "set-photos");
    for (const key of next) form.append("photoKey", key);
    fetcher.submit(form, { method: "post" });
  };

  const add = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    const room = MAX_PHOTOS - latest.current.length;
    const picked = Array.from(files).slice(0, Math.max(0, room));
    if (picked.length < files.length) setError(`Up to ${MAX_PHOTOS} photos.`);
    setUploading(true);
    try {
      const added: string[] = [];
      for (const file of picked) added.push(await uploadOfferingImage("offering-photos", file));
      const next = [...latest.current, ...added];
      if (next.length > MAX_PHOTOS) setError(`Up to ${MAX_PHOTOS} photos.`);
      if (added.length > 0) save(next.slice(0, MAX_PHOTOS));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const { confirm } = useDialog();
  const serverError = fetcher.data && "error" in fetcher.data ? fetcher.data.error : null;

  const remove = async (key: string) => {
    const ok = await confirm({
      title: "Remove this photo?",
      description: "It comes off the course page. You can add it again.",
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (ok) save(latest.current.filter((k) => k !== key));
  };

  return (
    <section className="flex flex-col gap-3">
      <SectionHeading
        title="Posters and photos"
        hint={keys.length > 0 ? `${keys.length} of ${MAX_PHOTOS}` : undefined}
        actions={
          <Button
            variant="secondary"
            size="sm"
            pending={uploading}
            disabledReason={keys.length >= MAX_PHOTOS && `A course can have ${MAX_PHOTOS} photos. Remove one first.`}
            onClick={() => fileRef.current?.click()}
          >
            <ImagePlus className="size-icon-sm" aria-hidden />
            Add photos
          </Button>
        }
      />
      {keys.length === 0 ? (
        <p className="rounded-os-card border border-border bg-card px-5 py-4 text-sm text-muted-foreground">
          No photos yet. Add up to {MAX_PHOTOS}.
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {keys.map((key) => {
            const src = srcByKey.get(key);
            return (
              <li key={key} className="group relative overflow-hidden rounded-os-item bg-os-well">
                {src ? (
                  <img src={src} alt="" className="h-32 w-full object-cover" />
                ) : (
                  <Skeleton className="h-32 w-full" />
                )}
                <IconButton
                  label="Remove photo"
                  icon={X}
                  onClick={() => void remove(key)}
                  className="absolute right-1.5 top-1.5 rounded-full bg-popover/90 text-foreground opacity-0 transition-opacity hover:bg-popover group-hover:opacity-100 focus-visible:opacity-100 touch:opacity-100"
                />
              </li>
            );
          })}
        </ul>
      )}
      <input
        ref={fileRef}
        type="file"
        accept={OFFERING_IMAGE_ACCEPT}
        multiple
        hidden
        onChange={(e) => void add(e.target.files)}
      />
      {(error || serverError) && (
        <p role="alert" className="text-xs text-destructive">
          {error ?? serverError}
        </p>
      )}
    </section>
  );
}

export function OfferingPhotoGallery({ photos }: { photos: OfferingPhoto[] }) {
  const [open, setOpen] = useState<OfferingPhoto | null>(null);
  if (photos.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <SectionHeading title="Posters and photos" count={photos.length} />
      <div className="columns-2 gap-3 sm:columns-3">
        {photos.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => setOpen(p)}
            className="mb-3 block w-full overflow-hidden rounded-os-card bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring border border-border"
          >
            <img src={p.src} alt="" className="w-full object-cover transition-transform duration-open motion-safe:hover:scale-[1.02]" />
          </button>
        ))}
      </div>
      <Modal
        open={open !== null}
        onClose={() => setOpen(null)}
        labelledBy="offering-photo"
        containerClassName={modalCardClass("wide")}
      >
        <h2 id="offering-photo" className="sr-only">
          Photo
        </h2>
        {open && <img src={open.src} alt="" className="max-h-[80vh] w-full rounded-os-item object-contain" />}
      </Modal>
    </section>
  );
}
