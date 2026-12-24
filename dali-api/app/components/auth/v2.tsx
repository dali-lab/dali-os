import type { ReactNode } from "react";
import { Link } from "react-router";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { cn } from "~/lib/cn";
import { AnimatedTileCluster } from "~/components/auth/AnimatedTileCluster";
import { TextInput, type TextInputProps } from "~/components/ui/TextInput";

// The dali.os auth dress: a dark os-shell split screen — brand panel with the
// animated tile cluster on the left, a step-animated form column on the right.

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
    <div className="os-shell flex min-h-screen w-full bg-background font-os text-foreground antialiased">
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
              <h1 className="mb-6 font-os text-[28px] font-extrabold leading-tight tracking-tight text-foreground">
                {title}
              </h1>
            )}
            <AuthNotice message={error ?? null} />
            <AuthNotice message={notice ?? null} tone="success" />
            {children}
          </div>

          {/* Public policy links. The login page doubles as the app's public
              home page for Google OAuth verification, which requires the home
              page to link to the privacy policy. */}
          <footer className={cn("mt-10 flex items-center gap-4 text-xs text-os-muted", hideLegal && "hidden")}>
            <a href="/privacy" className="underline transition-colors hover:text-foreground">
              Privacy Policy
            </a>
            <a href="/terms" className="underline transition-colors hover:text-foreground">
              Terms of Service
            </a>
          </footer>
        </div>
      </main>
    </div>
  );
}

/** Rises in, and shakes when it carries an error. */
export function AuthNotice({ message, tone = "error" }: { message: string | null; tone?: "error" | "success" }) {
  if (!message) return null;
  const Icon = tone === "error" ? AlertCircle : CheckCircle2;
  return (
    <div
      key={message}
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "mb-5 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm",
        tone === "error"
          ? "border-[color-mix(in_srgb,var(--os-danger-ink)_30%,transparent)] bg-[color-mix(in_srgb,var(--os-danger-ink)_10%,transparent)] text-[var(--os-danger-ink)] motion-safe:animate-[auth-rise_280ms_cubic-bezier(0.23,1,0.32,1)_both,dali-shake_360ms_ease-in-out_150ms_2]"
          : "border-os-green/30 bg-os-green/10 text-os-green motion-safe:animate-auth-rise",
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>{message}</span>
    </div>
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
      <span className="flex items-baseline justify-between text-xs font-semibold text-muted-foreground">
        {label}
        {hint && <span className="font-normal text-os-muted">{hint}</span>}
      </span>
      <TextInput id={inputId} tone="auth" className={className} {...props} />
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
      <Link to={to} className="font-semibold text-os-accent-ink transition-colors hover:text-os-accent-hover">
        {label}
      </Link>
    </p>
  );
}
