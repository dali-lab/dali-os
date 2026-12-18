import { Frown, Meh, Smile } from "lucide-react";
import { cn } from "~/lib/cn";
import { VIBE_META, type Vibe } from "../lib/vibe";

export const VIBE_ICON = { Good: Smile, Ok: Meh, Bad: Frown } as const;

/** The pill's shape, shared by the note card's picker and the hover preview so they can't drift. */
export const VIBE_PILL_BASE = "inline-flex h-8 items-center gap-1.5 rounded-os-item border px-2.5 text-sm transition-colors";

/** A rating as it looks when selected: the same pill the note card shows. */
export function VibePill({ vibe }: { vibe: Vibe }) {
  const Icon = VIBE_ICON[vibe];
  return (
    <span className={cn(VIBE_PILL_BASE, VIBE_META[vibe].pill)}>
      <Icon className="size-4" aria-hidden />
      {VIBE_META[vibe].label}
    </span>
  );
}
