import type { ReactNode } from "react";
import { CircleAlert, CircleCheck, Info, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { cn } from "~/lib/cn";

export type NoticeTone = "info" | "warning" | "danger" | "success";

const TONE: Record<NoticeTone, { icon: LucideIcon; ink: string }> = {
  info: { icon: Info, ink: "text-os-accent-ink" },
  warning: { icon: TriangleAlert, ink: "text-os-amber" },
  danger: { icon: CircleAlert, ink: "text-destructive" },
  success: { icon: CircleCheck, ink: "text-os-green" },
};

/** A message in the page or a dialog: an icon in its tone, the words, then what you can do about it. */
export function Notice({
  tone = "info",
  icon,
  action,
  onClose,
  className,
  children,
  ...rest
}: {
  tone?: NoticeTone;
  icon?: LucideIcon;
  action?: ReactNode;
  onClose?: () => void;
  className?: string;
  children: ReactNode;
  id?: string;
  title?: string;
  role?: "alert" | "status" | "note";
  "data-testid"?: string;
  "aria-label"?: string;
}) {
  const Icon = icon ?? TONE[tone].icon;
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      {...rest}
      data-notice={tone}
      className={cn(
        "flex min-h-[44px] items-center gap-3 max-sm:flex-wrap rounded-os-card border border-border bg-card px-4 py-2.5 text-left text-sm text-foreground",
        className,
      )}
    >
      <Icon className={cn("size-icon shrink-0", TONE[tone].ink)} aria-hidden />
      <div className="min-w-0 flex-1 max-sm:min-w-[60%]">{children}</div>
      {action && <div className="flex shrink-0 items-center gap-2 max-sm:order-last max-sm:basis-full max-sm:pl-7">{action}</div>}
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Dismiss" className="os-icon-btn -mr-2 shrink-0">
          <X className="size-icon" aria-hidden />
        </button>
      )}
    </div>
  );
}
