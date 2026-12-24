import { useSearchParams } from "react-router";
import { useOsChrome } from "~/components/os-chrome";
import { FormBindingRow } from "~/forms/components/FormBindingRow";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { Select } from "~/components/ui/floating";
import { formatDateTime } from "~/lib/display";
import { AnswerValue } from "~/forms/components/AnswerValue";
import { ResponsesEmptyState } from "~/forms/components/ResponsesEmptyState";
import type { FormAnswerRow } from "~/forms/lib/answer-rows.server";
import type { ResponsesSummary } from "~/forms/lib/version-summary";
import { ManageSection } from "./manage-ui";

import type { ManageOfferingLoaderData } from "~/education/routes/education.manage.$offeringId";

const FEEDBACK_SLOTS = [
  {
    slot: "session-feedback",
    label: "Session feedback",
    tip: "Sent automatically to everyone marked Present after each session. Results are visible to the instructor and Core members.",
  },
  {
    slot: "instructor-exit",
    label: "Instructor exit survey",
    tip: "Sent to instructors when the offering is closed out. Used to capture end-of-course reflections — separate from the per-session feedback students receive.",
  },
] as const;

export function FeedbackTab({ data }: { data: ManageOfferingLoaderData }) {
  const { exitFeedback, feedbackBindings, feedbackSessionId, offering, bindableForms, sessionFeedback, isCore: core } = data;
  const [, setSearchParams] = useSearchParams();
  const tz = useUserTimeZone();
  return (
        <div className="flex flex-col gap-5">
          <ManageSection title="Feedback forms">
            <div className="flex flex-col gap-4">
              {FEEDBACK_SLOTS.map(({ slot, label, tip }) => {
                const formId = feedbackBindings.find((b) => b.slot === slot)?.formId;
                const bound = bindableForms.find((f) => f.id === formId);
                return (
                  <FormBindingRow
                    key={slot}
                    title={label}
                    description={tip}
                    binding={formId ? { formId, published: bound?.published ?? false, hasVersion: true } : null}
                    forms={bindableForms}
                    bindIntent="set-form-binding"
                    clearIntent="set-form-binding"
                    fields={{ slot }}
                    removeDescription="Students and instructors won't get this form until another is chosen. Submitted responses are kept."
                    unpublishedNote={bound && !bound.published ? "Publish the form so people can fill it." : undefined}
                  />
                );
              })}
            </div>
          </ManageSection>

          <div className="os-form flex items-center gap-3">
            <span className="text-sm text-muted-foreground">Session</span>
            <Select
              value={feedbackSessionId ?? ""}
              onChange={(value) =>
                setSearchParams(
                  { tab: "feedback", session: value },
                  { preventScrollReset: true },
                )
              }
              options={offering.sessions.map((s) => ({
                value: s.id,
                label: `Session ${s.sequence}, ${formatDateTime(s.datetime, tz)}`,
              }))}
              buttonClassName="min-w-[16rem]"
            />
          </div>

          {!sessionFeedback ? (
            <p className="rounded-os-card bg-card px-6 py-5 text-sm italic text-muted-foreground border border-border">
              No session-feedback form is bound yet. Pick one above.
            </p>
          ) : (
            <FeedbackResults
              title={`Session feedback (${sessionFeedback.submissions.length} response${sessionFeedback.submissions.length === 1 ? "" : "s"})`}
              anonymizedNote={!core}
              results={sessionFeedback}
            />
          )}

          {core && exitFeedback && (
            <FeedbackResults
              title={`Instructor exit surveys (${exitFeedback.submissions.length})`}
              anonymizedNote={false}
              results={exitFeedback}
            />
          )}
        </div>
  );
}

type FeedbackSummaryQuestion = {
  key: string;
  label: string;
  tally: string | null;
  average: number | null;
};

export function feedbackQuestionLines(summary: ResponsesSummary): FeedbackSummaryQuestion[] {
  return summary.questions.map((q) => {
    const bars = q.kind === "choice" || q.kind === "scale" ? q.bars.filter((b) => b.count > 0) : [];
    const average = q.kind === "scale" || q.kind === "number" ? q.average : null;
    return {
      key: q.key,
      label: q.label,
      average,
      tally:
        bars.length > 0 && bars.length <= 8
          ? [...bars]
              .sort((a, b) => b.count - a.count)
              .map((b) => `${b.label} (${b.count})`)
              .join(", ")
          : null,
    };
  });
}

export function FeedbackResults({
  title,
  anonymizedNote,
  results,
}: {
  title: string;
  anonymizedNote: boolean;
  results: {
    responded: number;
    eligible: number;
    summary: ResponsesSummary;
    submissions: {
      id: string;
      rows: FormAnswerRow[];
      submitterName: string | null;
    }[];
  };
}) {
  const chrome = useOsChrome();
  const questions = feedbackQuestionLines(results.summary);
  const rate =
    results.eligible > 0
      ? Math.round((results.responded / results.eligible) * 100)
      : null;
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className={chrome.sectionTitle}>
          {title}
        </h2>
        {rate !== null && (
          <p className="mt-1 text-sm text-muted-foreground">
            {results.responded} of {results.eligible} responded ({rate}%)
          </p>
        )}
        {anonymizedNote && (
          <p className="mt-0.5 text-sm text-muted-foreground">
            Responses are anonymized and shown in a shuffled order.
          </p>
        )}
      </div>
      <div className="flex flex-col gap-5 rounded-os-card bg-card p-5 border border-border">
      {results.submissions.length === 0 ? (
        <ResponsesEmptyState>Feedback shows up here as people submit the form.</ResponsesEmptyState>
      ) : anonymizedNote && results.responded < 3 ? (
        <p className="text-sm italic text-muted-foreground">
          Only {results.responded} response{results.responded === 1 ? "" : "s"} so far.
          Individual responses stay hidden until at least 3, to keep them anonymous.
        </p>
      ) : (
        questions.map((q) => (
          <div key={q.key}>
            <h3 className="text-sm font-semibold text-foreground">{q.label}</h3>
            {(q.average !== null || q.tally) && (
              <p className="mt-1 text-sm text-muted-foreground">
                {q.average !== null && (
                  <span className="font-semibold text-foreground">avg {q.average.toFixed(1)}</span>
                )}
                {q.average !== null && q.tally && " · "}
                {q.tally}
              </p>
            )}
            <ul className="mt-2 flex flex-col gap-1.5">
              {results.submissions.map((s) => {
                const row = s.rows.find((r) => r.key === q.key);
                if (!row || (!row.value && !row.files?.length)) return null;
                return (
                  <li
                    key={s.id}
                    className="whitespace-pre-wrap rounded-os-item bg-popover px-3.5 py-2.5 text-sm text-foreground border border-border"
                  >
                    <AnswerValue value={row.value} files={row.files} kind={row.kind} />
                    {s.submitterName && (
                      <span className="text-muted-foreground"> · {s.submitterName}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}
      </div>
    </section>
  );
}
