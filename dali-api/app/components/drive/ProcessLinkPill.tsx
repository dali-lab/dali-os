import type { MouseEvent } from "react";
import { Tooltip } from "~/components/ui/floating";
import { Pill } from "~/components/ui/Pill";

type ProcessLinkPillProps = {
  label: string;
  href: string;
};

export function ProcessLinkPill({ label, href }: ProcessLinkPillProps) {
  function handleClick(e: MouseEvent) {
    e.stopPropagation();
    // Full navigation (round-trip) — the process page may be a server-rendered route.
    window.location.href = href;
  }

  return (
    <Tooltip content={`Linked process: ${label}`}>
      <button
        type="button"
        onClick={handleClick}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className="group inline-flex shrink-0 rounded-full"
      >
        <Pill className="transition-colors group-hover:bg-os-hover-strong">{label}</Pill>
      </button>
    </Tooltip>
  );
}
