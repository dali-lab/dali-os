import type { InputHTMLAttributes, ReactNode } from "react";
import { cn } from "~/lib/cn";

// Custom radio — same peer pattern as Checkbox (native <input type="radio"> kept
// accessible; styled ring + inner dot as siblings after it). Use one per option
// with a shared `name`, matching the existing usage.

export interface RadioProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label?: ReactNode;
  description?: ReactNode;
  className?: string;
  /** Rows the whole option (e.g. a graded answer) inside the one label, after the dot, in place of `label`/`description`. */
  children?: ReactNode;
}

export function Radio({ label, description, className, disabled, children, ...props }: RadioProps) {
  return (
    <label
      className={cn(
        children ? "flex items-center gap-3" : "inline-flex items-start gap-2",
        !children && (disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"),
        className,
      )}
    >
      <span className={cn("relative h-[16px] w-[16px] shrink-0", !children && "mt-0.5")}>
        <input type="radio" disabled={disabled} className="peer sr-only" {...props} />
        <span
          aria-hidden="true"
          className="dali-radio absolute inset-0 rounded-full border-[1.5px] border-os-field-edge bg-os-field transition-colors peer-checked:border-accent-coral peer-focus-visible:ring-2 peer-focus-visible:ring-accent-coral/40 peer-focus-visible:ring-offset-1"
        />
        <span
          aria-hidden="true"
          className="dali-radio-dot pointer-events-none absolute inset-0 m-auto h-2 w-2 rounded-full bg-accent-coral opacity-0 transition-opacity peer-checked:opacity-100"
        />
      </span>
      {children}
      {!children && (label || description) && (
        <span className="flex min-w-0 flex-col">
          {label && <span className="text-sm text-foreground">{label}</span>}
          {description && <span className="text-xs text-muted-foreground">{description}</span>}
        </span>
      )}
    </label>
  );
}
