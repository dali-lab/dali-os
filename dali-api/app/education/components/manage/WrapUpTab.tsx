import { useId, useState } from "react";
import { useSearchParams, useSubmit } from "react-router";
import { AnswerValue } from "~/forms/components/AnswerValue";
import type { FormAnswerRow } from "~/forms/lib/answer-rows.server";
import type { ResponsesSummary } from "~/forms/lib/version-summary";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { SectionHeading } from "~/components/SectionHeading";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { Select } from "~/components/ui/floating";
import { formatDateShort, formatDay } from "~/lib/display";
import { FactRows } from "~/education/components/course/parts";
import { certificateRule } from "~/education/lib/completion-rule";
import type { ManageOfferingData } from "~/education/lib/manage-offering.server";
import { issuesCertificates } from "~/education/lib/offering-type";
import type { closeOutCopy } from "~/education/lib/studio-model";

export function WrapUpTab({ data, copy }: { data: ManageOfferingData; copy: ReturnType<typeof closeOutCopy> }) {
  const { offering, sessionFeedback, exitFeedback, feedbackBindings, feedbackSessionId, isCore } = data;
  const [, setSearchParams] = useSearchParams();
  const bound = feedbackBindings.some((b) => b.slot === "session-feedback");
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-6 max-lg:order-2">
        <section className="flex flex-col gap-3">
          <SectionHeading
            title="Session feedback"
            actions={
              offering.sessions.length > 0 && (
                <Select
                  ariaLabel="Session"
                  value={feedbackSessionId ?? ""}
                  onChange={(session) => setSearchParams({ tab: "wrap-up", session }, { replace: true, preventScrollReset: true })}
                  options={offering.sessions.map((s) => ({ value: s.id, label: `Session ${s.sequence}, ${formatDateShort(s.datetime)}` }))}
                  buttonClassName="min-w-[180px]"
                />
              )
            }
          />
          {sessionFeedback ? (
            <FeedbackResults anonymous={!isCore} results={sessionFeedback} />
          ) : (
            <p className="rounded-os-card border border-border bg-card px-5 py-4 text-sm text-muted-foreground">
              {bound ? "No answers for this session yet." : "No feedback form is picked. Pick one in Settings, and it goes to everyone marked present."}
            </p>
          )}
        </section>
        {isCore && exitFeedback && (
          <section className="flex flex-col gap-3">
            <SectionHeading title="From the instructors" />
            <FeedbackResults anonymous={false} results={exitFeedback} />
          </section>
        )}
      </div>
      <CloseOut data={data} copy={copy} />
    </div>
  );
}

function CloseOut({ data, copy }: { data: ManageOfferingData; copy: ReturnType<typeof closeOutCopy> }) {
  const { offering, closeOutPreview, certificateBinding, certificateTemplates, isCore } = data;
  const submit = useSubmit();
  const { confirm } = useDialog();
  const [listOpen, setListOpen] = useState(false);
  const titleId = useId();
  const certificates = issuesCertificates(offering.type);
  const closed = offering.closedOutAt !== null;
  const { eligible = [], belowThreshold = [], alreadyIssued = 0, issuedTo = [] } = closeOutPreview ?? {};
  const template = certificateTemplates.find((t) => (certificateBinding ? t.id === certificateBinding : t.isDefault))?.name ?? "Lab default";

  const run = async (options: Parameters<typeof confirm>[0]) => {
    if (await confirm(options)) void submit({ intent: "close-out-offering", allowEarly: "true" }, { method: "post" });
  };

  return (
    <section className="flex flex-col gap-4 rounded-os-card border border-border bg-card p-5">
      <SectionHeading title={closed ? "Closed out" : "Close out"} />
      <p className="text-sm text-muted-foreground">
        {closed
          ? `${certificates ? `${alreadyIssued} ${alreadyIssued === 1 ? "certificate" : "certificates"} sent. ` : ""}Closed out on ${formatDay(offering.closedOutAt!)}, and archived.`
          : copy.summary}
      </p>
      {certificates && (
        <FactRows
          rows={[
            ...(!closed || eligible.length > 0 ? [[closed ? "Should have one" : "Get a certificate", eligible.length] as [string, number]] : []),
            ...(alreadyIssued > 0 ? [["Got a certificate", alreadyIssued] as [string, number]] : []),
            [`Below ${certificateRule(offering)}`, belowThreshold.length],
            ...(isCore ? [["Template", template] as [string, string]] : []),
          ]}
        />
      )}
      <div className="flex flex-col gap-2">
        {certificates && (
          <Button variant="secondary" className="w-full" onClick={() => setListOpen(true)}>
            {closed ? "See who got one" : "Preview who gets one"}
          </Button>
        )}
        {!closed && (
          <Button className="w-full" onClick={() => run(copy.confirm)}>
            Close out
          </Button>
        )}
        {closed && certificates && (
          <Button
            variant="secondary"
            className="w-full"
            disabledReason={eligible.length === 0 && "Everyone who should have a certificate has one."}
            onClick={() =>
              run({
                title: `Send ${eligible.length} missing ${eligible.length === 1 ? "certificate" : "certificates"}?`,
                description: "Each person gets an email with their certificate.",
                confirmLabel: "Send",
              })
            }
          >
            Send missing certificates
          </Button>
        )}
        {closed && (
          <Button
            variant="ghost"
            className="w-full"
            onClick={async () => {
              if (await confirm(copy.reopen)) void submit({ intent: "reopen-offering" }, { method: "post" });
            }}
          >
            Reopen
          </Button>
        )}
      </div>
      {certificates && (
        <p className="text-xs text-muted-foreground">
          {closed ? "Only goes to students who should have one and don't." : "You can send missing certificates later."}
        </p>
      )}

      <Modal open={listOpen} onClose={() => setListOpen(false)} labelledBy={titleId} containerClassName={modalCardClass("medium")}>
        <ModalHeader titleId={titleId} title={closed ? "Certificates" : "Who gets a certificate"} onClose={() => setListOpen(false)} />
        <div className="flex flex-col gap-5">
          <Names title="Got one" names={issuedTo} />
          <Names title={closed ? "Should have one" : "Gets one"} names={eligible} />
          <Names title={`Below ${certificateRule(offering)}`} names={belowThreshold} />
          {issuedTo.length + eligible.length + belowThreshold.length === 0 && (
            <p className="text-sm text-muted-foreground">Nobody is enrolled in this course.</p>
          )}
        </div>
      </Modal>
    </section>
  );
}

function Names({ title, names }: { title: string; names: string[] }) {
  if (names.length === 0) return null;
  return (
    <section>
      <SectionHeading level={3} title={title} count={names.length} />
      <ul className="mt-1 flex flex-col gap-1 text-sm text-foreground">
        {names.map((n, i) => (
          <li key={`${n}-${i}`}>{n}</li>
        ))}
      </ul>
    </section>
  );
}

type FeedbackQuestion = { key: string; label: string; tally: string | null; average: number | null; top: number | null };

export function feedbackQuestionLines(summary: ResponsesSummary): FeedbackQuestion[] {
  return summary.questions.map((q) => {
    const bars = q.kind === "choice" || q.kind === "scale" ? q.bars.filter((b) => b.count > 0) : [];
    const scale = q.kind === "scale" ? q.bars.map((b) => Number(b.label)).filter(Number.isFinite) : [];
    return {
      key: q.key,
      label: q.label,
      average: q.kind === "scale" || q.kind === "number" ? q.average : null,
      top: scale.length > 0 ? Math.max(...scale) : null,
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
  anonymous,
  results,
}: {
  anonymous: boolean;
  results: {
    responded: number;
    eligible: number;
    summary: ResponsesSummary;
    submissions: { id: string; rows: FormAnswerRow[]; submitterName: string | null }[];
  };
}) {
  const { responded, eligible, submissions } = results;
  const hidden = anonymous && responded > 0 && responded < 3;
  const questions = hidden ? [] : feedbackQuestionLines(results.summary);
  const rated = questions.filter((q) => q.average !== null).slice(0, 2);
  return (
    <div className="flex flex-col gap-4 rounded-os-card border border-border bg-card px-5 py-4">
      <dl className="grid gap-4 sm:grid-cols-3">
        <div className="flex flex-col-reverse justify-end">
          <dt className="text-xs text-muted-foreground">answered</dt>
          <dd className="text-lg font-semibold text-foreground">{eligible > 0 ? `${responded} of ${eligible}` : responded}</dd>
        </div>
        {rated.map((q) => (
          <div key={q.key} className="flex min-w-0 flex-col-reverse justify-end">
            <dt className="text-xs text-muted-foreground">{q.label}</dt>
            <dd className="text-lg font-semibold text-foreground">
              {q.average!.toFixed(1)}
              {q.top !== null && ` of ${q.top}`}
            </dd>
          </div>
        ))}
      </dl>
      {submissions.length === 0 ? (
        <p className="border-t border-border pt-4 text-sm text-muted-foreground">Answers show up here as people send the form.</p>
      ) : hidden ? (
        <p className="border-t border-border pt-4 text-sm text-muted-foreground">
          Answers stay hidden until at least 3 people reply, so nobody can tell who wrote what.
        </p>
      ) : (
        questions.map((q) => {
          const answers = submissions.flatMap((s) => {
            const row = s.rows.find((r) => r.key === q.key);
            return row && (row.value || row.files?.length) ? [{ id: s.id, row, name: s.submitterName }] : [];
          });
          return (
            <div key={q.key} className="border-t border-border pt-4">
              <h3 className="text-sm font-semibold text-foreground">{q.label}</h3>
              {q.tally && <p className="mt-1 text-sm text-muted-foreground">{q.tally}</p>}
              {!q.tally && answers.length === 0 && <p className="mt-1 text-sm text-muted-foreground">Nobody answered this.</p>}
              <ul className="mt-2 flex flex-col gap-2 empty:hidden">
                {answers.map(({ id, row, name }) => (
                  <li key={id} className="whitespace-pre-wrap text-sm text-foreground">
                    <AnswerValue value={row.value} files={row.files} kind={row.kind} />
                    {name && <span className="block text-xs text-muted-foreground">{name}</span>}
                  </li>
                ))}
              </ul>
            </div>
          );
        })
      )}
      {anonymous && submissions.length > 0 && !hidden && (
        <p className="text-xs text-muted-foreground">Answers have no names and are in a random order.</p>
      )}
    </div>
  );
}
