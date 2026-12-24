import { useFetcher } from "react-router";
import { X } from "lucide-react";
import { buttonClasses } from "~/components/ui/Button";
import { Tooltip } from "~/components/ui/floating";
import { PersonPicker } from "~/components/ui/PersonPicker";
import { useDialog } from "~/components/ui/dialog";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { Pill } from "~/components/ui/Pill";
import { SetupCard, rowTrigger } from "./SetupCard";

const MIN_POOL_SIZE = 2;

// The single reviewer pool Interns and Lab members cycles use: every reviewer
// reads every application, whatever domain it targets.
export function ReviewerPoolCard({
  reviewers,
  members,
  hasDomains,
  canResetToDefault,
}: {
  reviewers: { userId: string; displayName: string }[];
  members: { userId: string; displayName: string }[];
  hasDomains: boolean;
  /** Lab members cycles default the pool to the graduating Core seniors. */
  canResetToDefault: boolean;
}) {
  const { bodyText, formTrigger } = useOsChrome();
  const fetcher = useFetcher<{ error?: string }>();
  const dialog = useDialog();
  const assignedIds = new Set(reviewers.map((r) => r.userId));
  const candidates = members.filter((m) => !assignedIds.has(m.userId));
  const meetsMin = reviewers.length >= MIN_POOL_SIZE;

  async function removeReviewer(userId: string, displayName: string) {
    const ok = await dialog.confirm({
      title: `Remove ${displayName} from the reviewer pool?`,
      description:
        "They stop reading this cycle's applications. Reviews they've already written have to be removed from the domain lead page first. You can add them back any time.",
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (!ok) return;
    fetcher.submit({ intent: "remove-reviewer-pool", userId }, { method: "post" });
  }

  async function resetToDefault() {
    const ok = await dialog.confirm({
      title: "Reset the pool to the graduating Core seniors?",
      description:
        "This replaces everyone currently in the pool with the graduating Core seniors. Anyone dropped stops reading this cycle's applications.",
      confirmLabel: "Reset pool",
      tone: "destructive",
    });
    if (!ok) return;
    fetcher.submit({ intent: "reset-default-reviewers" }, { method: "post" });
  }

  return (
    <SetupCard
      title="Reviewer pool"
      description={`Every reviewer reads every application. Add at least ${MIN_POOL_SIZE}.`}
      action={
        <Pill tone={meetsMin ? "accent" : "warning"}>
          {reviewers.length} of {MIN_POOL_SIZE}
        </Pill>
      }
    >
      {!hasDomains ? (
        <p className={cn(bodyText, "py-4 text-center")}>Pick target domains on Setup first.</p>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            {reviewers.map((r) => (
              <div key={r.userId} className="flex items-center justify-between gap-3 rounded-os-item bg-os-raised px-4 py-3 border border-os-container">
                <span className="text-sm font-semibold text-foreground">{r.displayName}</span>
                <Tooltip content="Remove">
                  <button
                    type="button"
                    aria-label={`Remove ${r.displayName}`}
                    onClick={() =>
                      void removeReviewer(r.userId, r.displayName)
                    }
                    className="rounded-os-item p-1.5 text-os-grey transition-colors hover:bg-os-container hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </Tooltip>
              </div>
            ))}
            {reviewers.length === 0 && <p className={cn(bodyText, "py-3 text-center")}>No reviewers yet.</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-full max-w-xs">
              <PersonPicker
                ariaLabel="Add reviewer"
                value={null}
                placeholder="Add person"
                noMatchesLabel={candidates.length === 0 ? "Everyone is in the pool" : "No matches"}
                onChange={(userId) => {
                  if (userId) fetcher.submit({ intent: "add-reviewer-pool", userId }, { method: "post" });
                }}
                people={candidates.map((m) => ({ id: m.userId, name: m.displayName }))}
                className={rowTrigger(formTrigger)}
              />
            </div>
            {canResetToDefault && (
              <button
                type="button"
                onClick={() => void resetToDefault()}
                className={buttonClasses("secondary", "sm")}
              >
                Reset to graduating Core seniors
              </button>
            )}
          </div>
        </>
      )}
      {fetcher.data?.error && <p className="text-sm text-destructive">{fetcher.data.error}</p>}
    </SetupCard>
  );
}
