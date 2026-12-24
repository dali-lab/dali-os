import { type StatusMeaning, STATUS_DOT as STATUS_DOT_CLASS } from "~/lib/status-meaning";
import { useMemo, useState } from "react";
import { useRevalidator } from "react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { Checkbox } from "~/components/ui/Checkbox";
import { IconButton } from "~/components/ui/IconButton";
import { cn } from "~/lib/cn";
import { PairingReviewPanel } from "~/mentorship/components/PairingReviewPanel";
import type { FinalizeStatus } from "../lib/staffing-board";
import { PromoteMentorsNotice, useNonP3Mentors } from "./PromoteMentorsNotice";

type OptionalStep = "slack" | "github" | "gmail";
type Step = "assignments" | OptionalStep;
type StepResult = { status: "ok" | "skipped" | "error"; message: string };

type ProjectOutcome = {
  projectId: string;
  results?: { results?: Partial<Record<Step, StepResult>> };
  error?: string;
};

const OPTIONAL_STEPS: { id: OptionalStep; label: string; description: string }[] = [
  { id: "slack", label: "Post the team to Slack", description: "In each project's channel" },
  { id: "github", label: "Set up the GitHub team", description: "With access to the project's repos" },
  { id: "gmail", label: "Create the team email group", description: "With everyone on the project" },
];

const STEP_LABELS: Record<Step, string> = {
  assignments: "Assignments",
  slack: "Slack",
  github: "GitHub",
  gmail: "Email group",
};
const STEP_ORDER = Object.keys(STEP_LABELS) as Step[];

const STEP_DOT: Record<StepResult["status"], StatusMeaning> = { ok: "done", skipped: "unset", error: "stopped" };

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
const assignmentsOk = (o: ProjectOutcome) => !o.error && o.results?.results?.assignments?.status === "ok";

function Dot({ tone }: { tone: StatusMeaning }) {
  return <span className={cn("h-2 w-2 shrink-0 rounded-full", STATUS_DOT_CLASS[tone])} aria-hidden />;
}

export function FinalizeAllModal({
  open,
  onClose,
  cycleId,
  termId,
  termCode,
  projects,
}: {
  open: boolean;
  onClose: () => void;
  cycleId: string;
  termId: string;
  termCode: string;
  projects: { id: string; name: string; status: FinalizeStatus }[];
}) {
  const revalidator = useRevalidator();
  const [picked, setPicked] = useState(() => new Set(projects.filter((p) => p.status.due).map((p) => p.id)));
  const [steps, setSteps] = useState<ReadonlySet<OptionalStep>>(() => new Set());
  const nonP3Mentors = useNonP3Mentors(open, cycleId);
  const [promoteMentors, setPromoteMentors] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<ProjectOutcome[] | null>(null);

  const names = Object.fromEntries(projects.map((p) => [p.id, p.name]));
  const selected = projects.filter((p) => picked.has(p.id) && !p.status.blocked);
  const mentors = nonP3Mentors.filter((m) => selected.some((p) => p.id === m.projectId));

  function toggle<T>(set: ReadonlySet<T>, value: T): Set<T> {
    const next = new Set(set);
    if (!next.delete(value)) next.add(value);
    return next;
  }

  async function run() {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch("/api/staffing/finalize-all", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cycleId,
          projectIds: selected.map((p) => p.id),
          automations: ["assignments", ...steps],
          promoteMentors: promoteMentors && mentors.length > 0,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { projects?: ProjectOutcome[]; error?: string };
      if (!res.ok) {
        setError(json.error ?? "Couldn't finalize. Try again.");
        return;
      }
      setOutcomes(json.projects ?? []);
      revalidator.revalidate();
    } catch {
      setError("Couldn't finalize. Check your connection, then look at the board before trying again.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="finalize-all-modal-title"
      containerClassName={modalCardClass("max-w-xl")}
      disableEscape={running}
    >
      {outcomes ? (
        <Results outcomes={outcomes} names={names} cycleId={cycleId} termId={termId} onClose={onClose} />
      ) : (
        <>
          <ModalHeader
            titleId="finalize-all-modal-title"
            title="Finalize projects"
            subtitle={`Confirms who is on each project${termCode ? ` for ${termCode}` : ""} and tells them.`}
            onClose={onClose}
            hideClose={running}
          />
          {error && (
            <div
              role="alert"
              className="mb-3 rounded-os-item border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </div>
          )}
          <ul className="mb-4 flex max-h-[40vh] flex-col overflow-y-auto rounded-os-item bg-os-raised p-1.5 border border-os-container">
            {projects.map((p) => (
              <li key={p.id} className="grid grid-cols-2 items-start gap-3 px-2 py-1.5">
                <Checkbox
                  label={p.name}
                  checked={picked.has(p.id) && !p.status.blocked}
                  disabled={running || p.status.blocked !== null}
                  onChange={() => setPicked((prev) => toggle(prev, p.id))}
                  className="touch:min-h-[40px]"
                />
                <span className="flex items-baseline gap-2 text-sm text-muted-foreground">
                  <Dot tone={p.status.dot} />
                  <span className="min-w-0">{p.status.blocked ?? p.status.label}</span>
                </span>
              </li>
            ))}
          </ul>
          <PromoteMentorsNotice
            mentors={mentors}
            projectNames={names}
            checked={promoteMentors}
            disabled={running}
            onChange={setPromoteMentors}
          />
          <fieldset className="flex flex-col gap-2.5">
            <legend className="mb-2 text-sm font-medium text-foreground">Optional steps</legend>
            {OPTIONAL_STEPS.map((s) => (
              <Checkbox
                key={s.id}
                label={s.label}
                description={s.description}
                checked={steps.has(s.id)}
                disabled={running}
                onChange={() => setSteps((prev) => toggle(prev, s.id))}
                className="px-3.5"
              />
            ))}
          </fieldset>
          <ModalFooter onCancel={onClose} cancelDisabled={running}>
            <Button disabled={running || selected.length === 0} onClick={() => void run()}>
              {running ? "Finalizing…" : `Finalize ${plural(selected.length, "project")}`}
            </Button>
          </ModalFooter>
        </>
      )}
    </Modal>
  );
}

function Results({
  outcomes,
  names,
  cycleId,
  termId,
  onClose,
}: {
  outcomes: ProjectOutcome[];
  names: Record<string, string>;
  cycleId: string;
  termId: string;
  onClose: () => void;
}) {
  const [reviewIndex, setReviewIndex] = useState(0);
  const reviewable = useMemo(() => outcomes.filter(assignmentsOk).map((o) => o.projectId), [outcomes]);
  const reviewing = reviewable[reviewIndex];
  const failed = outcomes.reduce(
    (n, o) => n + (o.error ? 1 : Object.values(o.results?.results ?? {}).filter((r) => r.status === "error").length),
    0,
  );
  const done = reviewable.length;
  const title =
    done === outcomes.length
      ? `${plural(done, "project")} finalized`
      : `${done} of ${plural(outcomes.length, "project")} finalized`;

  return (
    <>
      <ModalHeader
        titleId="finalize-all-modal-title"
        title={title}
        subtitle={failed > 0 ? `${plural(failed, "step")} didn't finish.` : undefined}
        onClose={onClose}
      />
      <ul className="max-h-[40vh] divide-y divide-os-container overflow-y-auto rounded-os-item bg-os-raised px-3 border border-os-container">
        {outcomes.map((o) => (
          <li key={o.projectId} className="flex flex-col gap-1.5 py-3 text-sm">
            <span className="font-medium text-foreground">{names[o.projectId] ?? "Project"}</span>
            {o.error ? (
              <StepRow label={STEP_LABELS.assignments} result={{ status: "error", message: o.error }} />
            ) : (
              STEP_ORDER.map((step) => {
                const result = o.results?.results?.[step];
                return result && <StepRow key={step} label={STEP_LABELS[step]} result={result} />;
              })
            )}
          </li>
        ))}
      </ul>

      {reviewing && (
        <section className="mt-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="min-w-0 text-sm font-medium text-foreground">
              Mentor pairings for {names[reviewing] ?? "this project"}
            </h3>
            {reviewable.length > 1 && (
              <div className="flex shrink-0 items-center gap-1">
                <span className="text-xs tabular-nums text-muted-foreground">
                  {reviewIndex + 1} of {reviewable.length}
                </span>
                <IconButton
                  label="Previous project"
                  icon={ChevronLeft}
                  disabled={reviewIndex === 0}
                  onClick={() => setReviewIndex((i) => i - 1)}
                />
                <IconButton
                  label="Next project"
                  icon={ChevronRight}
                  disabled={reviewIndex === reviewable.length - 1}
                  onClick={() => setReviewIndex((i) => i + 1)}
                />
              </div>
            )}
          </div>
          <div className="mt-2 max-h-[30vh] overflow-y-auto pr-1">
            <PairingReviewPanel key={reviewing} projectId={reviewing} termId={termId} cycleId={cycleId} />
          </div>
        </section>
      )}

      <div className="mt-6 flex justify-end">
        <Button onClick={onClose}>
          Done
        </Button>
      </div>
    </>
  );
}

function StepRow({ label, result }: { label: string; result: StepResult }) {
  return (
    <div className="flex items-baseline gap-2" data-status={result.status}>
      <Dot tone={STEP_DOT[result.status]} />
      <span className="w-24 shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 text-foreground">{result.message}</span>
    </div>
  );
}
