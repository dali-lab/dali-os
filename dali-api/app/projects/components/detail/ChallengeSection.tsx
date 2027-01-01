import { useState } from "react";
import { ChevronRight, ChevronDown } from "lucide-react";
import { SectionHeading } from "~/components/SectionHeading";
import { Button } from "~/components/ui/Button";
import { Card } from "~/components/ui/Card";
import { type LoaderData } from "~/projects/components/detail/types";

function ChallengeDomain({ domainName, scope, startsOpen = false }: { domainName: string; scope: string; startsOpen?: boolean }) {
  const [open, setOpen] = useState(startsOpen);

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 text-left text-sm font-semibold text-foreground transition-colors hover:underline"
      >
        {open ? (
          <ChevronDown className="size-icon flex-shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="size-icon flex-shrink-0 text-muted-foreground" />
        )}
        {domainName}
      </button>
      {open && <p className="mt-1 whitespace-pre-wrap pl-[22px] text-sm text-foreground">{scope}</p>}
    </div>
  );
}

export function ChallengeSection({
  className = "flex flex-col gap-2",
  currentTerm,
  plannedTerms,
  domainScopeGrid,
  openDomainIds = [],
}: {
  className?: string;
  currentTerm: LoaderData["currentTerm"];
  plannedTerms: LoaderData["plannedTerms"];
  domainScopeGrid: LoaderData["domainScopeGrid"];
  openDomainIds?: string[];
}) {
  const [showFuture, setShowFuture] = useState(false);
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
    <section className={className}>
      <SectionHeading
        title="Challenge"
        hint={currentTerm.code}
        actions={
          futureGroups.length > 0 && (
            <Button variant="secondary" size="sm" onClick={() => setShowFuture((v) => !v)}>
              {showFuture ? "Hide upcoming terms" : `Upcoming terms (${futureGroups.length})`}
            </Button>
          )
        }
      />
      <Card className="p-4">
        {currentChallenges.length > 0 ? (
          <div className="flex flex-col gap-2">
            {currentChallenges.map((c) => (
              <ChallengeDomain
                key={c.domainId}
                domainName={c.domainName}
                scope={c.scope}
                startsOpen={currentChallenges.length === 1 || openDomainIds.includes(c.domainId)}
              />
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No challenge for {currentTerm.code} yet.</p>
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
      </Card>
    </section>
  );
}
