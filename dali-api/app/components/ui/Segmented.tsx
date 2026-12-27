import { useLayoutEffect, useRef, useState, type ComponentType, type KeyboardEvent } from "react";
import { cn } from "~/lib/cn";

export type SegmentedOption<T extends string> = {
  value: T;
  label: string;
  count?: number;
  disabled?: boolean;
  testId?: string;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  /** Spoken name when the label alone doesn't say what the option does. */
  ariaLabel?: string;
  /** Amber ink on an unpicked option whose choice carries weight, such as a promotion. */
  tone?: "warning";
};

const THUMB = "bg-os-switch-thumb shadow-[0_0_0_1px_var(--color-os-container-hi)]";

/** Shows the same things another way, or sets a value that is saved: two to four
 *  choices in a grey box, never the section color. */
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
  iconOnly = false,
  activation = "auto",
  className,
}: {
  /** Omit with `defaultValue` for an uncontrolled group; `""` means nothing picked. */
  value?: T | "";
  defaultValue?: T | "";
  onChange?: (next: T) => void;
  /** Posts the picked value under this name inside a plain `<Form>`; nothing is posted while nothing is picked. */
  name?: string;
  /** "track" is the switch; "tiles" is separate small boxes (1-5 scores, a recommendation). */
  look?: "track" | "tiles";
  disabled?: boolean;
  options: SegmentedOption<T>[];
  ariaLabel: string;
  /** Stretch across the container, splitting it evenly between options. */
  fullWidth?: boolean;
  /** Shows each option's icon alone, with its label as the name and tooltip. */
  iconOnly?: boolean;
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
  }, [idx, options.length, fullWidth, iconOnly, track]);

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

  const tabbable = idx >= 0 && !options[idx].disabled ? idx : options.findIndex((o) => !o.disabled);

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        "relative",
        track ? "h-[28px] rounded-lg bg-os-well p-[2px] touch:h-[44px]" : "gap-0.5",
        fullWidth ? "flex w-full" : "inline-flex max-md:max-w-full max-md:overflow-x-auto max-md:no-scrollbar",
        className,
      )}
    >
      {name && value !== "" && <input type="hidden" name={name} value={value} />}
      {track && thumb && (
        <span
          aria-hidden
          className={cn("absolute bottom-[2px] left-0 top-[2px] rounded-md", THUMB, "transition-[transform,width] duration-open motion-reduce:transition-none")}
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
            aria-label={o.ariaLabel ?? (iconOnly ? o.label : undefined)}
            title={iconOnly ? o.label : undefined}
            data-testid={o.testId}
            disabled={disabled || o.disabled}
            tabIndex={i === tabbable ? 0 : -1}
            onClick={() => pick(o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              "relative inline-flex items-center justify-center font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              "whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50",
              look === "tiles" &&
                cn(
                  "h-7 min-w-7 rounded-lg border px-2 text-xs touch:h-[40px] touch:min-w-[40px]",
                  checked
                    ? "border-foreground bg-foreground text-background"
                    : "border-border text-muted-foreground enabled:hover:bg-muted",
                ),
              track &&
                cn(
                  "h-full rounded-lg text-xs touch:h-[40px] touch:text-sm",
                  // Full width splits the row evenly, so side padding would only
                  // push a long label past its share.
                  fullWidth ? "min-w-0 flex-1 truncate px-1.5" : iconOnly ? "w-[28px] touch:w-[40px]" : "px-[10px]",
                  checked
                    ? cn("text-foreground", !thumb && THUMB)
                    : o.tone === "warning"
                      ? "text-os-amber enabled:hover:bg-os-amber/10"
                      : "text-muted-foreground enabled:hover:text-foreground",
                ),
            )}
          >
            {o.icon && <o.icon className={cn("shrink-0", o.tone ? "size-icon-sm" : "size-icon-sm", !iconOnly && (o.tone ? "mr-0.5" : "mr-1.5"))} aria-hidden />}
            {!iconOnly && o.label}
            {o.count != null && <span className="ml-1.5 font-normal tabular-nums">{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
