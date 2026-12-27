import { Copy, ExternalLink } from "lucide-react";
import { buttonClasses } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { useToast } from "~/components/ui/toast";

export interface LabSiteLink {
  url: string | null;
  status: "saving" | "saved" | "failed" | "offline";
}

const STATUS_LABELS = { saving: "Saving…", saved: "Saved", failed: "Not saved", offline: "Offline. Retrying…" };
const NO_LINK_LABELS = {
  ...STATUS_LABELS,
  saving: "Getting your link…",
  failed: "Edit a file to get a link to your site.",
};

export function LabSiteBar({ url, status }: LabSiteLink) {
  const toast = useToast();
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy the link.");
    }
  };
  return (
    <div className="flex h-10 shrink-0 items-center gap-1 border-b border-border bg-background px-4">
      {url ? (
        <>
          <span className="min-w-0 flex-1 select-all truncate font-mono text-xs text-muted-foreground" title={url}>
            {url}
          </span>
          <span className="shrink-0 px-1 text-xs text-os-muted" aria-live="polite">
            {STATUS_LABELS[status]}
          </span>
          <IconButton label="Copy link" icon={Copy} iconClassName="size-icon-sm" onClick={() => void copy()} />
          <a href={url} target="_blank" rel="noreferrer" className={buttonClasses("ghost", "sm")}>
            <ExternalLink className="size-icon-sm" aria-hidden />
            Open site
          </a>
        </>
      ) : (
        <span className="text-xs text-os-muted">{NO_LINK_LABELS[status]}</span>
      )}
    </div>
  );
}
