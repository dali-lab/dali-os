import { DocEditor } from "~/components/doc";
import { cn } from "~/lib/cn";

export function SignedCopy({
  legacyHtml,
  blocks,
  className,
}: {
  legacyHtml: string | null;
  blocks: unknown[] | null;
  className?: string;
}) {
  return (
    <article className={cn("rounded-lg border border-border bg-card p-6", className)}>
      {legacyHtml != null ? (
        <div
          className="prose prose-sm dark:prose-invert max-w-none"
          dangerouslySetInnerHTML={{ __html: legacyHtml }}
        />
      ) : (
        <DocEditor features="agreement" editable={false} initialContent={blocks ?? []} signing={{ mode: "view" }} />
      )}
    </article>
  );
}
