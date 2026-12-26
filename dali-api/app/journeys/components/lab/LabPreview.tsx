import type { Ref } from "react";
import { RefreshCw } from "lucide-react";
import { IconButton } from "~/components/ui/IconButton";
import { LabSiteBar, type LabSiteLink } from "./LabSiteBar";

export function LabPreview({
  doc,
  onRefresh,
  frameRef,
  site,
}: {
  doc: string;
  onRefresh: () => void;
  frameRef?: Ref<HTMLIFrameElement>;
  site?: LabSiteLink;
}) {
  return (
    <section aria-label="Preview" className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-border bg-background px-4">
        <h3 className="text-xs font-medium text-muted-foreground">Preview</h3>
        <IconButton label="Re-run preview" icon={RefreshCw} iconClassName="h-3.5 w-3.5" onClick={onRefresh} />
      </div>
      {site && <LabSiteBar {...site} />}
      {/* The learner's page, so it keeps a plain white canvas in either theme. */}
      <div className="min-h-0 flex-1 bg-white">
        <iframe ref={frameRef} title="Lab preview" sandbox="allow-scripts allow-modals" srcDoc={doc} className="h-full w-full border-0" />
      </div>
    </section>
  );
}
