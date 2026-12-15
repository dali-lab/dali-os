import { cn } from "~/lib/cn";
import { tileColor, tileLetter } from "~/drive/lib/space-ui";

const SIZES = { sm: "h-5 w-5 rounded-md text-[11px]", md: "h-7 w-7 rounded-lg text-xs", xl: "h-14 w-14 rounded-xl text-2xl" } as const;

/** A space's tile: its emoji when it has one, else its first letter on a fill picked from its id. */
export function SpaceTile({ id, name, iconEmoji, size = "sm" }: { id: string; name: string; iconEmoji: string | null; size?: keyof typeof SIZES }) {
  return (
    <span
      aria-hidden
      data-testid="space-tile"
      className={cn("inline-flex shrink-0 items-center justify-center font-semibold", SIZES[size], tileColor(id))}
    >
      {iconEmoji || tileLetter(name)}
    </span>
  );
}
