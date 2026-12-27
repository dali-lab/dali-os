import type { ButtonHTMLAttributes, MouseEvent, Ref } from "react";
import { LoaderCircle } from "lucide-react";
import { cn } from "~/lib/cn";
import { Tooltip } from "./floating/Tooltip";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "destructive";
export type ButtonTone = "danger";
/** 32px by default; "sm" is 28px, for a button inside a row or a card. */
export type ButtonSize = "sm" | "md";

/**
 * The button look for a `<Link>`, `<a>` or `<label>` that acts as one. The look
 * lives in app.css under `.dali-btn` in the components layer, so any utility a
 * caller passes wins.
 */
export function buttonClasses(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  className?: string,
  solid = false,
  tone?: ButtonTone,
): string {
  return cn(
    `dali-btn dali-btn--${variant}`,
    size === "sm" && "dali-btn--sm",
    solid && "dali-btn--solid",
    tone === "danger" && "dali-btn--danger",
    className,
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Full-strength brand fill inside the dali.os shell, where primary is otherwise pastel. */
  solid?: boolean;
  /** A red label on a grey or ghost button, for an action that removes or rejects. */
  tone?: ButtonTone;
  /** The action is running: a spinner takes the icon's place, and the words and width stay. */
  pending?: boolean;
  /** Why it can't be used right now. The button turns grey but stays reachable, and says so on hover, focus and tap. */
  disabledReason?: string | null | false;
  /** React 19 forwards `ref` as a plain prop; typed here so callers can pass one. */
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  variant = "primary",
  size = "md",
  solid,
  tone,
  className,
  type = "button",
  pending = false,
  disabled,
  disabledReason,
  children,
  ...props
}: ButtonProps) {
  if (disabledReason && !pending) {
    return (
      <Tooltip content={disabledReason} variant="rich" openOnTap>
        <button
          {...props}
          type={type}
          className={buttonClasses(variant, size, className, solid, tone)}
          aria-disabled="true"
          data-explains
          onClick={(e: MouseEvent) => e.preventDefault()}
        >
          {children}
        </button>
      </Tooltip>
    );
  }
  return (
    <button
      type={type}
      className={buttonClasses(variant, size, className, solid, tone)}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      {...props}
    >
      {pending && <LoaderCircle className="dali-btn-spinner" aria-hidden />}
      {children}
    </button>
  );
}
