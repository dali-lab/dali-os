import type { ReactNode } from "react";

export const FRAME = "rounded-lg border-2 border-dashed border-os-container-hi";

export function Tile({
  art,
  wide = false,
  className = "",
  children,
}: {
  art: string;
  wide?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      data-empty-state-art={art}
      className={`relative flex h-14 ${wide ? "w-28" : "w-24"} items-center justify-center ${FRAME} ${className}`}
      aria-hidden
    >
      {children}
    </div>
  );
}

export function Row({ className, width = "w-10" }: { className: string; width?: string }) {
  return (
    <div className={`flex items-center gap-1.5 ${className}`}>
      <div className="h-2.5 w-2 rounded-[2px] bg-os-container-hi" />
      <div className={`h-1 ${width} rounded-full bg-os-container`} />
    </div>
  );
}

export function PlusBadge({ className }: { className: string }) {
  return (
    <div className={`absolute flex h-4 w-4 items-center justify-center rounded-full bg-os-accent ${className}`}>
      <div className="h-1.5 w-1.5 -translate-y-px rotate-45 border-b-2 border-r-2 border-os-nav" />
    </div>
  );
}

export function IconBadge({ icon }: { icon: ReactNode }) {
  return (
    <div className="absolute -bottom-2.5 -right-2.5 flex h-[22px] w-[22px] items-center justify-center rounded-full bg-os-accent text-os-on-accent">
      {icon}
    </div>
  );
}

export function CheckGlyph({ className = "h-3 w-3" }: { className?: string }) {
  return (
    <svg viewBox="0 0 12 12" fill="none" className={className}>
      <path d="M2.5 6.2l2.3 2.3 4.7-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Sheet({ className }: { className: string }) {
  return (
    <div className={`flex w-[26px] flex-col gap-1 rounded-t-[4px] bg-os-card px-1 py-[5px] ${className}`}>
      <div className="h-[3px] w-3.5 rounded-full bg-os-container-hi" />
      <div className="h-[3px] rounded-full bg-os-container" />
      <div className="h-[3px] rounded-full bg-os-container" />
    </div>
  );
}
