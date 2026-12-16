import type { InputHTMLAttributes, ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "~/lib/cn";

// Custom checkbox — a real native <input type="checkbox"> kept accessible (and
// so still keyboard-driven + submitted in a <Form> via `name`/`defaultChecked`
// + controllable via `checked`/`onChange`), visually hidden, with a styled box
// and check rendered as SIBLINGS AFTER it so Tailwind's `peer-checked:` can
// reach them (a nested check can't be targeted by the peer modifier).

export type CheckboxTone = "brand" | "os" | "success" | "warning";

const CHECKED_TONE: Record<CheckboxTone, string> = {
  brand: "peer-checked:border-accent-coral peer-checked:bg-accent-coral peer-focus-visible:ring-accent-coral/40",
  os: "peer-checked:border-os-accent peer-checked:bg-os-accent peer-focus-visible:ring-os-focus",
  success: "peer-checked:border-os-green peer-checked:bg-os-green peer-focus-visible:ring-os-green/40",
  warning: "peer-checked:border-os-amber peer-checked:bg-os-amber peer-focus-visible:ring-os-amber/40",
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
}

export function Checkbox({ label, description, className, disabled, tone = "brand", size = "md", shape = "auto", ...props }: CheckboxProps) {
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
        <input type="checkbox" disabled={disabled} className="peer sr-only" {...props} />
        <span
          aria-hidden="true"
          data-tone={statusTone ? tone : undefined}
          className={cn(
            "dali-check absolute inset-0 border border-border bg-background transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-offset-1",
            shape === "square" ? "rounded-[4px]" : size === "lg" ? "rounded-full" : "rounded",
            CHECKED_TONE[tone],
          )}
        />
        <Check
          aria-hidden="true"
          strokeWidth={3}
          className={cn(
            "dali-check-mark pointer-events-none absolute inset-0 h-full w-full scale-[0.65] opacity-0 transition-opacity peer-checked:opacity-100",
            tone === "brand" ? "text-white" : "text-os-on-accent",
          )}
        />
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
