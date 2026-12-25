import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { Button } from "~/components/ui/Button";
import type { ApplyIssue, SubmitPlan } from "~/hiring/lib/apply-check";

export function SubmitCheckCard({
  plan,
  issues,
  onGoTo,
  onSubmit,
  pending,
  children,
}: {
  plan: SubmitPlan;
  issues: ApplyIssue[];
  onGoTo: (issue: ApplyIssue) => void;
  onSubmit: () => void;
  pending: boolean;
  children?: ReactNode;
}) {
  return (
    <section
      id="section-check"
      aria-labelledby="apply-check-title"
      className="scroll-mt-24 rounded-os-card border border-border bg-card px-5 py-5 max-md:scroll-mt-32"
    >
      <h2 id="apply-check-title" className="text-base font-semibold text-foreground">
        Check before you submit
      </h2>
      <p role="status" className="mt-1 text-sm text-muted-foreground">
        {plan.summary}
      </p>
      {issues.length > 0 && (
        <ul className="mt-4 divide-y divide-border border-y border-border">
          {issues.map((issue) => (
            <li key={`${issue.partId}-${issue.key}`} className="flex items-start gap-3 py-2">
              <CircleAlert className="mt-1.5 size-icon shrink-0 text-os-amber" aria-hidden />
              <div className="flex min-w-0 flex-1 items-start justify-between gap-x-3 text-sm max-sm:flex-col">
                <span className="min-w-0 py-1 text-foreground">
                <span className="text-muted-foreground">{issue.part}: </span>
                {issue.label}
                {issue.kind === "too-long" && <span className="text-muted-foreground"> (over the word limit)</span>}
                </span>
                <button
                  type="button"
                  className="shrink-0 py-1 font-semibold text-os-accent-ink hover:underline"
                  aria-label={`Go to question: ${issue.label}`}
                  onClick={() => onGoTo(issue)}
                >
                  Go to question
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {children && <div className="mt-4">{children}</div>}
      <div className="mt-4 flex justify-end">
        <Button className="max-sm:w-full" onClick={onSubmit} pending={pending} disabledReason={plan.blocked ?? undefined}>
          {plan.label}
        </Button>
      </div>
    </section>
  );
}
