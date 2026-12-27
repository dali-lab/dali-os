import { Loader2 } from "lucide-react";
import { cn } from "~/lib/cn";

const SIZES = { sm: "h-3.5 w-3.5", md: "h-4 w-4", lg: "h-9 w-9" } as const;

/** A loading indicator that says what it is waiting for to screen readers
 *  instead of printing "Stopping…" on the page. */
export function Spinner({
  label,
  size = "md",
  className,
}: {
  label: string;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <span role="status" className="inline-flex items-center">
      <Loader2 className={cn(SIZES[size], "animate-spin text-muted-foreground motion-reduce:animate-none", className)} aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  );
}
