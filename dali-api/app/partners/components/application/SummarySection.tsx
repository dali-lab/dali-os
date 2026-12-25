import { useState } from "react";
import { useFetcher } from "react-router";
import { SaveBar } from "~/components/ui/SaveBar";
import { TextArea } from "~/components/ui/TextArea";
import { useSaveError } from "~/hooks/useSaveError";
import { RailGroup } from "./rail";

export function SummarySection({
  application,
  canEdit,
}: {
  application: { summary: string | null; targetTerms: { termId: string }[] };
  canEdit: boolean;
}) {
  const savedSummary = application.summary ?? "";
  const [summary, setSummary] = useState(savedSummary);
  const fetcher = useFetcher<{ error?: string }>();
  const saving = fetcher.state !== "idle";
  const [error, clearError] = useSaveError(fetcher.data?.error ?? null, saving);
  return (
    <RailGroup title="Summary">
      <fetcher.Form method="post" className="flex flex-col gap-3">
        <input type="hidden" name="intent" value="details" />
        {/* The save replaces every target term, so the current ones go along. */}
        {application.targetTerms.map((t) => (
          <input key={t.termId} type="hidden" name="targetTermId" value={t.termId} />
        ))}

        {canEdit ? (
          <TextArea
            name="summary"
            rows={3}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            aria-label="Internal summary"
            placeholder="A short synopsis for the lab. Partners don't see this."
          />
        ) : (
          application.summary !== null && <p className="whitespace-pre-wrap text-sm text-foreground">{application.summary}</p>
        )}

        {canEdit && (
          <SaveBar
            dirty={summary.trim() !== savedSummary.trim()}
            saving={saving}
            error={error}
            changed={["Internal summary"]}
            onDiscard={() => {
              setSummary(savedSummary);
              clearError();
            }}
          />
        )}
      </fetcher.Form>
    </RailGroup>
  );
}
