import type { HTMLAttributes } from "react";
import { toneClass, type Tone } from "~/components/ui/tone";
import { cn } from "~/lib/cn";

/** `tone` sets a card apart from its neighbors. Say why in its words. */
export function Card({ tone, className, ...props }: HTMLAttributes<HTMLDivElement> & { tone?: Tone }) {
  return <div className={cn("rounded-os-card border", tone ? toneClass(tone) : "bg-card border-border", className)} {...props} />;
}
