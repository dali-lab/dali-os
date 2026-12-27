import { NoResults } from "~/components/ui/empty-state/NoResults";
import { photoCount } from "~/community/lib/gallery";

export function SearchCount({ total }: { total: number }) {
  return <p className="text-sm text-muted-foreground">{photoCount(total)}</p>;
}

export function NoSearchMatches({ q, contentSearch, onClear }: { q: string; contentSearch: boolean; onClear?: () => void }) {
  return (
    <NoResults className="py-16" title={`No photos match "${q}"`} onClear={onClear}>
      {contentSearch ? "Search looks at captions, names and what's in each photo." : "Search looks at captions and names."}
    </NoResults>
  );
}
