import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { cn } from "~/lib/cn";
import { prepareReceiptFiles, RECEIPT_ACCEPT, ReceiptUploadError, uploadReceiptFiles } from "./receipt-upload";

export function AddReceiptTile({
  disabled,
  onKeys,
  prepare = prepareReceiptFiles,
  upload = uploadReceiptFiles,
}: {
  disabled?: boolean;
  onKeys: (keys: string[]) => void;
  prepare?: typeof prepareReceiptFiles;
  upload?: (files: File[]) => Promise<string[]>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const take = async (list: FileList | null) => {
    const files = list ? [...list] : [];
    if (files.length === 0) return;
    setError(null);
    setUploading(true);
    try {
      onKeys(await upload(await prepare(files)));
    } catch (e) {
      setError(e instanceof ReceiptUploadError ? e.message : "Something went wrong uploading. Try again.");
    } finally {
      setUploading(false);
    }
  };

  const busy = disabled || uploading;
  return (
    <div className="flex w-24 flex-col gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void take(e.dataTransfer.files);
        }}
        className={cn(
          "flex flex-col items-center gap-1 rounded-lg border border-dashed p-1.5 text-xs font-medium text-os-accent-ink disabled:opacity-60",
          over ? "border-os-accent-ink bg-os-accent-ink/10" : "border-os-accent-ink/70 hover:bg-os-accent-ink/5",
        )}
      >
        <span className="grid h-14 w-full place-items-center rounded-lg">
          <Plus className="size-icon-lg" aria-hidden />
        </span>
        {uploading ? "Uploading" : "Add receipt"}
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept={RECEIPT_ACCEPT}
        className="sr-only"
        aria-label="Add receipt files"
        onChange={(e) => {
          void take(e.target.files);
          e.target.value = "";
        }}
      />
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
