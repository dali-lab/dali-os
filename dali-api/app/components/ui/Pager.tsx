import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { IconButton, IconLink } from "./IconButton";
import { cn } from "~/lib/cn";

export interface LoadMoreProps {
  hasMore: boolean;
  onLoadMore: () => void | Promise<void>;
  loading?: boolean;
  failed?: boolean;
  shown?: number;
  total?: number;
  className?: string;
}

export function LoadMore({ hasMore, onLoadMore, loading, failed, shown, total, className }: LoadMoreProps) {
  if (!hasMore) return null;
  return (
    <div className={cn("flex flex-col items-center gap-2 py-2", className)}>
      {shown !== undefined && total !== undefined && (
        <p className="text-xs text-os-muted">
          Showing {shown.toLocaleString()} of {total.toLocaleString()}
        </p>
      )}
      {failed && <p className="text-xs text-os-muted">Couldn't load more. Try again.</p>}
      <Button variant="secondary" onClick={() => void onLoadMore()} pending={loading}>
        Load more
      </Button>
    </div>
  );
}

export function PagerLinks({
  page,
  hasNext,
  hrefFor,
  label,
  endLabel,
}: {
  page: number;
  hasNext: boolean;
  hrefFor: (page: number) => string;
  label: string;
  endLabel?: string;
}) {
  return (
    <nav className="flex items-center justify-between" aria-label={label}>
      {page > 1 ? (
        <IconLink label="Previous" icon={ChevronLeft} size="md" to={hrefFor(page - 1)} prefetch="render" className="border border-border" />
      ) : (
        <span />
      )}
      {hasNext ? (
        <IconLink label="Next" icon={ChevronRight} size="md" to={hrefFor(page + 1)} prefetch="render" className="border border-border" />
      ) : (
        <span className="text-xs text-os-muted">{endLabel ?? "End of list"}</span>
      )}
    </nav>
  );
}

export function PagerButtons({
  page,
  pageCount,
  onPage,
  label,
}: {
  page: number;
  pageCount: number;
  onPage: (page: number) => void;
  label: string;
}) {
  if (pageCount <= 1) return null;
  return (
    <nav className="flex items-center justify-between" aria-label={label}>
      <IconButton label="Previous" icon={ChevronLeft} size="md" disabled={page <= 1} onClick={() => onPage(page - 1)} className="border border-border" />
      <span className="text-xs text-os-muted">
        Page {page} of {pageCount}
      </span>
      <IconButton label="Next" icon={ChevronRight} size="md" disabled={page >= pageCount} onClick={() => onPage(page + 1)} className="border border-border" />
    </nav>
  );
}
