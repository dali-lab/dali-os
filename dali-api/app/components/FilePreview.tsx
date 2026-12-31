import { useEffect, useState } from "react";
import { Z } from "~/components/ui/z";
import { Download, FileText, ExternalLink, Maximize2, Minimize2 } from "lucide-react";
import { categorize, resolveContentType, textFormat, type FileCategory } from "~/lib/file-type";
import { cn } from "~/lib/cn";
import { FormattedText } from "~/components/FormattedText";
import { IconButton } from "~/components/ui/IconButton";
import { ItemDrawingTile } from "~/components/drive/ItemDrawing";
import { lockPageScroll } from "~/lib/page-scroll-lock";

type ViewerProps = {
  previewUrl: string;
  contentType?: string | null;
  fileName: string;
  reloadKey?: string;
  fullscreen: boolean;
};

function TextViewer(props: ViewerProps) {
  const format = textFormat(props);
  if (format === "plain") return <FrameViewer {...props} />;
  return (
    <FormattedText
      key={props.previewUrl}
      url={props.previewUrl}
      format={format}
      tabSeparated={resolveContentType(props.fileName, props.contentType).startsWith("text/tab-separated-values")}
      fullscreen={props.fullscreen}
      fallback={<FrameViewer {...props} />}
    />
  );
}

function FrameViewer({ previewUrl, fileName, reloadKey, fullscreen }: ViewerProps) {
  return (
    <iframe
      key={reloadKey}
      src={previewUrl}
      title={fileName}
      className={cn(
        "w-full rounded-lg border border-border bg-white",
        fullscreen ? "h-full" : "h-[70vh]",
      )}
    />
  );
}

const VIEWERS: Partial<Record<FileCategory, (p: ViewerProps) => React.ReactElement>> = {
  image: ({ previewUrl, fileName, fullscreen }) => (
    <img
      src={previewUrl}
      alt={fileName}
      className={cn(
        "mx-auto max-w-full rounded-lg border border-border object-contain bg-muted/20",
        fullscreen ? "max-h-full" : "max-h-[70vh]",
      )}
    />
  ),
  video: ({ previewUrl, reloadKey, fullscreen }) => (
    <video
      key={reloadKey}
      src={previewUrl}
      controls
      className={cn(
        "mx-auto max-w-full rounded-lg border border-border bg-black",
        fullscreen ? "max-h-full" : "max-h-[70vh]",
      )}
    />
  ),
  audio: ({ previewUrl, reloadKey }) => (
    <audio key={reloadKey} src={previewUrl} controls className="w-full" />
  ),
  pdf: FrameViewer,
  text: TextViewer,
};

/**
 * Large inline preview of a single file. `previewUrl` should serve the file
 * inline; `downloadUrl` forces a download. `reloadKey` forces media elements to
 * re-fetch when the previewed file changes.
 */
export function FilePreview({
  previewUrl,
  downloadUrl,
  contentType,
  fileName,
  reloadKey,
  canFullscreen: allowFullscreen = true,
}: {
  previewUrl: string;
  downloadUrl: string;
  contentType?: string | null;
  fileName: string;
  reloadKey?: string;
  /** False inside a dialog, which already has its own layer and Escape key. */
  canFullscreen?: boolean;
}) {
  const category = categorize({ fileName, contentType });
  const Viewer = VIEWERS[category];
  // Audio is just a control bar, nothing to gain from the whole viewport.
  const canFullscreen = allowFullscreen && Viewer != null && category !== "audio";
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullscreen(false);
    };
    const unlockScroll = lockPageScroll();
    document.addEventListener("keydown", onKey);
    return () => {
      unlockScroll();
      document.removeEventListener("keydown", onKey);
    };
  }, [fullscreen]);

  if (Viewer) {
    return (
      <div
        className={cn(
          "w-full",
          fullscreen && `fixed inset-0 ${Z.chromeTop} flex flex-col gap-3 bg-background p-4 sm:p-6`,
        )}
      >
        {canFullscreen && (
          <div className={cn("flex items-center justify-end gap-2", !fullscreen && "mb-2")}>
            {fullscreen && (
              <span className="flex-1 truncate text-sm font-medium text-foreground">
                {fileName}
              </span>
            )}
            <IconButton
              label={fullscreen ? "Exit fullscreen (Esc)" : "Fullscreen"}
              icon={fullscreen ? Minimize2 : Maximize2}
              onClick={() => setFullscreen((f) => !f)}
            />
          </div>
        )}
        <div className={cn(fullscreen && "flex-1 min-h-0 flex items-center justify-center")}>
          <Viewer
            previewUrl={previewUrl}
            contentType={contentType}
            fileName={fileName}
            reloadKey={reloadKey}
            fullscreen={fullscreen}
          />
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-lg border border-border bg-os-well px-4 py-10 text-center text-sm text-muted-foreground">
      <div className="mb-4 flex justify-center">
        <ItemDrawingTile item={{ kind: "file", title: fileName, contentType }} />
      </div>
      <a
        href={downloadUrl}
        className="inline-flex items-center gap-1 text-os-accent-ink hover:underline"
      >
        <Download className="size-icon-sm" />
        Download
      </a>
    </div>
  );
}

/**
 * Compact attachment row: image thumbnail (opens full on click) or an "open"
 * link for everything else. `url` should serve the file inline (e.g.
 * /api/upload/raw?key=...). Optional trailing slot (e.g. a Remove button).
 */
export function FileAttachment({
  url,
  fileName,
  contentType,
  trailing,
}: {
  url: string;
  fileName: string;
  contentType?: string | null;
  trailing?: React.ReactNode;
}) {
  const isImage = categorize({ fileName, contentType }) === "image";
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border px-3 py-2">
      {isImage ? (
        <a href={url} target="_blank" rel="noreferrer" className="shrink-0">
          <img
            src={url}
            alt={fileName}
            className="h-12 w-12 rounded-lg object-cover border border-border bg-muted/20"
          />
        </a>
      ) : (
        <FileText className="size-icon shrink-0 text-muted-foreground" />
      )}
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="flex-1 truncate text-sm text-foreground hover:text-os-accent-ink hover:underline"
      >
        {fileName}
      </a>
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="shrink-0 text-muted-foreground hover:text-foreground"
        title="Open"
      >
        <ExternalLink className="size-icon-sm" />
      </a>
      {trailing}
    </div>
  );
}
