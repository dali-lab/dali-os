import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Eye } from "lucide-react";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { TextInput } from "~/components/ui/TextInput";
import { TextArea } from "~/components/ui/TextArea";
import { Field, FieldPair, ModalSection } from "~/components/ui/modal-fields";
import { Select } from "~/components/ui/floating";
import { Spinner } from "~/components/ui/Spinner";
import { FormFieldList } from "~/forms/components/FormField";
import { visibleQuestions } from "~/forms/lib/form-logic";
import { decisionSlot } from "~/hiring/lib/email-variables";
import { effectiveStartTermId } from "~/hiring/lib/start-terms";
import { HIRING_NOTE_MAX } from "~/hiring/lib/hiring-note";
import { blankRequiredLabels, checkApplicant, isDartmouthEmail } from "~/hiring/lib/post-cycle-accept";
import type { AcceptFormData, ApplicantLookup } from "~/hiring/lib/post-cycle-accept.server";
import { DecisionEmailPreviewModal } from "~/hiring/components/lead-cycle/LeadCycleModals";
import type { DecisionListContext } from "~/hiring/components/lead-cycle/DecisionsTab";

const STATUS_LABEL: Record<string, string> = { UnderReview: "Under review", Completed: "Completed" };
const ACCEPTED_SLOT = decisionSlot("Accepted");
const sentence = (text: string) => (/[.?!]$/.test(text) ? text : `${text}.`);

export function AddApplicantModal({
  ctx,
  onClose,
  onAccepted,
}: {
  ctx: DecisionListContext;
  onClose: () => void;
  onAccepted: (name: string) => void;
}) {
  const base = `/api/hiring/cycles/${ctx.cycleId}/accept-after-cycle`;
  const [form, setForm] = useState<AcceptFormData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [lookup, setLookup] = useState<ApplicantLookup | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [domainId, setDomainId] = useState("");
  const [challengeFormId, setChallengeFormId] = useState("");
  const [startTermId, setStartTermId] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [challengeAnswers, setChallengeAnswers] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [step, setStep] = useState<"edit" | "confirm">("edit");
  const [previewing, setPreviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(base, { credentials: "include" })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? "Couldn't load this cycle's form.");
        setForm(body);
      })
      .catch((e: Error) => setLoadError(e.message));
  }, [base]);

  async function runLookup() {
    if (!isDartmouthEmail(email)) {
      setLookup(null);
      return;
    }
    setLookingUp(true);
    try {
      const res = await fetch(`${base}?email=${encodeURIComponent(email.trim())}`, { credentials: "include" });
      const body = await res.json();
      const found: ApplicantLookup | null = res.ok ? body.applicant : null;
      setLookup(found);
      if (found) {
        if (!firstName) setFirstName(found.firstName);
        if (!lastName) setLastName(found.lastName);
        if (Object.keys(found.answers).length > 0) setAnswers(found.answers);
        if (found.startTermId) setStartTermId(found.startTermId);
        const prior = domainId ? found.domainAnswers[domainId] : undefined;
        if (prior) {
          setChallengeAnswers(prior.answers);
          if (prior.challengeFormId) setChallengeFormId(prior.challengeFormId);
        }
      }
    } finally {
      setLookingUp(false);
    }
  }

  function pickDomain(id: string) {
    setDomainId(id);
    const prior = lookup?.domainAnswers[id];
    setChallengeAnswers(prior?.answers ?? {});
    const challenges = form?.domains.find((d) => d.id === id)?.challenges ?? [];
    setChallengeFormId(prior?.challengeFormId ?? (challenges.length === 1 ? challenges[0].formId : ""));
  }

  const domain = form?.domains.find((d) => d.id === domainId) ?? null;
  const challenge = domain?.challenges.find((c) => c.formId === challengeFormId) ?? null;
  const generalQuestions = lookup?.general?.questions ?? form?.general?.questions ?? [];
  const check =
    lookup && domainId
      ? checkApplicant({ ...lookup.facts, firstName: lookup.facts.firstName || firstName.trim() }, domainId)
      : null;
  const shownGeneral = useMemo(() => visibleQuestions(generalQuestions, answers), [generalQuestions, answers]);
  const shownChallenge = useMemo(
    () => (challenge ? visibleQuestions(challenge.questions, challengeAnswers) : []),
    [challenge, challengeAnswers],
  );

  const needsStartTerm = (form?.startTerms.length ?? 0) > 0;
  const blanks = [
    ...blankRequiredLabels(generalQuestions, answers),
    ...(challenge ? blankRequiredLabels(challenge.questions, challengeAnswers) : []),
  ];
  const reasons: string[] = [];
  if (form?.emailProblem) reasons.push(form.emailProblem);
  if (!isDartmouthEmail(email)) reasons.push("Enter their @dartmouth.edu email.");
  if (!firstName.trim() || !lastName.trim()) reasons.push("Enter their first and last name.");
  if (!domain) reasons.push("Pick a domain.");
  if (domain && domain.challenges.length > 0 && !challenge) reasons.push("Pick which challenge they did.");
  if (needsStartTerm && !startTermId) reasons.push("Pick the term they start in.");
  if (!note.trim()) reasons.push("Say why they're being accepted after the cycle.");
  const blocked = check?.blocked ?? null;
  const ready = !!form && !blocked && !lookingUp && reasons.length === 0;

  const startTermCode = (() => {
    const id = effectiveStartTermId({ startTermId: startTermId || null }, { termId: ctx.termId, startTermIds: ctx.startTermIds });
    return (
      form?.startTerms.find((t) => t.id === id)?.code ?? ctx.startTermCandidates.find((t) => t.id === id)?.code ?? null
    );
  })();
  const name = firstName.trim() || "them";
  const fullName = `${firstName.trim()} ${lastName.trim()}`.trim();

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(base, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          firstName,
          lastName,
          domainId,
          challengeFormId: challenge?.formId ?? null,
          startTermId: startTermId || null,
          answers,
          challengeAnswers,
          note,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "Couldn't accept them. Try again.");
        setStep("edit");
        return;
      }
      onAccepted(fullName);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={busy ? () => {} : onClose}
      labelledBy="add-applicant-title"
      disableEscape={busy}
      placement="top"
      containerClassName={modalCardClass(step === "edit" ? "max-w-2xl" : "max-w-lg")}
    >
      {step === "edit" ? (
        <>
          <ModalHeader
            titleId="add-applicant-title"
            title="Add applicant"
            subtitle={
              form
                ? `${form.cycle.name} · ${STATUS_LABEL[form.cycle.status] ?? form.cycle.status}. Nothing is sent until you confirm.`
                : undefined
            }
            onClose={onClose}
          />
          {loadError ? (
            <p className="text-sm text-destructive">{loadError}</p>
          ) : !form ? (
            <div className="flex justify-center py-10"><Spinner label="Loading the application form" /></div>
          ) : (
            <div className="flex flex-col gap-4">
              {form.emailProblem && <p className="rounded-lg bg-muted/40 p-3 text-sm text-destructive">{form.emailProblem}</p>}
              <Field
                label="Dartmouth email"
                hint={
                  lookingUp
                    ? "Looking them up…"
                    : lookup
                      ? lookup.hasAccount
                        ? "They already have a DALI OS account."
                        : "No DALI OS account yet. One is made when you accept."
                      : undefined
                }
              >
                <TextInput
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setLookup(null);
                  }}
                  onBlur={runLookup}
                  placeholder="first.m.last.30@dartmouth.edu"
                />
              </Field>
              <FieldPair>
                <Field label="First name">
                  <TextInput value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                </Field>
                <Field label="Last name">
                  <TextInput value={lastName} onChange={(e) => setLastName(e.target.value)} />
                </Field>
              </FieldPair>

              <ModalSection title="Placement" className="gap-4">
                <FieldPair>
                  <Field label="Domain">
                    <Select
                      value={domainId}
                      onChange={pickDomain}
                      placeholder="Pick a domain"
                      ariaLabel="Domain"
                      options={form.domains.map((d) => ({ value: d.id, label: d.name }))}
                    />
                  </Field>
                  {needsStartTerm && (
                    <Field label="Start term">
                      <Select
                        value={startTermId}
                        onChange={setStartTermId}
                        placeholder="Pick a term"
                        ariaLabel="Start term"
                        options={form.startTerms.map((t) => ({ value: t.id, label: t.code }))}
                      />
                    </Field>
                  )}
                </FieldPair>
                {domain && domain.challenges.length > 1 && (
                  <Field label="Challenge">
                    <Select
                      value={challengeFormId}
                      onChange={setChallengeFormId}
                      placeholder="Pick the challenge they did"
                      ariaLabel="Challenge"
                      options={domain.challenges.map((c) => ({ value: c.formId, label: c.name }))}
                    />
                  </Field>
                )}
              </ModalSection>

              {(blocked || (check && check.notes.length > 0)) && (
                <div className="flex flex-col gap-1.5" role="status">
                  {blocked && <p className="text-sm text-destructive">{blocked}</p>}
                  {check?.notes.map((n) => (
                    <p key={n} className="text-sm text-os-amber">{n}</p>
                  ))}
                </div>
              )}

              <ModalSection title="Application" className="gap-4">
                <p className="text-sm text-muted-foreground">
                  This cycle's application form. Paste each answer under its question as they sent it, and leave blank anything they didn't answer.
                </p>
                <FormFieldList
                  questions={shownGeneral}
                  values={answers}
                  onChange={(key, value) => setAnswers((a) => ({ ...a, [key]: value }))}
                />
              </ModalSection>

              {challenge && (
                <ModalSection title={`${domain?.name} challenge`} className="gap-4">
                  <FormFieldList
                    questions={shownChallenge}
                    values={challengeAnswers}
                    onChange={(key, value) => setChallengeAnswers((a) => ({ ...a, [key]: value }))}
                  />
                </ModalSection>
              )}

              <ModalSection title="Note" className="gap-4">
                <Field
                  label="Why they're being accepted after the cycle"
                  hint="Shown above their application, like any other hiring note."
                >
                  <TextArea value={note} onChange={(e) => setNote(e.target.value)} maxLength={HIRING_NOTE_MAX} rows={3} />
                </Field>
              </ModalSection>

              {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
            </div>
          )}
          <ModalFooter onCancel={onClose}>
            <Button onClick={() => setStep("confirm")} disabled={!ready} title={reasons[0] ?? blocked ?? undefined}>
              Review and accept
            </Button>
          </ModalFooter>
        </>
      ) : (
        <>
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-1 h-5 w-5 shrink-0 text-destructive" aria-hidden />
            <div className="flex min-w-0 flex-col gap-1">
              <h2 id="add-applicant-title" className="text-lg font-medium text-foreground">
                Accept {fullName} into {domain?.name}?
              </h2>
              <p className="text-sm text-muted-foreground">
                This emails {name} their acceptance right now. It can't be undone.
              </p>
            </div>
          </div>
          <div className="mt-5 flex flex-col gap-3 pl-8">
            <span className="os-section-header">When you accept</span>
            <ul className="flex list-disc flex-col gap-2 pl-4 text-sm text-foreground">
              <li>Their application is saved to {form?.cycle.name} with your note.</li>
              <li>They become a {domain?.name} member{startTermCode ? ` starting ${startTermCode}` : ""}.</li>
              <li>Their DALI Google account is created.</li>
              <li>The Accepted email goes to {email.trim()} with their sign-in details.</li>
              {check?.notes.some((n) => n.startsWith("Accepting closes")) && (
                <li>Their other open applications this cycle are closed.</li>
              )}
              {blanks.length > 0 && <li>{sentence(`Left blank: ${blanks.join(", ")}`)}</li>}
              <li>The cycle stays {STATUS_LABEL[form?.cycle.status ?? ""] ?? form?.cycle.status}.</li>
            </ul>
            <button
              type="button"
              onClick={() => setPreviewing(true)}
              className="flex items-center gap-1.5 self-start text-sm font-semibold text-os-accent-ink hover:underline"
            >
              <Eye className="h-4 w-4" aria-hidden />
              Preview the email
            </button>
          </div>
          <ModalFooter onCancel={() => setStep("edit")} cancelLabel="Back" cancelDisabled={busy}>
            <Button variant="destructive" onClick={accept} disabled={busy}>
              {busy ? "Accepting…" : "Accept and send"}
            </Button>
          </ModalFooter>
          {previewing && (
            <DecisionEmailPreviewModal
              recipient={{ firstName: firstName.trim(), lastName: lastName.trim(), to: email.trim(), domain: domain?.name ?? "" }}
              type="Accepted"
              email={ctx.hiringEmails[ACCEPTED_SLOT] ?? null}
              slot={ACCEPTED_SLOT}
              dates={{
                startTermCode,
                offerRespondBy: ctx.offerRespondBy ? new Date(ctx.offerRespondBy) : null,
                waitlistRespondBy: ctx.waitlistRespondBy ? new Date(ctx.waitlistRespondBy) : null,
              }}
              onClose={() => setPreviewing(false)}
            />
          )}
        </>
      )}
    </Modal>
  );
}
