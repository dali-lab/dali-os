import { FileDown } from "lucide-react";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { deckPdfUrl } from "~/components/slides/live/urls";

export function DeckPdfMenuItems({ pageId, canExportNotes }: { pageId: string; canExportNotes: boolean }) {
  const go = (notes: boolean) => window.location.assign(deckPdfUrl(pageId, notes));
  return (
    <PageBarMenuItems
      items={[
        { group: "contents", key: "download-pdf", label: "Download PDF", icon: FileDown, onSelect: () => go(false) },
        canExportNotes && { group: "contents", key: "download-pdf-notes", label: "Download PDF with notes", icon: FileDown, onSelect: () => go(true) },
      ]}
    />
  );
}
