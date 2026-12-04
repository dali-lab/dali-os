import { useState } from "react";
import { Code2, Database, Lock, Server } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import type { SetupRunView } from "~/lib/infra/setup/types";
import { SetupDialog } from "./SetupDialog";

const PARTS = [
  { icon: Database, title: "Database", text: "Production and staging branches" },
  { icon: Server, title: "App", text: "Runs on Fly and sleeps when idle" },
  { icon: Code2, title: "Code", text: "From a lab template, deploys on push to main" },
  { icon: Lock, title: "Connected", text: "Database address on the app, team access in Neon, Fly and Vaultwarden" },
] as const;

export function SetupEmptyState({
  projectId,
  projectName,
  canSetUp,
  onLinkExisting,
  onStarted,
}: {
  projectId: string;
  projectName: string;
  canSetUp: boolean;
  onLinkExisting?: () => void;
  onStarted?: (run: SetupRunView) => void;
}) {
  const [open, setOpen] = useState(false);
  const { actionBtnPrimary } = useOsChrome();

  return (
    <section aria-label="Nothing set up" className="grid gap-8 rounded-os-card bg-os-hover p-10 md:grid-cols-2">
      <div className="flex flex-col gap-5">
        <h2 className="font-heading text-2xl font-medium text-foreground">Nothing is set up for this project yet</h2>
        {canSetUp && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={cn(actionBtnPrimary)} onClick={() => setOpen(true)}>
              Set up infrastructure
            </button>
            {onLinkExisting && (
              <Button variant="secondary" onClick={onLinkExisting}>
                Link existing
              </Button>
            )}
          </div>
        )}
      </div>
      <ul className="overflow-hidden rounded-os-card bg-os-card">
        {PARTS.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex items-start gap-3 border-b border-os-container px-4 py-3 last:border-b-0">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-os-container">
              <Icon aria-hidden className="h-4 w-4 text-os-grey" />
            </span>
            <div className="flex flex-col">
              <span className="text-sm font-semibold text-foreground">{title}</span>
              <span className="text-xs text-os-grey">{text}</span>
            </div>
          </li>
        ))}
      </ul>
      {canSetUp && (
        <SetupDialog open={open} onClose={() => setOpen(false)} projectId={projectId} projectName={projectName} onStarted={onStarted} />
      )}
    </section>
  );
}
