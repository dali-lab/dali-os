import { useEffect, useMemo, useState } from "react";
import { useRevalidator } from "react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { Checkbox } from "~/components/ui/Checkbox";
import { PairingReviewPanel } from "~/mentorship/components/PairingReviewPanel";
import { PromoteMentorsNotice, useNonP3Mentors } from "./PromoteMentorsNotice";

type Automation = "assignments" | "slack" | "gmail" | "github";

type StepResult = { status: "ok" | "skipped" | "error"; message: string };

type ProjectOutcome = {
  projectId: string;
  // finalizeStaffing returns { results } for a real run (we never send
  // saveFieldsOnly here), or the route reports a per-project error string.
  results?: { results?: Partial<Record<Automation, StepResult>> };
  error?: string;
};

// Same automations as the per-project Finalize modal, but bulk finalize can't
// edit each project's Slack channel / GitHub slug — those steps use the value
// stored on the project (or the name-derived default). Assignments is the only
// one checked by default: propagating rosters across the cohort is safe and
// side-effect-free, whereas Slack/Gmail/GitHub each fan out to every project's
// external surface, so a lead opts into those deliberately.
const AUTOMATIONS: { id: Automation; label: string; description: string }[] = [
  {
    id: "assignments",
    label: "Propagate assignments",
    description:
      "Confirm proposed staffing rows and write canonical ProjectAssignment + DomainEligibility for every project.",
  },
  {
    id: "slack",
    label: "Post rosters to Slack",
    description: "Announce each project's confirmed roster in its staffing channel.",
  },
  {
    id: "github",
    label: "Set up GitHub teams",
    description:
      "Create each project's GitHub team, add its confirmed roster, and grant it access to each project's repos.",
  },
  {
    id: "gmail",
    label: "Create team email groups",
    description: "Get-or-create each project's -team Google Group and add its confirmed roster.",
  },
];

export function FinalizeAllModal({
  open,
  onClose,
  cycleId,
  termId,
  projects,
}: {
  open: boolean;
  onClose: () => void;
  cycleId: string;
  termId: string;
  projects: { id: string; name: string }[];
}) {
  const dialog = useDialog();
  const revalidator = useRevalidator();
  const [selected, setSelected] = useState<Set<Automation>>(() => new Set<Automation>(["assignments"]));
  const nonP3Mentors = useNonP3Mentors(open, cycleId);
  const [promoteMentors, setPromoteMentors] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<ProjectOutcome[] | null>(null);
  const [reviewIndex, setReviewIndex] = useState(0);

  const projectName = (id: string) => projects.find((p) => p.id === id)?.name ?? "project";

  // Projects whose assignments propagated cleanly — those are the ones with
  // freshly derived pairings worth stepping through.
  const reviewable = useMemo(
    () =>
      (outcomes ?? [])
        .filter((o) => !o.error && o.results?.results?.assignments?.status === "ok")
        .map((o) => o.projectId),
    [outcomes],
  );
  useEffect(() => {
    setReviewIndex(0);
  }, [outcomes]);

  function toggle(id: Automation) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function run() {
    if (selected.size === 0) {
      setError("Select at least one automation.");
      return;
    }
    const count = `${projects.length} project${projects.length === 1 ? "" : "s"}`;
    const ok = await dialog.confirm({
      title: `Finalize ${count}?`,
      description: `This runs for every project on the board: ${AUTOMATIONS.filter((a) => selected.has(a.id))
        .map((a) => a.label)
        .join(", ")}.`,
      confirmLabel: `Finalize ${count}`,
    });
    if (!ok) return;
    setRunning(true);
    setError(null);
    setOutcomes(null);
    try {
      const res = await fetch("/api/staffing/finalize-all", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cycleId,
          projectIds: projects.map((p) => p.id),
          automations: [...selected],
          promoteMentors: promoteMentors && nonP3Mentors.length > 0,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        projects?: ProjectOutcome[];
        error?: string;
      };
      if (!res.ok) {
        setError(json.error ?? `Request failed: ${res.status}`);
        return;
      }
      setOutcomes(json.projects ?? []);
      // Assignments may have changed the board's confirmed state.
      revalidator.revalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setRunning(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="finalize-all-modal-title"
      containerClassName={modalCardClass("max-w-lg")}
      disableEscape={running}
    >
      <ModalHeader
        titleId="finalize-all-modal-title"
        title="Finalize all projects"
        subtitle={`Run the selected automations for all ${projects.length} board project${
          projects.length === 1 ? "" : "s"
        }. Safe to re-run.`}
        onClose={onClose}
        hideClose={running}
      />

      {error && (
        <div className="bg-destructive/10 border border-destructive/30 text-destructive text-sm rounded-md px-3 py-2 mb-3">
          {error}
        </div>
      )}

      <PromoteMentorsNotice
        mentors={nonP3Mentors}
        projectNames={Object.fromEntries(projects.map((p) => [p.id, p.name]))}
        checked={promoteMentors}
        disabled={running}
        onChange={setPromoteMentors}
      />

      <ul className="flex flex-col gap-2">
        {AUTOMATIONS.map((a) => (
          <li key={a.id} className={cn("p-3 flex items-start gap-3", "rounded-os-item bg-os-well")}>
            <Checkbox
              checked={selected.has(a.id)}
              disabled={running}
              onChange={() => toggle(a.id)}
              aria-label={a.label}
            />
            <div className="min-w-0 flex-1">
              <span className="text-sm font-medium text-foreground">{a.label}</span>
              <p className="text-xs text-muted-foreground mt-0.5">{a.description}</p>
            </div>
          </li>
        ))}
      </ul>

      {outcomes && (
        <div className="mt-4 border-t border-border pt-3">
          <p className="text-xs font-medium text-muted-foreground mb-2">Results</p>
          <ul className="flex flex-col gap-2 max-h-64 overflow-y-auto">
            {outcomes.map((o) => {
              const steps = o.results?.results;
              return (
                <li key={o.projectId} className="text-sm">
                  <span className="font-medium text-foreground">{projectName(o.projectId)}</span>
                  {o.error ? (
                    <span className="text-destructive"> — ✗ {o.error}</span>
                  ) : steps ? (
                    <ul className="mt-0.5 ml-3 flex flex-col gap-0.5">
                      {[...selected].map((id) => {
                        const r = steps[id];
                        if (!r) return null;
                        return (
                          <li
                            key={id}
                            className={cn(
                              "text-xs",
                              r.status === "ok"
                                ? "text-os-green"
                                : r.status === "error"
                                  ? "text-destructive"
                                  : "text-muted-foreground",
                            )}
                          >
                            {r.status === "ok" ? "✓ " : r.status === "error" ? "✗ " : "– "}
                            {r.message}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <span className="text-muted-foreground"> — no result</span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {reviewable.length > 0 && (
        <div className="mt-4 border-t border-border pt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium text-foreground">
              Review pairings — {projectName(reviewable[reviewIndex])}
            </p>
            {reviewable.length > 1 && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">
                  {reviewIndex + 1} of {reviewable.length}
                </span>
                <button
                  type="button"
                  disabled={reviewIndex === 0}
                  onClick={() => setReviewIndex((i) => Math.max(0, i - 1))}
                  className="text-muted-foreground hover:text-foreground disabled:opacity-40"
                  aria-label="Previous project"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden />
                </button>
                <button
                  type="button"
                  disabled={reviewIndex === reviewable.length - 1}
                  onClick={() =>
                    setReviewIndex((i) => Math.min(reviewable.length - 1, i + 1))
                  }
                  className="text-muted-foreground hover:text-foreground disabled:opacity-40"
                  aria-label="Next project"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden />
                </button>
              </div>
            )}
          </div>
          <p className="text-xs text-muted-foreground mb-2">
            Each mentee has one mentor. Reassign to rebalance before you finish.
          </p>
          <div className="max-h-[40vh] overflow-y-auto pr-1">
            <PairingReviewPanel
              key={reviewable[reviewIndex]}
              projectId={reviewable[reviewIndex]}
              termId={termId}
              cycleId={cycleId}
            />
          </div>
        </div>
      )}

      <div className="flex items-center justify-end gap-2 mt-4">
        <Button
          variant="primary"
          size="sm"
          disabled={running || selected.size === 0}
          onClick={() => void run()}
        >
          {running
            ? "Running…"
            : `Finalize all (${projects.length} project${projects.length === 1 ? "" : "s"})`}
        </Button>
      </div>
    </Modal>
  );
}
