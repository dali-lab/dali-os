import type { ReactElement, ReactNode } from "react";
import { X } from "lucide-react";
import { Menu } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { cn } from "~/lib/cn";
import { Z } from "~/components/ui/z";

export const BAR_TRIGGER =
  "inline-flex h-8 items-center whitespace-nowrap rounded-md px-2.5 text-sm font-medium text-foreground transition-colors hover:bg-os-hover touch:min-h-[40px]";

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
        "fixed inset-x-4 bottom-6 mx-auto flex w-fit flex-wrap items-center gap-1 rounded-2xl md:rounded-full border border-os-container bg-os-raised px-3 py-1.5 text-foreground shadow-[0_16px_40px_var(--color-os-shadow)] motion-safe:animate-bar-pop",
        Z.chrome,
        busy && "pointer-events-none opacity-70",
      )}
    >
      <span className="whitespace-nowrap px-2 text-sm font-medium">{count} selected</span>
      <span className="text-os-muted" aria-hidden>·</span>
      {children}
      <IconButton label="Clear selection" icon={X} tooltipSide="top" className="max-md:ml-auto" onClick={onClear} />
    </div>
  );
}
