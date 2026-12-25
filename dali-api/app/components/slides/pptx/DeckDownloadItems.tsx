import { FileDown } from "lucide-react";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";

export const pptxDownloadHref = (pageId: string) => `/slides/${pageId}/export.pptx`;

export function DeckDownloadItems({ pageId }: { pageId: string }) {
  return (
    <PageBarMenuItems
      items={[
        {
          group: "contents",
          key: "download-pptx",
          label: "Download PowerPoint",
          icon: FileDown,
          onSelect: () => window.location.assign(pptxDownloadHref(pageId)),
        },
      ]}
    />
  );
}
