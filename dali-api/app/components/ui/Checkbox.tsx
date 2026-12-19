import { useEffect, useRef } from "react";
import type { InputHTMLAttributes, ReactNode } from "react";
import { Check, Minus } from "lucide-react";
import { cn } from "~/lib/cn";

// Custom checkbox — a real native <input type="checkbox"> kept accessible (and
// so still keyboard-driven + submitted in a <Form> via `name`/`defaultChecked`
// + controllable via `checked`/`onChange`), visually hidden, with a styled box
// and check rendered as SIBLINGS AFTER it so Tailwind's `peer-checked:` can
// reach them (a nested check can't be targeted by the peer modifier).

export type CheckboxTone = "brand" | "os" | "success" | "warning";

const CHECKED_TONE: Record<CheckboxTone, string> = {
  brand: "peer-checked:border-accent-coral peer-checked:bg-accent-coral peer-indeterminate:border-accent-coral peer-indeterminate:bg-accent-coral peer-focus-visible:ring-accent-coral/40",
  os: "peer-checked:border-os-accent peer-checked:bg-os-accent peer-indeterminate:border-os-accent peer-indeterminate:bg-os-accent peer-focus-visible:ring-os-focus",
  success: "peer-checked:border-os-green peer-checked:bg-os-green peer-indeterminate:border-os-green peer-indeterminate:bg-os-green peer-focus-visible:ring-os-green/40",
  warning: "peer-checked:border-os-amber peer-checked:bg-os-amber peer-indeterminate:border-os-amber peer-indeterminate:bg-os-amber peer-focus-visible:ring-os-amber/40",
};

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "size"> {
  label?: ReactNode;
  description?: ReactNode;
  /** className goes on the wrapping <label>. */
  className?: string;
  /** "os" fills the checked state with the dali.os accent instead of brand coral; "success" and "warning" use the status colors. */
  tone?: CheckboxTone;
  /** "lg" is the dali.os page scale: a 20px round check and a 16px label. */
  size?: "md" | "lg";
  /** "square" keeps a 4px corner at any size (a table's status box). */
  shape?: "auto" | "square";
  /** Partial selection (a select-all over some rows): a minus in the filled box, aria-checked="mixed". Wins over `checked` visually. */
  indeterminate?: boolean;
}

export function Checkbox({ label, description, className, disabled, tone = "brand", size = "md", shape = "auto", indeterminate = false, ...props }: CheckboxProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (inputRef.current) inputRef.current.indeterminate = indeterminate;
  }, [indeterminate]);
  const glyphTone = tone === "brand" ? "text-white" : "text-os-on-accent"; // style-fit-ignore: unchanged brand coral glyph, same pair as Button primary
  const statusTone = tone === "success" || tone === "warning";
  return (
    <label
      onMouseDown={(e) => {
        if (e.shiftKey) e.preventDefault();
      }}
      className={cn(
        cn("inline-flex items-start", size === "lg" ? "gap-3" : "gap-2"),
        disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
        className,
      )}
    >
      <span className={cn("relative mt-0.5 shrink-0", size === "lg" ? "h-5 w-5" : "h-4 w-4")}>
        <input ref={inputRef} type="checkbox" disabled={disabled} className="peer sr-only" {...props} aria-checked={indeterminate ? "mixed" : undefined} />
        <span
          aria-hidden="true"
          data-tone={statusTone ? tone : undefined}
          className={cn(
            "dali-check absolute inset-0 border border-border bg-background transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-offset-1",
            shape === "square" ? "rounded-[4px]" : size === "lg" ? "rounded-full" : "rounded",
            CHECKED_TONE[tone],
          )}
        />
        {indeterminate ? (
          <Minus
            aria-hidden="true"
            strokeWidth={2.5}
            data-indeterminate-mark=""
            className={cn("pointer-events-none absolute inset-0 h-full w-full scale-[0.65]", glyphTone)}
          />
        ) : (
          <Check
            aria-hidden="true"
            strokeWidth={3}
            className={cn(
              "dali-check-mark pointer-events-none absolute inset-0 h-full w-full scale-[0.65] opacity-0 transition-opacity peer-checked:opacity-100",
              glyphTone,
            )}
          />
        )}
      </span>
      {(label || description) && (
        <span className="flex min-w-0 flex-col">
          {label && <span className={cn(size === "lg" ? "text-base" : "text-sm", "text-foreground")}>{label}</span>}
          {description && <span className="text-xs text-muted-foreground">{description}</span>}
        </span>
      )}
    </label>
  );
}
