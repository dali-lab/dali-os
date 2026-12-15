import { cn } from "~/lib/cn";
import type { ConsoleFigures as Figures } from "~/lib/infra/console-model";

function Tile({ value, label, amber }: { value: string; label: string; amber?: boolean }) {
  return (
    <div>
      <p className={cn("font-heading text-4xl font-semibold tabular-nums", amber ? "text-os-amber" : "text-foreground")}>{value}</p>
      <p className="mt-1 text-sm text-os-grey">{label}</p>
    </div>
  );
}

export function ConsoleFigures({ figures }: { figures: Figures }) {
  const needs = figures.needsYou;
  return (
    <div className="flex flex-wrap items-end gap-x-14 gap-y-5">
      <Tile value={figures.lastMonth == null ? "—" : `$${Math.round(figures.lastMonth).toLocaleString("en-US")}`} label="Fly and Neon last month, est." />
      <Tile value={String(figures.projectsWithInfra)} label="projects with infrastructure" />
      <Tile value={`${figures.flyRunning} of ${figures.flyTotal}`} label="Fly apps running" />
      <Tile value={String(needs)} label={needs === 1 ? "thing needs you" : "things need you"} amber={needs > 0} />
    </div>
  );
}
