import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";

/** Back, Today, forward, then the date being looked at. Calendar and Rooms share it. */
export function DateNav({
  step,
  onStep,
  onToday,
  onTodayNow = false,
  children,
}: {
  /** What the arrows move by, for their names: "Previous week". */
  step: "day" | "week" | "month";
  onStep: (delta: 1 | -1) => void;
  onToday: () => void;
  /** Today is already showing, so a phone leaves the button out. */
  onTodayNow?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <IconButton size="md" label={`Previous ${step}`} icon={ChevronLeft} onClick={() => onStep(-1)} />
      <Button variant="secondary" className={onTodayNow ? "max-md:hidden" : undefined} onClick={onToday}>
        Today
      </Button>
      <IconButton size="md" label={`Next ${step}`} icon={ChevronRight} onClick={() => onStep(1)} />
      {children}
    </div>
  );
}
