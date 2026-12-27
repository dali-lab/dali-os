import { Download, FileDown } from "lucide-react";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { deckPdfUrl } from "~/components/slides/live/urls";

export const pptxDownloadHref = (pageId: string) => `/slides/${pageId}/export.pptx`;

/** Speaker notes are for people who can edit the deck. */
export function DeckDownloadItems({ pageId, canExportNotes = false }: { pageId: string; canExportNotes?: boolean }) {
  const go = (href: string) => window.location.assign(href);
  return (
    <PageBarMenuItems
      items={[
        {
          group: "contents",
          key: "download",
          label: "Download",
          icon: Download,
          rows: [
            { key: "download-pdf", label: "PDF", keywords: ["download"], icon: FileDown, onSelect: () => go(deckPdfUrl(pageId, false)) },
            ...(canExportNotes
              ? [{ key: "download-pdf-notes", label: "PDF with notes", keywords: ["download"], icon: FileDown, onSelect: () => go(deckPdfUrl(pageId, true)) }]
              : []),
            { key: "download-pptx", label: "PowerPoint", keywords: ["download", "pptx"], icon: FileDown, onSelect: () => go(pptxDownloadHref(pageId)) },
          ],
        },
      ]}
    />
  );
}
