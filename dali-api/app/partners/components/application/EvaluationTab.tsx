// Discovery evaluation rubric, lifted out of core.partners.applications.$id.tsx
// (was EvaluationCard) so PartnerApplicationModal can show the same card.
// Controlled + fetch-saved (not an uncontrolled <Form>) so it works mounted
// under the board route too — see partner-detail-fetch.ts.

import { useState } from "react";
import { Button } from "~/components/ui/Button";
import { Segmented } from "~/components/ui/Segmented";
import {
  EVAL_CRITERIA,
  EVAL_CRITERIA_VERSION,
  FIRST_MEETING_PROMPTS,
  parseEvalRubric,
  type EvalCriterionKey,
} from "../../lib/discovery-rubric";
import { postPartnerApplicationIntent } from "../../lib/partner-detail-fetch";
import { TextArea } from "~/components/ui/TextArea";

export function EvaluationTab({
  applicationId,
  evalRubric,
  interviewRating,
  canEdit,
  onChanged,
}: {
  applicationId: string;
  evalRubric: unknown;
  interviewRating: number | null;
  canEdit: boolean;
  onChanged: () => void;
}) {
  const rubric = parseEvalRubric(evalRubric);
  const [scores, setScores] = useState<Partial<Record<EvalCriterionKey, number>>>(rubric);
  const [rating, setRating] = useState<number | null>(interviewRating);
  const [notes, setNotes] = useState(rubric.notes ?? "");
  const [saving, setSaving] = useState(false);
  // Remounts the saved notes, so the dialog stops counting their text as unsaved.
  const [saves, setSaves] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    const fields: Record<string, string> = {
      evalNotes: notes.trim(),
      criteriaVersion: String(EVAL_CRITERIA_VERSION),
    };
    for (const c of EVAL_CRITERIA) {
      if (scores[c.key] != null) fields[`score_${c.key}`] = String(scores[c.key]);
    }
    if (rating != null) fields.interviewRating = String(rating);
    const res = await postPartnerApplicationIntent(applicationId, "eval", fields);
    setSaving(false);
    if (!res.ok) {
      setError(res.error ?? "Couldn't save the evaluation.");
      return;
    }
    setSaves((n) => n + 1);
    onChanged();
  }

  return (
    <section>
      <p className="mb-3 text-xs text-muted-foreground">
        Score each criterion 1 (low) – 5 (high) after the discovery meeting.
      </p>

      <div className="mb-4 rounded-lg bg-os-well p-3">
        <p className="mb-2 text-xs font-medium text-muted-foreground">Discovery meeting prompts</p>
        <ol className="list-inside list-decimal space-y-1">
          {FIRST_MEETING_PROMPTS.map((p, i) => (
            <li key={i} className="text-xs text-muted-foreground">
              {p}
            </li>
          ))}
        </ol>
      </div>

      <div className="flex flex-col gap-3">
        {EVAL_CRITERIA.map((c) => (
          <div key={c.key} className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-foreground">{c.label}</p>
              <p className="text-xs text-muted-foreground">{c.description}</p>
            </div>
            <ScorePicker
              label={c.label}
              name={`eval-${c.key}`}
              value={scores[c.key] ?? null}
              disabled={!canEdit}
              onChange={(n) => setScores((s) => ({ ...s, [c.key]: n }))}
            />
          </div>
        ))}

        <div className="flex items-center gap-3 border-t border-border pt-2">
          <span className="flex-1 text-xs font-medium text-foreground">
            Overall interview rating (1–5)
          </span>
          <ScorePicker label="Overall interview rating" name="eval-interview-rating" value={rating} disabled={!canEdit} onChange={setRating} />
        </div>

        <label className="flex flex-col gap-1 text-xs">
          <span className="text-muted-foreground">Eval notes</span>
          <TextArea
            key={saves}
            size="sm"
            resize="none"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            disabled={!canEdit}
            placeholder="Notes for the team…"
          />
        </label>

        {error && <p className="text-xs text-destructive">{error}</p>}

        {canEdit && (
          <div className="flex justify-end">
            <Button variant="primary" onClick={() => void save()} pending={saving}>
              Save evaluation
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

function ScorePicker({
  label,
  name,
  value,
  disabled,
  onChange,
}: {
  label: string;
  name: string;
  value: number | null;
  disabled?: boolean;
  onChange: (n: number) => void;
}) {
  return (
    <Segmented
      look="tiles"
      name={name}
      value={value === null ? "" : (String(value) as `${number}`)}
      disabled={disabled}
      ariaLabel={`${label}, 1 to 5`}
      onChange={(next) => onChange(Number(next))}
      options={["1", "2", "3", "4", "5"].map((n) => ({ value: n, label: n }))}
    />
  );
}
