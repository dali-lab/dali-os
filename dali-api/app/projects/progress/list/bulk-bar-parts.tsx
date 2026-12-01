import type { ReactElement, ReactNode } from "react";
import { X } from "lucide-react";
import { Menu } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { cn } from "~/lib/cn";

export const BAR_TRIGGER = "inline-flex h-8 items-center rounded-md px-2.5 text-sm font-medium transition-colors hover:bg-background/15";

export function BarButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className={BAR_TRIGGER} onClick={onClick}>
      {children}
    </button>
  );
}

export function BarMenu({ label, children }: { label: string; children: ReactNode }) {
  const trigger: ReactElement = <button type="button" className={BAR_TRIGGER}>{label}</button>;
  return (
    <Menu trigger={trigger} ariaLabel={label}>
      {children}
    </Menu>
  );
}

export function BulkBarShell({
  count,
  busy,
  ariaLabel,
  testId,
  onClear,
  children,
}: {
  count: number;
  busy: boolean;
  ariaLabel: string;
  testId: string;
  onClear: () => void;
  children: ReactNode;
}) {
  return (
    <div
      role="toolbar"
      aria-label={ariaLabel}
      data-testid={testId}
      className={cn(
        "fixed bottom-6 left-1/2 z-30 flex max-w-[calc(100%-2rem)] -translate-x-1/2 flex-wrap items-center gap-1 rounded-full bg-foreground px-3 py-1.5 text-background shadow-[0_16px_40px_var(--color-os-shadow)]",
        busy && "pointer-events-none opacity-70",
      )}
    >
      <span className="whitespace-nowrap px-2 text-sm font-medium">{count} selected</span>
      <span className="text-background/50" aria-hidden>·</span>
      {children}
      <IconButton label="Clear selection" icon={X} tooltipSide="top" onClick={onClear} className="text-background hover:bg-background/15" />
    </div>
  );
}
