import { useEffect, useState } from "react";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { Check } from "lucide-react";
import type { Route } from "./+types/education.ce-credit";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { prisma } from "~/lib/db.server";
import { resolveTermFilter } from "~/lib/terms";
import { redirectDartmouthToPortal } from "~/education/lib/access.server";
import { CE_EARNED_ADMIN } from "~/education/lib/ce-status";
import {
  myCeStatus,
  submitReflection,
} from "~/education/lib/ce-credits.server";
import { TermFilter } from "~/components/TermFilter";
import { Button } from "~/components/ui/Button";
import { TextArea } from "~/components/ui/TextArea";
import { Card } from "~/components/ui/Card";
import { CeCreditExemptState, CeCreditNoTermState } from "~/education/components/EducationEmptyStates";
import { Combobox } from "~/components/ui/floating";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass, useOsChrome } from "~/components/os-chrome";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { cn } from "~/lib/cn";
import { SEASON_NAMES } from "~/lib/display";

export const meta: Route.MetaFunction = () => [{ title: "CE credit · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const portalRedirect = redirectDartmouthToPortal(auth);
  if (portalRedirect) return portalRedirect;
  const { terms, selected, termId } = await resolveTermFilter(request);
  const term = termId
    ? await prisma.term.findUnique({
        where: { id: termId },
        select: { id: true, code: true, season: true, endDate: true },
      })
    : null;
  const status = term ? await myCeStatus(auth.user.sub, term.id) : null;
  return {
    terms,
    selected,
    term,
    ended: term ? term.endDate < new Date() : false,
    staff: term !== null && status === null,
    status,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const formData = await request.formData();
  if (formData.get("intent") !== "submit-reflection")
    return Response.json({ error: "Unknown intent" }, { status: 400 });
  const result = await submitReflection({
    userId: auth.user.sub,
    termId: String(formData.get("termId") ?? ""),
    offeringId: String(formData.get("offeringId") ?? "") || null,
    body: String(formData.get("body") ?? ""),
  });
  if ("error" in result) return { error: result.error };
  return { ok: true as const };
}

const WHY = [
  {
    title: "Build new skills",
    body: "Pick up things your project might not teach you.",
    tone: "bg-[var(--os-role-amber-fill)] text-[var(--os-role-amber-ink)]",
  },
  {
    title: "Explore other areas",
    body: "Try design, hardware or code outside your usual lane.",
    tone: "bg-[var(--os-role-teal-fill)] text-[var(--os-role-teal-ink)]",
  },
  {
    title: "Get ready for bigger work",
    body: "Feel more prepared to take on advanced roles.",
    tone: "bg-[var(--os-role-violet-fill)] text-[var(--os-role-violet-ink)]",
  },
  {
    title: "Bring ideas back",
    body: "Meet people across the lab and bring new ideas to your team.",
    tone: "bg-[var(--os-role-pink-fill)] text-[var(--os-role-pink-ink)]",
  },
];

export type TrackStep = { title: string; done: boolean };

export function ProgressTracker({ steps }: { steps: TrackStep[] }) {
  return (
    <ol className="grid grid-cols-3" aria-label="CE credit progress">
      {steps.map((step, i) => (
        <li key={step.title} className="flex min-w-0 flex-col items-start gap-2 pr-3 [overflow-wrap:anywhere] last:pr-0">
          <div className="flex w-full items-center">
            <span
              className={cn(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                step.done
                  ? "bg-[var(--os-status-done-fill)] text-[var(--os-status-done-ink)]"
                  : "border-2 border-os-container bg-background text-os-grey",
              )}
            >
              {step.done ? <Check className="h-4 w-4" strokeWidth={3} /> : i + 1}
              <span className="sr-only">{step.done ? " done" : " to do"}</span>
            </span>
            {i < steps.length - 1 && (
              <span
                aria-hidden="true"
                data-step-line
                className={cn(
                  "mx-2 h-px flex-1",
                  steps[i + 1].done ? "bg-[var(--os-status-done-edge)]" : "bg-os-container",
                )}
              />
            )}
          </div>
          <p className="text-sm font-semibold text-foreground">{step.title}</p>
        </li>
      ))}
    </ol>
  );
}

export default function CeCreditPage() {
  const { terms, selected, term, ended, staff, status } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const chrome = useOsChrome();
  const tz = useUserTimeZone();
  const fmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: tz });

  const attended = status?.attended ?? [];
  const grant = status?.grants[0];
  const options = [
    ...attended
      .filter((s, i) => attended.findIndex((o) => o.offeringId === s.offeringId) === i)
      .map((s) => ({ value: s.offeringId, label: s.offeringTitle })),
    ...(grant
      ? [{ value: CE_EARNED_ADMIN, label: `Granted by admin${grant.reason ? `: ${grant.reason}` : ""}` }]
      : []),
  ];
  const [choice, setChoice] = useState(
    status?.reflection
      ? (attended.find((a) => a.sessionId === status.reflection!.sessionId)?.offeringId ??
        CE_EARNED_ADMIN)
      : (options[0]?.value ?? ""),
  );
  const submitting = navigation.state === "submitting";

  const didAttend = options.length > 0;
  const reflected = status?.reflection != null;
  const overridden = status?.state === "override";

  const canWrite = didAttend && !ended;

  const [editing, setEditing] = useState(false);
  const [viewing, setViewing] = useState(false);
  useEffect(() => {
    if (actionData && "ok" in actionData) setEditing(false);
  }, [actionData]);
  const reflection = status?.reflection ?? null;
  const showSummary = reflection !== null && !editing;
  const reflectedOn = reflection
    ? reflection.sessionId
      ? (attended.find((a) => a.sessionId === reflection.sessionId)?.offeringTitle ?? "A session")
      : "Granted by admin"
    : "";
  const complete = status?.state === "auto" || overridden;
  const trackerSteps: TrackStep[] = [
    {
      title: "Attend a session",
      done: didAttend,
    },
    {
      title: "Write a reflection",
      done: reflected,
    },
    {
      title: "Credit earned",
      done: complete,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          {term && (
            <p className={chrome.heading}>
              {SEASON_NAMES[term.season]} {term.code}
            </p>
          )}
          <h1 className="sr-only">CE credit</h1>
        </div>
        <TermFilter terms={terms} selected={selected} includeAll={false} replace />
      </header>

      {!term ? (
        <CeCreditNoTermState />
      ) : staff ? (
        <CeCreditExemptState />
      ) : (
        <>
          <section className={cn(chrome.panel, chrome.panelPad, "flex flex-col gap-5")}>
            <ProgressTracker steps={trackerSteps} />
          </section>
          {showSummary && reflection ? (
            <>
              <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">Your reflection</p>
                  <p className="text-xs text-os-grey">
                    {reflectedOn} · submitted {fmt.format(new Date(reflection.createdAt))}
                    {ended ? " · read only" : ` · you can edit until ${fmt.format(new Date(term.endDate))}`}
                  </p>
                </div>
                {ended ? (
                  <Button type="button" variant="secondary" onClick={() => setViewing(true)}>
                    View
                  </Button>
                ) : (
                  <Button type="button" variant="secondary" onClick={() => setEditing(true)}>
                    Edit response
                  </Button>
                )}
              </Card>
              <Modal open={viewing} onClose={() => setViewing(false)} labelledBy="my-reflection-title" containerClassName={modalCardClass("max-w-lg")}>
                <ModalHeader
                  titleId="my-reflection-title"
                  title="Your reflection"
                  subtitle={reflectedOn}
                  onClose={() => setViewing(false)}
                />
                <p className="whitespace-pre-wrap text-sm text-foreground">{reflection.body}</p>
              </Modal>
            </>
          ) : (
          <section className={chrome.sectionShell}>
            <h2 className={chrome.sectionTitle}>Reflection</h2>
            <Form method="post" className={cn(chrome.panel, chrome.panelPad, chrome.formClass, "flex flex-col gap-5")}>
              <input type="hidden" name="intent" value="submit-reflection" />
              <input type="hidden" name="termId" value={term.id} />
              <input type="hidden" name="offeringId" value={choice === CE_EARNED_ADMIN ? "" : choice} />
              <div className="os-field-group">
                <span className="os-field-label">Which workshop or miniseries did you attend?</span>
                <Combobox
                  value={choice}
                  onChange={setChoice}
                  disabled={!canWrite}
                  ariaLabel="Workshop or miniseries you attended"
                  placeholder={didAttend ? "Pick one" : "None yet"}
                  options={options}
                />
                <p className="os-field-hint">
                  {didAttend
                    ? "Only workshops and miniseries you were marked present at are listed."
                    : "Attend a workshop or miniseries session first."}
                </p>
              </div>
              <label className="os-field-group">
                <span>What did you learn from it?</span>
                <TextArea
                  name="body"
                  rows={5}
                  required
                  maxLength={5000}
                  disabled={!canWrite}
                  defaultValue={status?.reflection?.body ?? ""}
                  key={status?.reflection?.id ?? "new"}
                />
              </label>
              {actionData && "error" in actionData && (
                <p role="alert" className="text-sm text-destructive">
                  {actionData.error}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-os-grey">
                  Goes to the education leads. Only they can see it.
                </p>
                <div className="flex items-center gap-2">
                  {editing && (
                    <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                      Cancel
                    </Button>
                  )}
                  <Button type="submit" disabled={!canWrite || !choice || submitting}>
                    {reflected ? "Update reflection" : "Submit reflection"}
                  </Button>
                </div>
              </div>
            </Form>
          </section>
          )}
        </>
      )}

      <section className={chrome.sectionShell}>
        <h2 className={chrome.sectionTitle}>Why CE credit?</h2>
        <p className={chrome.bodyText}>
          DALI wants the lab to be a place to learn and grow, not just ship projects. CE sessions
          are how that happens.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {WHY.map((w, i) => (
            <div key={w.title} className={cn("flex items-start gap-3 rounded-os-card p-4", w.tone)}>
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-background/60 text-xs font-semibold">
                {i + 1}
              </span>
              <div>
                <p className="text-sm font-semibold">{w.title}</p>
                <p className="text-sm opacity-80">{w.body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
