import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { photoCount } from "~/community/lib/gallery";

export function SearchCount({ total }: { total: number }) {
  return <p className="text-sm text-muted-foreground">{photoCount(total)}</p>;
}

export function NoSearchMatches({ q, contentSearch }: { q: string; contentSearch: boolean }) {
  return (
    <EmptyState art="search" className="py-16" title={`No photos match "${q}"`}>
      {contentSearch ? "Search looks at captions, names and what's in each photo." : "Search looks at captions and names."}
    </EmptyState>
  );
}
