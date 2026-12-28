import { Frown, Meh, Smile } from "lucide-react";
import { Pill } from "~/components/ui/Pill";
import { VIBE_META, type Vibe } from "../lib/vibe";

export const VIBE_ICON = { Good: Smile, Ok: Meh, Bad: Frown } as const;

export function VibePill({ vibe }: { vibe: Vibe }) {
  const Icon = VIBE_ICON[vibe];
  return (
    <Pill tone={VIBE_META[vibe].tone}>
      <Icon className="size-icon-sm" aria-hidden />
      {VIBE_META[vibe].label}
    </Pill>
  );
}
