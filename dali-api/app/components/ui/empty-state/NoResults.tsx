import type { ReactNode } from "react";
import { Button } from "~/components/ui/Button";
import { cn } from "~/lib/cn";
import { EMPTY_STATE_ART } from "./art";

const SearchArt = EMPTY_STATE_ART.search;

export function NoResults({
  title,
  children,
  onClear,
  compact = false,
  className,
}: {
  title: ReactNode;
  children?: ReactNode;
  onClear?: () => void;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div data-no-results className={cn("flex flex-col items-center gap-3 px-3 py-10 text-center", className)}>
      {!compact && (
        <div className="os-empty-art mb-4">
          <SearchArt />
        </div>
      )}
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
