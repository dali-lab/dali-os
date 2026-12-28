import { useEffect, useRef } from "react";
import type { InputHTMLAttributes, ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "~/lib/cn";

// Custom checkbox — a real native <input type="checkbox"> kept accessible (and
// so still keyboard-driven + submitted in a <Form> via `name`/`defaultChecked`
// + controllable via `checked`/`onChange`), visually hidden, with a styled box
// and check rendered as SIBLINGS AFTER it so Tailwind's `peer-checked:` can
// reach them (a nested check can't be targeted by the peer modifier).

/** The box's corners, for a stand-in drawn beside real checkboxes. */
export const CHECKBOX_SHAPE = "rounded-[4px]";

export type CheckboxTone = "brand" | "os" | "success" | "warning";

const CHECKED_TONE: Record<CheckboxTone, string> = {
  brand: "peer-checked:border-accent-coral peer-checked:bg-accent-coral peer-indeterminate:border-accent-coral peer-indeterminate:bg-accent-coral peer-focus-visible:ring-accent-coral/40",
  os: "peer-checked:border-os-accent-ink peer-checked:bg-os-accent peer-indeterminate:border-os-accent-ink peer-indeterminate:bg-os-accent peer-focus-visible:ring-ring",
  success: "peer-checked:border-os-green peer-checked:bg-os-green peer-indeterminate:border-os-green peer-indeterminate:bg-os-green peer-focus-visible:ring-os-green/40",
  warning: "peer-checked:border-os-amber peer-checked:bg-os-amber peer-indeterminate:border-os-amber peer-indeterminate:bg-os-amber peer-focus-visible:ring-os-amber/40",
};

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label?: ReactNode;
  description?: ReactNode;
  /** className goes on the wrapping <label>. */
  className?: string;
  /** "os" fills the checked state with the dali.os accent instead of brand coral; "success" and "warning" use the status colors. */
  tone?: CheckboxTone;
  /** Some, not all, of what this stands for is selected: a dash in place of the check. */
  indeterminate?: boolean;
}

export function Checkbox({ label, description, className, disabled, tone = "brand", indeterminate = false, ...props }: CheckboxProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (inputRef.current) inputRef.current.indeterminate = indeterminate;
  });
  const ink = tone === "brand" ? "text-white" : "text-os-on-accent";
  const statusTone = tone === "success" || tone === "warning";
  return (
    <label
      onMouseDown={(e) => {
        if (e.shiftKey) e.preventDefault();
      }}
      className={cn(
        "inline-flex items-start gap-2",
        disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
        className,
      )}
    >
      <span className={"relative mt-px h-[16px] w-[16px] shrink-0"}>
        <input ref={inputRef} type="checkbox" disabled={disabled} className="peer sr-only" {...props} />
        <span
          aria-hidden="true"
          data-tone={statusTone ? tone : undefined}
          className={cn(
            CHECKBOX_SHAPE,
            "dali-check absolute inset-0 border-[1.5px] border-os-field-edge bg-os-field transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-offset-1",
            CHECKED_TONE[tone],
          )}
        />
        {indeterminate ? (
          <span
            data-dash
            aria-hidden="true"
            className={cn("dali-check-mark pointer-events-none absolute inset-0 m-auto h-0.5 w-2 rounded-full bg-current", ink)}
          />
        ) : (
          <Check
            aria-hidden="true"
            strokeWidth={3}
            className={cn(
              "dali-check-mark pointer-events-none absolute inset-0 h-full w-full scale-[0.65] opacity-0 transition-opacity peer-checked:opacity-100",
              ink,
            )}
          />
        )}
      </span>
      {(label || description) && (
        <span className="flex min-w-0 flex-col">
          {label && <span className={"text-sm text-foreground"}>{label}</span>}
          {description && <span className="text-xs text-muted-foreground">{description}</span>}
        </span>
      )}
    </label>
  );
}
