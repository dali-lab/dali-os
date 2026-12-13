import type { ReactNode } from "react";
import { EMPTY_STATE_ART, type EmptyStateArt } from "./art";

export type { EmptyStateArt };

export function EmptyState({
  title,
  children,
  actions,
  className,
  art = "default",
}: {
  title?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
  art?: EmptyStateArt;
}) {
  const Art = EMPTY_STATE_ART[art];
  return (
    <div className={`flex flex-col items-center gap-4 px-3 py-8 text-center ${className ?? ""}`}>
      <Art />
      {(title || children) && (
        <div className="flex flex-col gap-1">
          {title && <p className="text-sm font-semibold text-foreground">{title}</p>}
          {children && <p className="text-sm text-os-muted">{children}</p>}
        </div>
      )}
      {actions && <div className="flex flex-wrap items-center justify-center gap-2">{actions}</div>}
    </div>
  );
}
