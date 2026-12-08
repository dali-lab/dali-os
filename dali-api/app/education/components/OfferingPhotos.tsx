import { useRef, useState } from "react";
import { useFetcher } from "react-router";
import { ImagePlus, X } from "lucide-react";
import { uploadOfferingImage, OFFERING_IMAGE_ACCEPT } from "~/education/lib/upload-offering-image";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/Modal";
import { modalCardClass, useOsChrome } from "~/components/os-chrome";

export type OfferingPhoto = { key: string; src: string };

const MAX_PHOTOS = 20;

const getSafeImageSrc = (src: string): string => {
  if (!src) return "";
  const trimmed = src.trim();
  if (trimmed.startsWith("blob:")) return trimmed;
  if (trimmed.startsWith("/")) return trimmed;
  try {
    const url = new URL(trimmed, window.location.origin);
    if (url.protocol === "https:" || url.protocol === "http:") return url.toString();
  } catch {
    // Fall through to empty src for invalid URLs.
  }
  return "";
};

export function OfferingPhotosField({ photos }: { photos: OfferingPhoto[] }) {
  const fetcher = useFetcher<{ error?: string }>();
  const fileRef = useRef<HTMLInputElement>(null);
  const [local, setLocal] = useState<OfferingPhoto[]>(photos);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = (next: OfferingPhoto[]) => {
    setLocal(next);
    const form = new FormData();
    form.set("intent", "set-photos");
    for (const p of next) form.append("photoKey", p.key);
    fetcher.submit(form, { method: "post" });
  };

  const add = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    const room = MAX_PHOTOS - local.length;
    const picked = Array.from(files).slice(0, Math.max(0, room));
    if (picked.length < files.length) setError(`Up to ${MAX_PHOTOS} photos.`);
    setUploading(true);
    try {
      const added: OfferingPhoto[] = [];
      for (const file of picked) {
        const key = await uploadOfferingImage("offering-photos", file);
        added.push({ key, src: URL.createObjectURL(file) });
      }
      if (added.length > 0) save([...local, ...added]);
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
      <p className="text-sm text-os-grey">
        Posters and photos from this offering. They show on its sign-up page.
      </p>
      {local.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3">
          {local.map((p) => (
            <li key={p.key} className="group relative overflow-hidden rounded-os-item bg-os-well">
              <img src={getSafeImageSrc(p.src)} alt="" className="h-28 w-full object-cover" />
              <button
                type="button"
                aria-label="Remove photo"
                onClick={() => save(local.filter((x) => x.key !== p.key))}
                className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-os-bg/85 text-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-3">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={uploading || local.length >= MAX_PHOTOS}
          onClick={() => fileRef.current?.click()}
        >
          <ImagePlus className="h-3.5 w-3.5" aria-hidden />
          {uploading ? "Uploading" : "Add photos"}
        </Button>
        <span className="text-xs text-os-grey">
          {local.length} of {MAX_PHOTOS}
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
        <span className="text-xs text-os-grey">
          {photos.length} image{photos.length === 1 ? "" : "s"}
        </span>
      </div>
      <div className="columns-2 gap-3 sm:columns-3">
        {photos.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => setOpen(p)}
            className="mb-3 block w-full overflow-hidden rounded-os-card bg-os-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/60"
          >
            <img src={p.src} alt="" className="w-full object-cover transition-transform duration-300 hover:scale-[1.02]" />
          </button>
        ))}
      </div>
      <p className="text-xs text-os-grey">Posters keep their tall shape. Click any image to see it full size.</p>
      <Modal
        open={open !== null}
        onClose={() => setOpen(null)}
        labelledBy="offering-photo"
        containerClassName={modalCardClass("max-w-4xl")}
      >
        <h2 id="offering-photo" className="sr-only">
          Photo
        </h2>
        {open && <img src={open.src} alt="" className="max-h-[80vh] w-full rounded-os-item object-contain" />}
      </Modal>
    </section>
  );
}
