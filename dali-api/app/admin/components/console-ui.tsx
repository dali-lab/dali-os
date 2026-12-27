// Shared presentation primitives for the Admin "system console" hub and its
// system-level pages (activity, ai-usage, email-senders, outbound-messages).
// One status vocabulary across all of them — ok / warn / bad / idle — so a
// green/amber/red dot means the same thing everywhere. Pure client components
// (no server imports); everything is DALI theme tokens, so light + dark both
// work.
import { ProgressBar } from "~/components/ui/ProgressBar";
import type { StatusMeaning } from "~/lib/status-meaning";
import type { ReactNode } from "react";
import { cn } from "~/lib/cn";
import { Pill as UiPill, StatusMark } from "~/components/ui/Pill";

export type Tone = "ok" | "warn" | "bad" | "idle";

export function StatusDot({ tone, className }: { tone: Tone; className?: string }) {
  return <StatusMark meaning={TONE_DOT[tone]!} className={className} />;
}

/** The tone for a value against an optional cap: over → bad, ≥80% → warn. */
export function usageTone(value: number, max: number | null): Tone {
  if (max == null || max <= 0) return "idle";
  if (value >= max) return "bad";
  if (value / max >= 0.8) return "warn";
  return "ok";
}

const GAUGE_TONE = { ok: "success", warn: "warning", bad: "danger", idle: "accent" } as const;

/** How much of a daily cap is used. With no cap the track stays empty. */
export function UsageGauge({
  value,
  max,
  className,
}: {
  value: number;
  max: number | null;
  className?: string;
}) {
  const pct = max && max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return <ProgressBar pct={pct} label="Used of the cap" tone={GAUGE_TONE[usageTone(value, max)]} className={cn("w-full", className)} />;
}

/** A tiny inline bar sparkline from a daily-count series. */
export function Sparkline({
  values,
  className,
  height = 28,
}: {
  values: number[];
  className?: string;
  height?: number;
}) {
  const max = Math.max(1, ...values);
  return (
    <div
      className={cn("flex items-end gap-px", className)}
      style={{ height }}
      aria-hidden
    >
      {values.map((v, i) => (
        <div
          key={i}
          className="min-w-px flex-1 rounded-md bg-os-accent/50"
          style={{ height: `${Math.max(4, Math.round((v / max) * 100))}%` }}
          title={String(v)}
        />
      ))}
    </div>
  );
}

export const TONE_DOT: Record<string, StatusMeaning> = { ok: "done", warn: "waiting", bad: "stopped", idle: "unset" };

/** The status pill: one neutral shape, with the state carried by its dot. */
export function Pill({ tone, children, className }: { tone?: Tone | StatusMeaning; children: ReactNode; className?: string }) {
  return (
    <UiPill dot={tone && (TONE_DOT[tone] ?? (tone as StatusMeaning))} className={className}>
      {children}
    </UiPill>
  );
}

/** A headline number with its label above it. */
export function Figure({
  label,
  value,
  detail,
  size = "md",
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  detail?: ReactNode;
  size?: "lg" | "md";
  className?: string;
}) {
  return (
    <div className={className}>
      <p className="text-xs font-semibold text-os-muted">{label}</p>
      <p
        className={cn(
          "mt-1.5 font-semibold tabular-nums text-foreground",
          size === "lg" ? "text-3xl" : "text-2xl",
        )}
      >
        {value}
      </p>
      {detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}
    </div>
  );
}

