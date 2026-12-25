import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "~/lib/cn";
import { areaToneVars } from "~/lib/nav-areas";
import { Notice } from "~/components/ui/Notice";
import { AnimatedTileCluster } from "~/components/auth/AnimatedTileCluster";
import { TextInput, type TextInputProps } from "~/components/ui/TextInput";

// Two halves: the welcome with the animated DALI tiles on the left, the form on the right.

const FOOTER_LINK = "transition-colors hover:text-foreground hover:underline";

export type AuthShellBrand = {
  lines?: [string, string];
  sub?: string;
  /** Replaces the heading and sub line, e.g. a photo with its caption. */
  media?: ReactNode;
  /** Replaces the tile cluster at the foot of the brand panel. */
  visual: ReactNode;
};

export function AuthShellV2({
  title,
  stepKey,
  error,
  notice,
  brand,
  header,
  exit,
  wide,
  hideLegal,
  children,
}: {
  title: string;
  /** Swaps the headline, sub line and tile cluster on the brand panel. */
  brand?: AuthShellBrand;
  /** Replaces the plain title heading above the form. */
  header?: ReactNode;
  /** Pinned to the form column's top-right corner, e.g. a way out of a multi-step flow. */
  exit?: ReactNode;
  wide?: boolean;
  hideLegal?: boolean;
  /** Changing this re-runs the form column's entrance, so steps read as advancing. */
  stepKey?: string;
  error?: string | null;
  notice?: string | null;
  children: ReactNode;
}) {
  return (
    <div
      className="os-shell flex min-h-screen w-full bg-card font-os text-foreground antialiased dark:bg-background"
      style={areaToneVars("projects") as CSSProperties}
    >
      <aside className="sticky top-0 isolate hidden h-screen w-1/2 shrink-0 flex-col self-start overflow-hidden bg-os-nav md:flex">
        <div className="relative z-[1] flex min-h-0 flex-1 flex-col justify-center gap-6 px-12 pb-8 pt-12 lg:px-16">
          <span className="font-os-logo text-2xl font-semibold text-os-accent-ink motion-safe:animate-auth-rise">
            dali.os
          </span>
          {brand?.media ?? (
            <>
          <h2 className="font-os text-4xl font-extrabold leading-[1.1] tracking-tight text-foreground lg:text-5xl">
            <span className="block motion-safe:animate-auth-rise" style={{ animationDelay: "80ms" }}>
              {brand?.lines?.[0] ?? "Welcome to"}
            </span>
            <span className="block text-os-accent-ink motion-safe:animate-auth-rise" style={{ animationDelay: "160ms" }}>
              {brand?.lines?.[1] ?? "DALI OS"}
            </span>
          </h2>
          <p
            className="max-w-sm text-base leading-relaxed text-muted-foreground motion-safe:animate-auth-rise"
            style={{ animationDelay: "260ms" }}
          >
            {brand?.sub ?? "Dartmouth's experiential learning lab, where students build real products for real partners."}
          </p>
            </>
          )}
        </div>
        {brand ? (
          <div className="relative w-full px-12 pb-12 lg:px-16">{brand.visual}</div>
        ) : (
          <div className="relative w-full">
            <AnimatedTileCluster />
          </div>
        )}
      </aside>

      <main className="relative flex min-h-screen w-full min-w-0 flex-col items-center justify-center px-6 py-12 md:w-1/2 md:px-12 lg:px-16">
        {exit ? <div className="absolute right-4 top-4 md:right-6 md:top-6">{exit}</div> : null}
        <div className={cn("w-full", wide ? "max-w-[460px]" : "max-w-sm")}>
          <span className="mb-8 block font-os-logo text-2xl font-semibold text-os-accent-ink md:hidden">dali.os</span>

          <div key={stepKey ?? title} className="motion-safe:animate-auth-rise">
            {header ?? (
              <h1 className="mb-6 text-2xl font-bold text-foreground">
                {title}
              </h1>
            )}
            <AuthNotice message={error ?? null} />
            <AuthNotice message={notice ?? null} tone="success" />
            {children}
          </div>

          {/* Google requires the app's public home page, which is the login page, to link to the privacy policy. */}
          <footer className={cn("mt-10 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground", hideLegal && "hidden")}>
            <a href="https://dali.dartmouth.edu" target="_blank" rel="noreferrer" className={FOOTER_LINK}>
              DALI Lab, Dartmouth College
            </a>
            <a href="/privacy" className={FOOTER_LINK}>
              Privacy Policy
            </a>
            <a href="/terms" className={FOOTER_LINK}>
              Terms of Service
            </a>
          </footer>
        </div>
      </main>
    </div>
  );
}

export function AuthNotice({ message, tone = "error" }: { message: string | null; tone?: "error" | "success" }) {
  if (!message) return null;
  return (
    <Notice key={message} tone={tone === "error" ? "danger" : "success"} className="mb-5 motion-safe:animate-auth-rise">
      {message}
    </Notice>
  );
}

export function AuthInput({
  label,
  hint,
  id,
  className,
  ...props
}: TextInputProps & { label: string; hint?: string }) {
  const inputId = id ?? `auth-${label.toLowerCase().replace(/\s+/g, "-")}`;
  return (
    <label htmlFor={inputId} className="flex flex-col gap-1.5">
      <span className="flex items-baseline justify-between text-sm font-semibold text-foreground">
        {label}
        {hint && <span className="font-normal text-os-muted">{hint}</span>}
      </span>
      <TextInput id={inputId} size="lg" className={className} {...props} />
    </label>
  );
}

export function AuthDivider({ label = "or" }: { label?: string }) {
  return (
    <div className="my-5 flex items-center gap-3 text-xs font-semibold text-os-muted" role="separator">
      <span className="h-px flex-1 bg-muted" />
      {label}
      <span className="h-px flex-1 bg-muted" />
    </div>
  );
}

export function AuthFooterLink({ prompt, label, to }: { prompt: string; label: string; to: string }) {
  return (
    <p className="mt-6 text-sm text-muted-foreground">
      {prompt}{" "}
      <Link to={to} className="font-semibold text-os-accent-ink transition-colors hover:underline">
        {label}
      </Link>
    </p>
  );
}
