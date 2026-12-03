import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "~/lib/cn";

export type SegmentedOption<T extends string> = {
  value: T;
  label: string;
  count?: number;
  disabled?: boolean;
};

/** A short either/or choice drawn as one pill with a thumb that slides to the
 *  picked side. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  fullWidth = false,
  size = "sm",
  pill = false,
  className,
}: {
  value: T;
  onChange: (next: T) => void;
  options: SegmentedOption<T>[];
  ariaLabel: string;
  /** Stretch across the container, splitting it evenly between options. */
  fullWidth?: boolean;
  size?: "sm" | "md";
  /** Fully rounded capsule instead of the square-cornered switcher. */
  pill?: boolean;
  className?: string;
}) {
  const groupRef = useRef<HTMLDivElement | null>(null);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
  const idx = options.findIndex((o) => o.value === value);

  useLayoutEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    const measure = () => {
      const el = group.querySelectorAll<HTMLButtonElement>("[role='radio']")[idx];
      // Unmeasurable (jsdom, display:none): fall back to coloring the button.
      if (!el || el.offsetWidth === 0) {
        setThumb(null);
        return;
      }
      setThumb({ left: el.offsetLeft, width: el.offsetWidth });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(group);
    return () => ro.disconnect();
  }, [idx, options.length, fullWidth, size]);

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        // Square corners match the sidebar's active row; pill matches the
        // dali.os badge/pill shape language.
        pill ? "rounded-full" : "rounded-lg",
        "relative border border-border bg-muted/40",
        size === "md" ? "p-1" : "p-0.5",
        fullWidth ? "flex w-full" : "inline-flex",
        className,
      )}
    >
      {thumb && (
        <span
          aria-hidden
          className={cn(
            "absolute left-0 bg-background shadow-sm transition-[transform,width] duration-200 ease-out",
            pill ? "rounded-full" : "rounded-md",
            size === "md" ? "top-1 bottom-1" : "top-0.5 bottom-0.5",
          )}
          style={{ width: thumb.width, transform: `translateX(${thumb.left}px)` }}
        />
      )}
      {options.map((o) => {
        const checked = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={checked}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            className={cn(
              // 36px total at md (28px thumb inside the 4px-padded frame).
              "relative inline-flex items-center justify-center font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40",
              pill ? "rounded-full" : "rounded-md",
              size === "md" ? "h-7 text-sm" : "h-6 text-xs",
              // Full width splits the row evenly, so side padding would only
              // push a long label past its share.
              fullWidth ? "min-w-0 flex-1 truncate px-1.5" : size === "md" ? "px-4" : "px-3",
              "whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50",
              checked
                ? cn("text-foreground", !thumb && "bg-background shadow-sm")
                : "text-muted-foreground enabled:hover:text-foreground",
            )}
          >
            {o.label}
            {o.count != null && <span className="ml-1.5 tabular-nums opacity-60">{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
