import type { ReactNode } from "react";
import { Button } from "~/components/ui/Button";
import { cn } from "~/lib/cn";

/** A list its search or filters emptied. The page has content, so there is no drawing: only what didn't match and the way back. */
export function NoResults({
  title,
  children,
  onClear,
  className,
}: {
  title: ReactNode;
  children?: ReactNode;
  onClear?: () => void;
  className?: string;
}) {
  return (
    <div data-no-results className={cn("flex flex-col items-center gap-3 px-3 py-10 text-center", className)}>
      <div className="flex flex-col gap-1">
        <p className="text-base font-semibold text-foreground">{title}</p>
        {children && <p className="text-sm text-muted-foreground">{children}</p>}
      </div>
      {onClear && (
        <Button variant="secondary" onClick={onClear}>
          Clear filters
        </Button>
      )}
    </div>
  );
}
