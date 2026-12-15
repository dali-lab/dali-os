import { AnswerValue } from "~/forms/components/AnswerValue";
import type { FormAnswerRow } from "~/forms/lib/answer-rows.server";

export function ApplicationAnswers({ rows }: { rows: FormAnswerRow[] }) {
  if (rows.length === 0) {
    return <p className="text-xs text-muted-foreground italic">No questions on this form.</p>;
  }
  return (
    <dl className="flex flex-col gap-3">
      {rows.map((r) => (
        <div key={r.key}>
          <dt className="text-xs font-semibold text-muted-foreground">{r.label}</dt>
          <dd className="mt-0.5 whitespace-pre-wrap text-sm text-foreground">
            <AnswerValue value={r.value} files={r.files} kind={r.kind} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
