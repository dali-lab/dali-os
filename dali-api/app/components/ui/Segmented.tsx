import { useLayoutEffect, useRef, useState, type ComponentType, type KeyboardEvent } from "react";
import { cn } from "~/lib/cn";

export type SegmentedOption<T extends string> = {
  value: T;
  label: string;
  count?: number;
  disabled?: boolean;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  /** Spoken name when the label alone doesn't say what the option does. */
  ariaLabel?: string;
  /** Amber ink on an unpicked option whose choice carries weight, such as a promotion. */
  tone?: "warning";
};

/** A short either/or choice drawn as one pill with a thumb that slides to the
 *  picked side. */
export function Segmented<T extends string>({
  value: controlled,
  defaultValue,
  onChange,
  name,
  look = "track",
  disabled = false,
  options,
  ariaLabel,
  fullWidth = false,
  size = "sm",
  pill = false,
  activation = "auto",
  className,
}: {
  /** Omit with `defaultValue` for an uncontrolled group; `""` means nothing picked. */
  value?: T | "";
  defaultValue?: T | "";
  onChange?: (next: T) => void;
  /** Posts the picked value under this name inside a plain `<Form>`; nothing is posted while nothing is picked. */
  name?: string;
  /** "track" is the sliding switcher; "pills" is a well of accent-filled pills (attendance); "tiles" is separate small squares (1-5 scores). */
  look?: "track" | "pills" | "tiles";
  disabled?: boolean;
  options: SegmentedOption<T>[];
  ariaLabel: string;
  /** Stretch across the container, splitting it evenly between options. */
  fullWidth?: boolean;
  size?: "sm" | "md";
  /** Fully rounded capsule instead of the square-cornered switcher. */
  pill?: boolean;
  /** "manual" makes arrow keys only move focus, for a choice that saves right away. */
  activation?: "auto" | "manual";
  className?: string;
}) {
  const [inner, setInner] = useState<T | "">(defaultValue ?? "");
  const value = controlled ?? inner;
  const track = look === "track";
  const groupRef = useRef<HTMLDivElement | null>(null);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
  const idx = options.findIndex((o) => o.value === value);

  useLayoutEffect(() => {
    const group = groupRef.current;
    if (!group || !track) return;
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
  }, [idx, options.length, fullWidth, size, track]);

  const pick = (next: T) => {
    if (controlled === undefined) setInner(next);
    onChange?.(next);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    for (let n = 1; n <= options.length; n++) {
      const target = options[(i + step * n + options.length * n) % options.length];
      if (target.disabled) continue;
      if (activation === "auto") pick(target.value);
      groupRef.current?.querySelectorAll<HTMLButtonElement>("[role='radio']")[options.indexOf(target)]?.focus();
      return;
    }
  };

  const tabbable = idx >= 0 ? idx : options.findIndex((o) => !o.disabled);

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        "relative",
        track
          ? cn(
              pill ? "rounded-full" : "rounded-lg",
              "border border-border bg-muted/40",
              size === "md" ? "p-1" : "p-0.5",
            )
          : look === "pills"
            ? "gap-1 rounded-os-item bg-os-well p-1"
            : "gap-0.5",
        fullWidth ? "flex w-full" : "inline-flex max-md:max-w-full max-md:overflow-x-auto max-md:no-scrollbar",
        className,
      )}
    >
      {name && value !== "" && <input type="hidden" name={name} value={value} />}
      {track && thumb && (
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
      {options.map((o, i) => {
        const checked = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={o.ariaLabel}
            disabled={disabled || o.disabled}
            tabIndex={i === tabbable ? 0 : -1}
            onClick={() => pick(o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              "relative inline-flex items-center justify-center font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-focus",
              "whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50",
              look === "pills" &&
                cn(
                  "rounded-os-item px-3.5 py-1.5 text-sm touch:min-h-[40px]",
                  checked ? "bg-os-accent text-os-on-accent" : "text-os-grey enabled:hover:text-foreground",
                ),
              look === "tiles" &&
                cn(
                  "h-7 w-7 rounded border text-xs touch:h-[40px] touch:w-[40px]",
                  checked
                    ? "border-os-accent bg-os-accent text-os-on-accent"
                    : "border-border text-muted-foreground enabled:hover:bg-muted",
                ),
              track &&
                cn(
                  pill ? "rounded-full" : "rounded-md",
                  size === "md" ? "h-7 text-sm touch:h-[40px]" : "h-6 text-xs touch:h-[40px] touch:text-sm",
                  // Full width splits the row evenly, so side padding would only
                  // push a long label past its share.
                  fullWidth ? "min-w-0 flex-1 truncate px-1.5" : size === "md" ? "px-4" : "px-3",
                  checked
                    ? cn("text-foreground", !thumb && "bg-background shadow-sm")
                    : o.tone === "warning"
                      ? "text-os-amber enabled:hover:bg-os-amber/10"
                      : "text-muted-foreground enabled:hover:text-foreground",
                ),
            )}
          >
            {o.icon && <o.icon className={o.tone ? "mr-0.5 h-3 w-3 shrink-0" : "mr-1.5 h-3.5 w-3.5 shrink-0"} aria-hidden />}
            {o.label}
            {o.count != null && <span className="ml-1.5 tabular-nums opacity-60">{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
