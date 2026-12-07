import type { ReactNode } from "react";

export type EmptyStateArt = "default" | "columns" | "search" | "pairs";

const COLUMN_BARS = ["bg-[var(--os-status-todo-edge)]", "bg-[var(--os-status-progress-edge)]", "bg-[var(--os-status-done-edge)]"];

function Row({ className }: { className: string }) {
  return (
    <div className={`flex items-center gap-1.5 ${className}`}>
      <div className="h-2.5 w-2 rounded-[2px] bg-os-container-hi" />
      <div className="h-1 w-10 rounded-full bg-os-container" />
    </div>
  );
}

function PlusBadge({ className }: { className: string }) {
  return (
    <div className={`absolute flex h-4 w-4 items-center justify-center rounded-full bg-os-accent ${className}`}>
      <div className="h-1.5 w-1.5 -translate-y-px rotate-45 border-b-2 border-r-2 border-os-nav" />
    </div>
  );
}

function ColumnsArt() {
  return (
    <div data-empty-state-art="columns" className="relative flex h-14 w-28 gap-1.5" aria-hidden>
      {COLUMN_BARS.map((bar, i) => (
        <div key={bar} className="flex flex-1 flex-col gap-1.5 rounded-md border-2 border-dashed border-os-container-hi p-1.5">
          <div className={`h-1 w-4 rounded-full ${bar}`} />
          <div className="h-1.5 rounded-[2px] bg-os-container opacity-60" />
          {i !== 1 && <div className="h-1.5 rounded-[2px] bg-os-container opacity-40" />}
        </div>
      ))}
      <PlusBadge className="-bottom-2 -right-2" />
    </div>
  );
}

function SearchArt() {
  return (
    <div data-empty-state-art="search" className="relative flex h-14 w-24 flex-col gap-1.5 rounded-lg border-2 border-dashed border-os-container-hi p-2" aria-hidden>
      <Row className="opacity-60" />
      <Row className="opacity-40" />
      <div className="absolute -bottom-3 -right-3 h-6 w-6 rounded-full border-2 border-os-accent" />
      <div className="absolute -bottom-4 -right-4 h-2 w-0.5 -rotate-45 rounded-full bg-os-accent" />
    </div>
  );
}

function PairsArt() {
  return (
    <div
      data-empty-state-art="pairs"
      className="flex h-14 w-28 items-center gap-1.5 rounded-lg border-2 border-dashed border-os-container-hi px-2.5"
      aria-hidden
    >
      <div className="h-5 w-5 shrink-0 rounded-full bg-os-container-hi" />
      <div className="flex-1 border-t-2 border-dashed border-os-accent" />
      <div className="h-5 w-5 shrink-0 rounded-full bg-os-container-hi" />
    </div>
  );
}

function DefaultArt() {
  return (
    <div
      data-empty-state-art
      className="relative flex h-14 w-24 flex-col gap-1.5 rounded-lg border-2 border-dashed border-os-container-hi p-2"
      aria-hidden
    >
      <Row className="opacity-60" />
      <div className="flex items-center gap-1.5 opacity-40">
        <div className="h-2.5 w-2 rounded-[2px] bg-os-container-hi" />
        <div className="h-1 w-8 rounded-full bg-os-container" />
      </div>
      <PlusBadge className="-bottom-2 left-1/2 -translate-x-1/2" />
    </div>
  );
}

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
  return (
    <div className={`flex flex-col items-center gap-4 px-3 py-8 text-center ${className ?? ""}`}>
      {art === "columns" ? (
        <ColumnsArt />
      ) : art === "search" ? (
        <SearchArt />
      ) : art === "pairs" ? (
        <PairsArt />
      ) : (
        <DefaultArt />
      )}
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
