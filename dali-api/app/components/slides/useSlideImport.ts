import { useCallback, useRef, useState, type ChangeEvent } from "react";
import { useToast } from "~/components/ui/toast";
import { useDialog } from "~/components/ui/dialog";
import { uploadEditorImage, uploadErrorMessage } from "~/components/doc/upload";
import { isPdf, PdfPagesError, renderPdfPages } from "./pdf-pages";
import type { SlideImage } from "./types";

const TOAST_ID = "slide-import";
const UPLOAD_WORKERS = 4;

export const SLIDE_FILE_ACCEPT = "application/pdf,.pdf,image/png,image/jpeg,image/webp,image/gif";

const isImage = (file: File) => /^image\/(png|jpeg|webp|gif)$/.test(file.type);
const altFor = (name: string) => name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").trim();
const plural = (n: number) => `${n} ${n === 1 ? "slide" : "slides"}`;

type LinkResponse = { images?: SlideImage[]; failed?: number; truncated?: boolean; error?: string };

/** Adds image slides from uploaded images and PDFs, or from a Google Slides or image link, copied into DALI. */
export function useSlideImport(onAdd: (images: SlideImage[]) => void) {
  const toast = useToast();
  const dialog = useDialog();
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const importFiles = useCallback(
    async (files: File[]) => {
      const usable = files.filter((f) => isPdf(f) || isImage(f));
      if (usable.length === 0) {
        toast.error("Choose a PDF or PNG, JPG, WebP or GIF images.");
        return;
      }
      setBusy(true);
      try {
        const pages: File[] = [];
        for (const file of usable) {
          if (!isPdf(file)) {
            pages.push(file);
            continue;
          }
          toast.info(`Reading ${file.name}…`, { id: TOAST_ID, duration: 0 });
          pages.push(
            ...(await renderPdfPages(file, (done, total) =>
              toast.info(`Reading ${file.name}, page ${done} of ${total}…`, { id: TOAST_ID, duration: 0 }),
            )),
          );
        }
        const images: SlideImage[] = new Array(pages.length);
        let next = 0;
        let done = 0;
        const worker = async () => {
          while (next < pages.length) {
            const i = next++;
            images[i] = { src: await uploadEditorImage(pages[i]!), alt: altFor(pages[i]!.name) };
            done += 1;
            toast.info(`Uploading slides, ${done} of ${pages.length}…`, { id: TOAST_ID, duration: 0 });
          }
        };
        await Promise.all(Array.from({ length: Math.min(UPLOAD_WORKERS, pages.length) }, worker));
        onAdd(images);
        toast.success(`Added ${plural(images.length)}.`, { id: TOAST_ID });
      } catch (err) {
        toast.error(err instanceof PdfPagesError ? err.message : uploadErrorMessage(err), { id: TOAST_ID });
      } finally {
        setBusy(false);
      }
    },
    [onAdd, toast],
  );

  const importLink = useCallback(async () => {
    const url = await dialog.prompt({
      title: "Add slides from a link",
      description: "Paste a Google Slides link that anyone with the link can view, or a link to an image. The slides are copied into DALI.",
      label: "Link",
      placeholder: "https://docs.google.com/presentation/d/…",
      confirmLabel: "Add slides",
    });
    if (!url?.trim()) return;
    setBusy(true);
    toast.info("Copying slides into DALI…", { id: TOAST_ID, duration: 0 });
    try {
      const res = await fetch("/api/slides/import-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as LinkResponse;
      if (!res.ok || !data.images) throw new Error(data.error ?? "Something went wrong copying those slides. Try again.");
      onAdd(data.images);
      const extra = [
        data.failed ? `${plural(data.failed)} couldn't be copied` : "",
        data.truncated ? "the rest of the deck was over the limit" : "",
      ].filter(Boolean);
      toast.success(`Added ${plural(data.images.length)}${extra.length ? `. ${extra.join(" and ")}` : ""}.`, { id: TOAST_ID });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong copying those slides. Try again.", { id: TOAST_ID });
    } finally {
      setBusy(false);
    }
  }, [dialog, onAdd, toast]);

  const inputProps = {
    ref: inputRef,
    type: "file" as const,
    accept: SLIDE_FILE_ACCEPT,
    multiple: true,
    hidden: true,
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files ?? []);
      e.target.value = "";
      if (files.length) void importFiles(files);
    },
  };

  return { busy, pickFiles: () => inputRef.current?.click(), importFiles, importLink, inputProps };
}
