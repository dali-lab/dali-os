import type { ReactNode } from "react";
import { DocEditor } from "~/components/doc";

/** A story as people read it: one column on the page. */
export function StoryArticle({
  title,
  summary,
  byline,
  content,
  children,
}: {
  title: string;
  summary: string | null;
  byline: string;
  content: unknown;
  children?: ReactNode;
}) {
  return (
    <article className="mx-auto flex w-full max-w-reading flex-col pb-10 pt-2">
      <h1 className="text-3xl font-semibold leading-tight text-foreground">{title}</h1>
      {summary && <p className="mt-3 text-lg text-muted-foreground">{summary}</p>}
      <p className="mt-3 text-sm text-muted-foreground">{byline}</p>
      <DocEditor
        features="resource"
        editable={false}
        // No block handles when reading, so no gutter for them either.
        className="mt-4 [&_.bn-block-content>*]:!outline-none [&_.bn-editor]:!px-0"
        initialContent={content ?? []}
      />
      {children}
    </article>
  );
}
