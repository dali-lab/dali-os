import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Link, type LinkProps } from "react-router";
import { LoaderCircle, type LucideIcon } from "lucide-react";
import { cn } from "~/lib/cn";
import { Tooltip } from "./floating/Tooltip";

/** "sm" is 28px, in a row, a card or beside a field; "md" is 32px, in a page row, a bar or a header. */
export type IconButtonSize = "sm" | "md";
export type IconButtonTone = "default" | "destructive";

/** The look alone, for a trigger another component draws. The rules live in app.css under `.os-icon-btn`. */
export function iconButtonClass(size: IconButtonSize = "sm", className?: string, tone: IconButtonTone = "default") {
  return cn("os-icon-btn", size === "md" && "os-icon-btn--md", tone === "destructive" && "os-icon-btn--danger", className);
}

type Look = {
  /** Becomes both the accessible name and the tooltip. */
  label: string;
  /** Says more than the name, such as the note a button opens. */
  tooltip?: ReactNode;
  icon: LucideIcon;
  size?: IconButtonSize;
  tone?: IconButtonTone;
  iconClassName?: string;
  /** Prefer `top` in table headers where a bottom tip would be clipped. */
  tooltipSide?: "top" | "bottom";
  shortcut?: string;
};

const tip = ({ label, tooltip, shortcut }: Pick<Look, "label" | "tooltip" | "shortcut">) => tooltip ?? (shortcut ? `${label} (${shortcut})` : label);

type IconButtonProps = Look & {
  /** The action is running: a spinner takes the icon's place. */
  pending?: boolean;
  /** Why it can't be used right now. The button fades but stays reachable, and says so on hover, focus and tap. */
  disabledReason?: string | null | false;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "children">;

/** An icon-only button, with its name as the tooltip. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, tooltip, icon: Icon, size, tone, className, iconClassName, type = "button", tooltipSide = "bottom", shortcut, pending = false, disabled, disabledReason, ...rest },
  ref,
) {
  if (disabledReason && !pending) {
    return (
      <Tooltip content={disabledReason} placement={tooltipSide} variant="rich" openOnTap>
        <button
          {...rest}
          ref={ref}
          type={type}
          aria-label={label}
          aria-disabled="true"
          className={iconButtonClass(size, cn("cursor-default opacity-50", className), tone)}
          onClick={(e) => e.preventDefault()}
        >
          <Icon className={cn("size-icon", iconClassName)} aria-hidden />
        </button>
      </Tooltip>
    );
  }
  return (
    <Tooltip content={tip({ label, tooltip, shortcut })} placement={tooltipSide}>
      <button
        ref={ref}
        type={type}
        aria-label={label}
        disabled={disabled || pending}
        aria-busy={pending || undefined}
        className={iconButtonClass(size, className, tone)}
        {...rest}
      >
        {pending ? <LoaderCircle className="size-icon animate-spin" aria-hidden /> : <Icon className={cn("size-icon", iconClassName)} aria-hidden />}
      </button>
    </Tooltip>
  );
});

type IconLinkProps = Look & { className?: string } & (
    | ({ to: LinkProps["to"]; href?: undefined } & Omit<LinkProps, "to" | "children" | "className">)
    | ({ href: string; to?: undefined } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "children">)
  );

/** The same button when it opens a page: `to` in the app, `href` outside it. */
export function IconLink({ label, tooltip, icon: Icon, size, tone, className, iconClassName, tooltipSide = "bottom", shortcut, ...rest }: IconLinkProps) {
  const shared = { "aria-label": label, className: iconButtonClass(size, className, tone) };
  const glyph = <Icon className={cn("size-icon", iconClassName)} aria-hidden />;
  return (
    <Tooltip content={tip({ label, tooltip, shortcut })} placement={tooltipSide}>
      {rest.to !== undefined ? (
        <Link {...rest} {...shared}>
          {glyph}
        </Link>
      ) : (
        <a {...rest} {...shared}>
          {glyph}
        </a>
      )}
    </Tooltip>
  );
}
