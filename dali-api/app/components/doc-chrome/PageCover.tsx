import { useRef, useState } from "react";
import { ImagePlus, Trash2, LoaderCircle } from "lucide-react";
import { uploadEditorImage, IMAGE_UPLOAD_ACCEPT } from "~/components/doc";
import { Button } from "~/components/ui/Button";
import { useToast } from "~/components/ui/toast";

// Notion-style page cover banner. Surfaces Page.coverImageUrl; uploads reuse
// the editor's S3 image pipeline (stable /api/upload/raw src). Persistence is
// the host's job via onChange.
export function PageCover({
  coverImageUrl,
  canEdit,
  onChange,
}: {
  coverImageUrl: string | null;
  canEdit?: boolean;
  onChange: (url: string | null) => void;
}) {
  const editable = canEdit ?? false;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const toast = useToast();

  async function onPicked(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const src = await uploadEditorImage(file, toast.info);
      onChange(src);
    } catch (err) {
      console.error("[cover] upload failed", err);
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  // Nothing to show and can't edit → render nothing (no empty band).
  if (!coverImageUrl && !editable) return null;

  if (!coverImageUrl) {
    return (
      <>
        <Button variant="ghost" size="sm" onClick={() => inputRef.current?.click()} pending={uploading}>
          Add cover
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept={IMAGE_UPLOAD_ACCEPT}
          className="hidden"
          onChange={(e) => void onPicked(e.target.files)}
        />
      </>
    );
  }

  return (
    <div className="group relative mb-4 h-40 w-full overflow-hidden rounded-lg sm:h-48">
      <img src={coverImageUrl} alt="" className="h-full w-full object-cover" />
      {editable && (
        <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 touch:opacity-100">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            aria-busy={uploading || undefined}
            className="inline-flex items-center gap-1 rounded-md bg-[var(--os-on-art-chip)] px-2 py-1 text-xs text-[var(--os-on-art-ink)] hover:bg-[var(--os-on-art-chip-hover)] disabled:opacity-50 touch:min-h-10 touch:px-3"
          >
            {uploading ? <LoaderCircle className="size-icon-sm animate-spin" aria-hidden /> : <ImagePlus className="size-icon-sm" />} Change
          </button>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="inline-flex items-center gap-1 rounded-md bg-[var(--os-on-art-chip)] px-2 py-1 text-xs text-[var(--os-on-art-ink)] hover:bg-[var(--os-on-art-chip-hover)] touch:min-h-10 touch:px-3"
          >
            <Trash2 className="size-icon-sm" /> Remove
          </button>
          <input
            ref={inputRef}
            type="file"
            accept={IMAGE_UPLOAD_ACCEPT}
            className="hidden"
            onChange={(e) => void onPicked(e.target.files)}
          />
        </div>
      )}
    </div>
  );
}
