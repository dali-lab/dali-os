import { useState } from "react";
import { ChevronRight, ChevronDown } from "lucide-react";
import { useOsChrome } from "~/components/os-chrome";
import { type LoaderData } from "~/projects/components/detail/types";

function ChallengeDomain({ domainName, scope }: { domainName: string; scope: string }) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 text-left text-base font-semibold text-foreground transition-colors hover:text-os-accent-ink"
      >
        {open ? (
          <ChevronDown className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
        )}
        {domainName}
      </button>
      {open && <p className="mt-1 whitespace-pre-wrap pl-[22px] text-sm text-foreground">{scope}</p>}
    </div>
  );
}

export function ChallengeSection({
  currentTerm,
  plannedTerms,
  domainScopeGrid,
}: {
  currentTerm: LoaderData["currentTerm"];
  plannedTerms: LoaderData["plannedTerms"];
  domainScopeGrid: LoaderData["domainScopeGrid"];
}) {
  const [showFuture, setShowFuture] = useState(false);
  const { sectionShell, sectionTitle } = useOsChrome();
  if (!currentTerm) return null;

  const currentChallenges = domainScopeGrid.filter(
    (c) => c.termId === currentTerm.id && c.scope.trim() !== "",
  );
  const futureGroups = plannedTerms
    .filter((t) => t.sortKey > currentTerm.sortKey)
    .sort((a, b) => a.sortKey - b.sortKey)
    .map((t) => ({
      termId: t.id,
      termCode: t.code,
      cells: domainScopeGrid.filter((c) => c.termId === t.id && c.scope.trim() !== ""),
    }))
    .filter((g) => g.cells.length > 0);

  if (currentChallenges.length === 0 && futureGroups.length === 0) return null;

  return (
    <section className={sectionShell}>
      <div className="flex items-center justify-between">
        <h3 className={sectionTitle}>
          Challenge <span className="text-xs font-normal text-muted-foreground">· {currentTerm.code}</span>
        </h3>
        {futureGroups.length > 0 && (
          <button
            type="button"
            onClick={() => setShowFuture((v) => !v)}
            className="text-xs font-medium text-os-accent-ink hover:underline"
          >
            {showFuture ? "Hide upcoming terms" : `Upcoming terms (${futureGroups.length})`}
          </button>
        )}
      </div>
      <div className="rounded-os-card bg-os-container/40 p-4">
        {currentChallenges.length > 0 ? (
          <div className="flex flex-col gap-2">
            {currentChallenges.map((c) => (
              <ChallengeDomain key={c.domainId} domainName={c.domainName} scope={c.scope} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground italic">No challenge for {currentTerm.code} yet.</p>
        )}
        {showFuture &&
          futureGroups.map((g) => (
            <div key={g.termId} className="mt-4 pt-3 border-t border-border">
              <div className="text-xs font-semibold text-muted-foreground mb-2">{g.termCode}</div>
              <div className="flex flex-col gap-2">
                {g.cells.map((c) => (
                  <ChallengeDomain key={c.domainId} domainName={c.domainName} scope={c.scope} />
                ))}
              </div>
            </div>
          ))}
      </div>
    </section>
  );
}
