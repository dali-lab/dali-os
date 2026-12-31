import { eventDateBlock } from "~/members/lib/community-view";
import { cn } from "~/lib/cn";

/** The month over the day, like a page from a wall calendar. The text beside it still says when. */
export function DateTile({ at, timeZone, className }: { at: string; timeZone: string; className?: string }) {
  const { month, day } = eventDateBlock(at, timeZone);
  return (
    <span
      className={cn(
        "flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-os-item bg-os-well text-foreground",
        className,
      )}
    >
      <span className="text-xs font-bold leading-none">{month}</span>
      <span className="mt-0.5 text-lg font-bold leading-none">{day}</span>
    </span>
  );
}
