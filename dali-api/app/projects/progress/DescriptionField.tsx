import { useRef, useState, type ComponentProps, type DragEvent } from "react";
import { X } from "lucide-react";
import { MentionTextInput } from "~/components/MentionTextInput";
import { uploadEditorImage, uploadErrorMessage } from "~/components/doc/upload";
import { IconButton } from "~/components/ui/IconButton";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import { imageFor, joinDescription, splitDescription } from "./description-images";

type Props = Omit<ComponentProps<typeof MentionTextInput>, "value" | "onChange" | "multiline" | "autoGrow"> & {
  value: string;
  onChange: (next: string) => void;
  onImagesChange?: (next: string) => void;
  onUploadingChange?: (uploading: boolean) => void;
};

export function DescriptionField({ value, onChange, onImagesChange, onUploadingChange, disabled, ...input }: Props) {
  const toast = useToast();
  const [over, setOver] = useState(false);
  const [uploading, setUploading] = useState(0);
  const pending = useRef(0);
  const latest = useRef(value);
  latest.current = value;
  const { text, images } = splitDescription(value);

  function commitImages(next: string) {
    latest.current = next;
    onChange(next);
    onImagesChange?.(next);
  }

  function track(delta: number) {
    pending.current += delta;
    setUploading(pending.current);
    onUploadingChange?.(pending.current > 0);
  }

  async function add(files: File[]) {
    const pictures = files.filter((f) => f.type.startsWith("image/"));
    if (pictures.length < files.length) toast.error("Only images can be added to a description.");
    for (const file of pictures) {
      track(1);
      try {
        const src = await uploadEditorImage(file, toast.info);
        const current = splitDescription(latest.current);
        commitImages(joinDescription(current.text, [...current.images, imageFor(file.name, src)]));
      } catch (e) {
        toast.error(uploadErrorMessage(e));
      } finally {
        track(-1);
      }
    }
  }

  const takes = (e: DragEvent) => !disabled && e.dataTransfer.types.includes("Files");

  return (
    <div
      data-testid="description-drop"
      className={cn("rounded-md", over && "outline-dashed outline-2 outline-offset-4 outline-os-accent-ink")}
      onDragOver={(e) => {
        if (!takes(e)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        if (!takes(e)) return;
        e.preventDefault();
        setOver(false);
        void add(Array.from(e.dataTransfer.files));
      }}
    >
      <MentionTextInput
        {...input}
        multiline
        autoGrow
        disabled={disabled}
        value={text}
        onChange={(next) => onChange(joinDescription(next, images))}
      />
      {images.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {images.map((image, i) => (
            <li key={`${i}:${image.src}`} className="relative">
              <a href={image.src} target="_blank" rel="noreferrer">
                <img src={image.src} alt={image.alt} className="h-20 max-w-40 rounded-md border border-os-container object-cover" />
              </a>
              {!disabled && (
                <IconButton
                  label={`Remove ${image.alt || "image"}`}
                  icon={X}
                  iconClassName="h-3 w-3"
                  onClick={() => commitImages(joinDescription(text, images.filter((_, j) => j !== i)))}
                  className="absolute right-1 top-1 bg-os-card !p-0.5"
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {uploading > 0 && (
        <p role="status" className="mt-1 text-xs text-os-muted">
          Uploading image…
        </p>
      )}
    </div>
  );
}
