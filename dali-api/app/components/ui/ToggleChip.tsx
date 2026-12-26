import { useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { toneClass, type Tone } from "~/components/ui/tone";
import { cn } from "~/lib/cn";
import { Tooltip } from "./floating/Tooltip";

/** A pill that toggles on and off, for picking several options from a short set (an audience). `shape="circle"` is the compact round chip (weekday initials). */
export function ToggleChip({
  on,
  onToggle,
  children,
  disabled,
  locked,
  disabledReason,
  shape = "pill",
  tone,
  title,
}: {
  on: boolean;
  onToggle: () => void;
  children: ReactNode;
  disabled?: boolean;
  /** Fixed at its value but shown at full strength (a fact on record), unlike `disabled`. */
  locked?: boolean;
  /** Why it can't change right now. It stays reachable and says so on hover, focus and tap. */
  disabledReason?: string | null | false;
  shape?: "pill" | "circle";
  /** The color it takes when picked, for choices that are good or bad. */
  tone?: Tone;
  title?: string;
}) {
  const chip = (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled || locked}
      aria-disabled={disabledReason ? true : undefined}
      title={title}
      onClick={disabledReason ? undefined : onToggle}
      className={cn(
        "inline-flex items-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        locked || disabledReason ? cn("cursor-default", !!disabledReason && !on && "opacity-50") : "disabled:cursor-not-allowed disabled:opacity-50",
        shape === "circle"
          ? cn(
              "h-[40px] w-[40px] justify-center rounded-full text-sm font-medium",
              on ? "bg-os-accent text-os-on-accent" : "bg-os-well text-muted-foreground",
            )
          : cn(
              "h-control gap-1.5 rounded-lg border px-3 text-sm touch:min-h-[40px]",
              on
                ? tone ? toneClass(tone) : "border-os-accent-ink bg-os-accent-ink/15 text-os-accent-ink"
                : "border-border text-muted-foreground hover:border-os-container-hi hover:text-foreground",
            ),
      )}
    >
      {on && shape === "pill" && <Check className="size-icon-sm" strokeWidth={3} aria-hidden />}
      {children}
    </button>
  );
  return disabledReason ? <Tooltip content={disabledReason} variant="rich" openOnTap>{chip}</Tooltip> : chip;
}

export type ToggleChipOption = { value: string; label: ReactNode; title?: string; disabled?: boolean };

/** A set of `ToggleChip`s that picks several values. With `name`, each picked value posts as its own repeated field inside a plain `<Form>`. */
export function ToggleChipGroup({
  options,
  value,
  defaultValue = [],
  onChange,
  name,
  ariaLabel,
  shape,
  className,
}: {
  options: ToggleChipOption[];
  value?: string[];
  defaultValue?: string[];
  onChange?: (next: string[]) => void;
  name?: string;
  ariaLabel: string;
  shape?: "pill" | "circle";
  className?: string;
}) {
  const [inner, setInner] = useState(defaultValue);
  const picked = value ?? inner;
  const toggle = (v: string) => {
    const next = picked.includes(v) ? picked.filter((p) => p !== v) : options.map((o) => o.value).filter((o) => o === v || picked.includes(o));
    if (value === undefined) setInner(next);
    onChange?.(next);
  };
  return (
    <div role="group" aria-label={ariaLabel} className={cn("flex flex-wrap gap-2", className)}>
      {options.map((o) => (
        <ToggleChip key={o.value} on={picked.includes(o.value)} onToggle={() => toggle(o.value)} disabled={o.disabled} shape={shape} title={o.title}>
          {o.label}
        </ToggleChip>
      ))}
      {name && options.filter((o) => picked.includes(o.value)).map((o) => <input key={o.value} type="hidden" name={name} value={o.value} />)}
    </div>
  );
}
