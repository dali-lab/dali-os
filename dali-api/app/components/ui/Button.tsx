import type { ButtonHTMLAttributes, Ref } from "react";
import { cn } from "~/lib/cn";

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
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClasses(variant, size, className, solid, tone)}
      {...props}
    />
  );
}
