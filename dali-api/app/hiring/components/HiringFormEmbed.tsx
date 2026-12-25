import { useState } from "react";
import { Link, Form } from "react-router";
import { ChevronDown, FileText, Trash2, ArrowUpRight } from "lucide-react";
import type { Question } from "~/types";
import { ChallengePreview } from "~/hiring/components/ChallengePreview";
import { useConfirmSubmit } from "~/components/ui/dialog";

export interface HiringFormEmbedProps {
  /** The bound Drive Form id — links to the Forms builder. */
  formId: string;
  name: string;
  questions: Question[];
  description?: unknown;
  /** Open the inline preview on first render (used when it's the only form). */
  defaultOpen?: boolean;
  /**
   * When set, renders a remove control that posts this intent + fields behind a
   * confirm dialog. `confirmDescription` overrides the default warning copy.
   */
  remove?: {
    intent: string;
    fields: Record<string, string>;
    confirmDescription?: string;
  };
}

/**
 * Inline "Drive embed" of a bound hiring Form — the same read-only render an
 * applicant sees (via ChallengePreview → FormFieldList), tucked into a
 * collapsible card. Mirrors the project-hub Drive embed: a compact header with
 * an Open-in-Drive link, expandable to show the contents in place. Replaces the
 * old "Edit in Drive →" bare link so leads can see the questions without
 * leaving the page.
 */
export function HiringFormEmbed({
  formId,
  name,
  questions,
  description,
  defaultOpen = false,
  remove,
}: HiringFormEmbedProps) {
  const [open, setOpen] = useState(defaultOpen);
  const confirmSubmit = useConfirmSubmit();
  const qCount = questions.filter((q) => q.type !== "info").length;

  return (
    <div className="border border-border rounded-lg bg-card overflow-hidden">
      <div className="flex items-center gap-3 px-4 py-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="group flex flex-1 items-center gap-3 min-w-0 text-left"
        >
          <div className="p-1.5 rounded-md bg-os-accent-ink/15 text-os-accent-ink shrink-0">
            <FileText className="size-icon" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-foreground truncate">{name}</div>
            <div className="text-xs text-muted-foreground">
              {qCount} question{qCount !== 1 ? "s" : ""}
            </div>
          </div>
          <ChevronDown
            className={`size-icon text-muted-foreground/70 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>
        <div className="flex items-center gap-1.5 shrink-0">
          <Link
            to={`/forms/edit/${formId}`}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 text-xs font-medium text-os-accent-ink hover:text-os-accent-hover hover:underline"
          >
            Open form
            <ArrowUpRight className="size-icon-sm" />
          </Link>
          {remove && (
            <Form
              method="post"
              preventScrollReset
              onSubmit={confirmSubmit({
                title: `Remove ${name}?`,
                description:
                  remove.confirmDescription ??
                  "Applicants will no longer see this form. The form itself stays in Drive. You can bind it again later.",
                confirmLabel: "Remove",
                tone: "destructive",
              })}
            >
              <input type="hidden" name="intent" value={remove.intent} />
              {Object.entries(remove.fields).map(([k, v]) => (
                <input key={k} type="hidden" name={k} value={v} />
              ))}
              <button
                type="submit"
                aria-label={`Remove ${name}`}
                className="text-muted-foreground hover:text-destructive transition p-1"
              >
                <Trash2 className="size-icon" />
              </button>
            </Form>
          )}
        </div>
      </div>
      {open && (
        <div className="border-t border-border px-4 py-4 bg-muted/20">
          <ChallengePreview questions={questions} description={description} />
        </div>
      )}
    </div>
  );
}
