import { useRef, useState } from "react";
import { cn } from "~/lib/cn";
import { Z } from "~/components/ui/z";
import { Form as RRForm } from "react-router";
import { ArrowDown } from "lucide-react";
import { DocEditor } from "~/components/doc";
import { isCheckboxChecked, type SigningFieldRef } from "~/lib/signing-fields";
import { Button } from "~/components/ui/Button";
import { ProgressBar } from "~/components/ui/ProgressBar";
import { useOsChrome } from "~/components/os-chrome";

interface SigningFillViewProps {
  body: unknown;
  variables: Record<string, string>;
  fields: SigningFieldRef[];
  next: string | null;
  error?: string | null;
  signerRole?: string;
}

export function SigningFillView({
  body,
  variables,
  fields,
  next,
  error,
  signerRole = "member",
}: SigningFillViewProps) {
  const chrome = useOsChrome();
  const memberFields = fields.filter((f) => f.role === signerRole);
  const articleRef = useRef<HTMLElement>(null);

  const [values, setValues] = useState<Record<string, unknown>>(() => {
    const seed: Record<string, unknown> = {};
    for (const f of memberFields) {
      if (f.type === "dateField") seed[f.fieldId] = variables.today ?? "";
    }
    return seed;
  });

  const isFilled = (f: SigningFieldRef): boolean => {
    const v = values[f.fieldId];
    return f.type === "checkboxField"
      ? isCheckboxChecked(v)
      : v != null && String(v).trim() !== "";
  };

  const requiredFields = memberFields.filter((f) => f.required);
  const filledCount = requiredFields.filter(isFilled).length;
  const totalRequired = requiredFields.length;
  const nextEmpty = requiredFields.find((f) => !isFilled(f));
  const allRequiredFilled = !nextEmpty;

  const jumpToNext = () => {
    if (!nextEmpty || !articleRef.current) return;
    const el = articleRef.current.querySelector<HTMLElement>(
      `[data-field-id="${CSS.escape(nextEmpty.fieldId)}"]`,
    );
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.querySelector<HTMLElement>("input")?.focus();
  };

  const pct = totalRequired ? Math.round((filledCount / totalRequired) * 100) : 0;
  const showFollowAlong = totalRequired > 0 && !allRequiredFilled;

  return (
    <div className={`space-y-6 ${showFollowAlong ? "pb-24" : ""}`}>
      <article ref={articleRef} className={`${chrome.card} ${chrome.panelPad}`}>
        <DocEditor
          features="agreement"
          editable={false}
          initialContent={body}
          signing={{
            mode: "fill",
            signerRole,
            variables,
            values,
            onFieldChange: (fieldId, value) =>
              setValues((prev) => ({ ...prev, [fieldId]: value })),
          }}
        />
      </article>

      <RRForm method="post" className="flex flex-col items-end gap-2">
        <input type="hidden" name="intent" value="sign" />
        {next && <input type="hidden" name="next" value={next} />}
        <input type="hidden" name="fieldValues" value={JSON.stringify(values)} />
        {error && (
          <p
            role="alert"
            className="w-full rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {error}
          </p>
        )}
        {!allRequiredFilled && (
          <span className="text-sm text-muted-foreground">
            Complete all required fields to sign.
          </span>
        )}
        <Button
          type="submit"
          variant={allRequiredFilled ? "primary" : "secondary"}
          onClick={(e) => {
            if (!allRequiredFilled) {
              e.preventDefault();
              jumpToNext();
            }
          }}
        >
          I agree and sign
        </Button>
      </RRForm>

      {showFollowAlong && (
        <div className={cn("pointer-events-none fixed inset-x-0 bottom-6 flex justify-center px-4", Z.chromeTop)}>
          <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-border bg-os-raised/95 px-4 py-2 shadow-lg backdrop-blur">
            <div className="flex items-center gap-2">
              <ProgressBar pct={pct} className="w-24" />
              <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
                {filledCount}/{totalRequired}
              </span>
            </div>
            <Button size="sm" onClick={jumpToNext}>
              <ArrowDown className="h-3.5 w-3.5" />
              {filledCount === 0 ? "Start signing" : "Next field"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
