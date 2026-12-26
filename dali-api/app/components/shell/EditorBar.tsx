import type { ReactNode } from "react";
import { Link } from "react-router";
import { Eye } from "lucide-react";
import { PageBarMenuItems, PageBarPortal } from "~/components/shell/page-bar-slot";
import { Button, buttonClasses } from "~/components/ui/Button";
import { StatusTag } from "~/components/ui/Pill";
import { SaveStatus, type SaveState } from "~/components/ui/SaveStatus";
import { useIsMobile } from "~/hooks/useIsMobile";
import { cn } from "~/lib/cn";
import type { StatusWord } from "~/lib/status-meaning";

type EditorPreview = { to: string } | { onClick: () => void; on?: boolean; pending?: boolean };

type EditorPublish = {
  /** "Publish", or "Publish changes" once it is live. */
  label: string;
  onClick: () => void;
  pending?: boolean;
  /** Why it can't be used now. The button greys out and says so. */
  disabledReason?: string | null | false;
};

/**
 * An editor's part of the page bar: what state the thing is in, whether it
 * saved, Preview and Publish. Mount it once, at the top of the page: on a phone
 * the state shows there and Preview moves into the page's ⋯ menu.
 */
export function EditorBar({
  status,
  hasChanges = false,
  save,
  savedNote,
  onRetrySave,
  preview,
  publish,
  children,
}: {
  /** Leave out on a page people read, once there is nothing to say. */
  status?: StatusWord;
  /** Live, with edits nobody sees yet. */
  hasChanges?: boolean;
  save?: SaveState;
  /** Said in place of "Saved", such as "Edited 2 hours ago". */
  savedNote?: string | null;
  onRetrySave?: () => void;
  preview?: EditorPreview | false | null;
  publish?: EditorPublish | false | null;
  /** Another button before Preview, such as Edit on a story's own page. */
  children?: ReactNode;
}) {
  const phone = useIsMobile();
  const tags = (
    <>
      {status && <StatusTag word={status} />}
      {hasChanges && (
        <span className={cn("inline-flex", save === "error" && "md:max-xl:hidden")}>
          <StatusTag word="Changes not published" />
        </span>
      )}
    </>
  );
  const saved = save ? (
    <SaveStatus
      state={save}
      onRetry={onRetrySave}
      savedNote={savedNote}
      compact={phone && save !== "error"}
      title={save === "offline" ? "Changes are kept on this device and sync when you reconnect." : undefined}
    />
  ) : (
    savedNote && <span className="text-sm text-muted-foreground max-md:hidden">{savedNote}</span>
  );
  const previewLabel = preview && "on" in preview && preview.on ? "Keep editing" : "Preview";
  return (
    <>
      <PageBarPortal slot="status">
        <div data-editor-bar={status || publish ? "" : undefined} className="flex min-w-0 items-center gap-2 max-md:hidden">
          {!phone && tags}
          {!phone && saved}
        </div>
      </PageBarPortal>
      <PageBarPortal slot="actions">
        <div className="flex items-center gap-2">
          {phone && saved}
          {children}
          {!phone && preview && <PreviewButton preview={preview} label={previewLabel} />}
          {publish && (
            <Button onClick={publish.onClick} pending={publish.pending} disabledReason={publish.disabledReason}>
              {publish.label}
            </Button>
          )}
          <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border max-md:hidden" />
        </div>
      </PageBarPortal>
      {phone && preview && (
        <PageBarMenuItems
          items={[
            "to" in preview
              ? { group: "overflow", key: "preview", label: previewLabel, icon: Eye, to: preview.to }
              : { group: "overflow", key: "preview", label: previewLabel, icon: Eye, onSelect: preview.onClick },
          ]}
        />
      )}
      {phone && (status || hasChanges) && <div className="mb-3 flex flex-wrap items-center gap-2">{tags}</div>}
    </>
  );
}

function PreviewButton({ preview, label }: { preview: EditorPreview; label: string }) {
  const body = (
    <>
      <Eye className="size-icon" aria-hidden />
      {label}
    </>
  );
  return "to" in preview ? (
    <Link to={preview.to} className={buttonClasses("secondary")}>
      {body}
    </Link>
  ) : (
    <Button variant="secondary" onClick={preview.onClick} pending={preview.pending}>
      {body}
    </Button>
  );
}
