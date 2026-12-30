import { lazy, Suspense, type ReactNode } from "react";
import { cn } from "~/lib/cn";
import type { CardPreview as Preview, PreviewLine, PreviewQuestion } from "~/drive/lib/card-preview";

const FirstSlide = lazy(() => import("./FirstSlide"));

const INDENT = ["", "ml-3", "ml-6"];

/** A page in miniature. It fills the card, and fades out where it runs past the end. */
function MiniPage({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div data-testid="card-preview" aria-hidden className={cn("h-full bg-card pl-4 pt-3.5", !wide && "pr-4")}>
      <div className="flex h-full flex-col gap-[3px] overflow-hidden text-[9.5px] leading-[1.45] text-foreground [mask-image:linear-gradient(to_bottom,black_72%,transparent)] [overflow-wrap:anywhere]">
        {children}
      </div>
    </div>
  );
}

function Mark({ line }: { line: PreviewLine }) {
  if (line.kind === "bullet") return <span className="ml-0.5 mt-[5px] size-1 shrink-0 rounded-full bg-foreground" />;
  if (line.kind === "number") return <span className="shrink-0 tabular-nums">{line.number}.</span>;
  if (line.kind !== "check") return null;
  return <span data-checked={line.checked} className={cn("mt-[2.5px] size-2 shrink-0 rounded-[2px] border", line.checked ? "border-transparent bg-os-accent" : "border-muted-foreground")} />;
}

function Line({ line }: { line: PreviewLine }) {
  if (line.kind === "heading") return <p className="mt-1 shrink-0 text-xs font-bold leading-snug first:mt-0">{line.text}</p>;
  return (
    <div className={cn("flex shrink-0 gap-1.5", INDENT[line.depth ?? 0], line.kind === "quote" && "border-l-2 border-border pl-1.5 text-muted-foreground")}>
      <Mark line={line} />
      <p className={cn("min-w-0", line.checked && "text-muted-foreground line-through")}>{line.text}</p>
    </div>
  );
}

function Tabs({ labels }: { labels: string[] }) {
  return (
    <div className="mb-1 flex shrink-0 gap-1 overflow-hidden">
      {labels.map((label, i) => (
        <span key={i} className={cn("truncate rounded-[4px] px-1.5 py-px font-medium", i === 0 ? "max-w-24 shrink-0 bg-foreground text-background" : "min-w-6 bg-muted text-muted-foreground")}>
          {label}
        </span>
      ))}
    </div>
  );
}

function FormQuestion({ question }: { question: PreviewQuestion }) {
  return (
    <div className="mb-1 flex shrink-0 flex-col gap-[3px]">
      <p className="line-clamp-2 font-semibold">{question.label}</p>
      {question.options ? (
        question.options.map((option, i) => (
          <span key={i} className="flex items-center gap-1.5">
            <span className="size-2 shrink-0 rounded-full border border-muted-foreground" />
            <span className="truncate">{option}</span>
          </span>
        ))
      ) : (
        <span className="h-3.5 rounded-[3px] border border-border" />
      )}
    </div>
  );
}

function TableStart({ rows }: { rows: string[][] }) {
  return (
    <div className="grid w-max min-w-full shrink-0 border-l border-t border-border tabular-nums" style={{ gridTemplateColumns: `repeat(${rows[0].length}, auto)` }}>
      {rows.flatMap((row, r) =>
        row.map((cell, c) => (
          <span key={`${r}-${c}`} className={cn("h-[18px] border-b border-r border-border px-1.5 leading-[17px]", r === 0 && "bg-muted font-semibold")}>
            <span className="block max-w-24 truncate">{cell}</span>
          </span>
        )),
      )}
    </div>
  );
}

/** An item's own content at card size: the start of a document, note or CSV, a form's first questions, or the first slide. */
export function CardPreview({ pageId, preview }: { pageId: string; preview: Preview }) {
  if (preview.type === "slide") {
    return (
      <Suspense fallback={null}>
        <FirstSlide pageId={pageId} themeId={preview.themeId} slide={preview.slide} />
      </Suspense>
    );
  }
  if (preview.type === "table") {
    return (
      <MiniPage wide>
        <TableStart rows={preview.rows} />
      </MiniPage>
    );
  }
  if (preview.type === "form") {
    return (
      <MiniPage>
        {preview.questions.map((question, i) => (
          <FormQuestion key={i} question={question} />
        ))}
      </MiniPage>
    );
  }
  return (
    <MiniPage>
      {preview.tabs && <Tabs labels={preview.tabs} />}
      {preview.lines.map((line, i) => (
        <Line key={i} line={line} />
      ))}
    </MiniPage>
  );
}
