import { Skeleton } from "~/components/ui/Skeleton";
import { useRef, useState } from "react";
import { useFetcher } from "react-router";
import { ImagePlus, X } from "lucide-react";
import { uploadOfferingImage, OFFERING_IMAGE_ACCEPT } from "~/education/lib/upload-offering-image";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/Modal";
import { modalCardClass, useOsChrome } from "~/components/os-chrome";

export type OfferingPhoto = { key: string; src: string };

const MAX_PHOTOS = 20;

export function OfferingPhotosField({ photos }: { photos: OfferingPhoto[] }) {
  const fetcher = useFetcher<{ error?: string }>();
  const fileRef = useRef<HTMLInputElement>(null);
  const [keys, setKeys] = useState<string[]>(() => photos.map((p) => p.key));
  const srcByKey = new Map(photos.map((p) => [p.key, p.src]));
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = (next: string[]) => {
    setKeys(next);
    const form = new FormData();
    form.set("intent", "set-photos");
    for (const key of next) form.append("photoKey", key);
    fetcher.submit(form, { method: "post" });
  };

  const add = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    const room = MAX_PHOTOS - keys.length;
    const picked = Array.from(files).slice(0, Math.max(0, room));
    if (picked.length < files.length) setError(`Up to ${MAX_PHOTOS} photos.`);
    setUploading(true);
    try {
      const added: string[] = [];
      for (const file of picked) added.push(await uploadOfferingImage("offering-photos", file));
      if (added.length > 0) save([...keys, ...added]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const serverError = fetcher.data && "error" in fetcher.data ? fetcher.data.error : null;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Posters and photos from this offering. They show on its sign-up page.
      </p>
      {keys.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3">
          {keys.map((key) => {
            const src = srcByKey.get(key);
            return (
              <li key={key} className="group relative overflow-hidden rounded-os-item bg-os-well">
                {src ? (
                  <img src={src} alt="" className="h-28 w-full object-cover" />
                ) : (
                  <Skeleton className="h-28 w-full" />
                )}
                <button
                  type="button"
                  aria-label="Remove photo"
                  onClick={() => save(keys.filter((k) => k !== key))}
                  className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-popover/85 text-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                >
                  <X className="size-icon-sm" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex items-center gap-3">
        <Button
          type="button"
          variant="secondary"
          pending={uploading} disabled={keys.length >= MAX_PHOTOS}
          onClick={() => fileRef.current?.click()}
        >
          <ImagePlus className="size-icon-sm" aria-hidden />
          Add photos
        </Button>
        <span className="text-xs text-muted-foreground">
          {keys.length} of {MAX_PHOTOS}
        </span>
      </div>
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
    </div>
  );
}

export function OfferingPhotoGallery({ photos }: { photos: OfferingPhoto[] }) {
  const chrome = useOsChrome();
  const [open, setOpen] = useState<OfferingPhoto | null>(null);
  if (photos.length === 0) return null;
  return (
    <section className={chrome.sectionShell}>
      <div className="flex items-baseline justify-between">
        <h2 className={chrome.sectionTitle}>Posters and photos</h2>
        <span className="text-xs text-muted-foreground">
          {photos.length} image{photos.length === 1 ? "" : "s"}
        </span>
      </div>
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
      <p className="text-xs text-muted-foreground">Posters keep their tall shape. Click any image to see it full size.</p>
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
