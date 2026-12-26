import type { ReactNode } from "react";
import { cn } from "~/lib/cn";

/** A soft glow behind the pages someone learns on. The panels on it stay solid. */
export function JourneyGround({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn("os-journey-ground", className)}>
      <div aria-hidden className="os-journey-glow" />
      {children}
    </div>
  );
}
