import { useEffect, useState } from "react";
import { Link, useRevalidator } from "react-router";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { Button } from "~/components/ui/Button";
import { Checkbox } from "~/components/ui/Checkbox";
import { TextInput } from "~/components/ui/TextInput";
import { Segmented } from "~/components/ui/Segmented";
import { buttonClasses } from "~/components/ui/Button";
import { PromoteMentorsNotice, useNonP3Mentors } from "./PromoteMentorsNotice";
import { PiPicker, type PiPerson } from "./PiPicker";

type Automation = "assignments" | "slack" | "gmail" | "github";

type StepResult = { status: "ok" | "skipped" | "error"; message: string };

type SlackWelcomeMode = "edit" | "new";
type SlackWelcomeState = { postedAt: string | null; editable: boolean } | null;

function useSlackWelcome(open: boolean, cycleId: string, projectId: string, version: number) {
  const [welcome, setWelcome] = useState<SlackWelcomeState>(null);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const params = new URLSearchParams({ cycleId, projectId });
    (async () => {
      try {
        const res = await fetch(`/api/staffing/finalize?${params}`, { credentials: "include" });
        if (!res.ok) return;
        const d = (await res.json()) as { slackWelcome: SlackWelcomeState };
        if (!cancelled) setWelcome(d.slackWelcome);
      } catch {
        // Without it the choice is hidden and a re-run leaves the earlier post alone.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, cycleId, projectId, version]);
  return welcome;
}

const AUTOMATIONS: {
  id: Automation;
  label: string;
  description: string;
  // `configured: false` renders disabled with a "Not configured" note. A
  // `true` automation is wired end-to-end; runtime gaps (e.g. a missing env var
  // or unset project field) are reported by the server as a per-step "skipped"
  // result rather than disabling the control here.
  configured: boolean;
}[] = [
  {
    id: "assignments",
    label: "Propagate assignments",
    description:
      "Confirm proposed staffing rows and write canonical ProjectAssignment + DomainEligibility.",
    configured: true,
  },
  {
    id: "slack",
    label: "Post roster to Slack",
    description: "Announce the confirmed roster in the staffing channel.",
    configured: true,
  },
  {
    id: "github",
    label: "Set up GitHub teams",
    description:
      "Create the project's GitHub team, add the confirmed roster, and grant it access to the project's repos.",
    configured: true,
  },
  {
    id: "gmail",
    label: "Create team email group",
    description:
      "Get-or-create the project's -team Google Group and add the confirmed roster to it.",
    configured: true,
  },
];

export function FinalizeModal({
  open,
  onClose,
  cycleId,
  projectId,
  projectName,
  defaultSlackChannel,
  defaultGithubSlug,
  pi,
  coreMembers,
}: {
  open: boolean;
  onClose: () => void;
  cycleId: string;
  termId: string;
  projectId: string;
  projectName: string;
  // Pre-fill for the editable channel/team fields. Slack defaults to the
  // project-name-derived channel; GitHub to the project's stored slug (or "").
  defaultSlackChannel?: string;
  defaultGithubSlug?: string;
  pi: PiPerson | null;
  coreMembers: PiPerson[];
}) {
  const revalidator = useRevalidator();
  const [confirming, setConfirming] = useState<Automation[] | null>(null);
  const [selected, setSelected] = useState<Set<Automation>>(
    () => new Set(AUTOMATIONS.filter((a) => a.configured).map((a) => a.id)),
  );
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<Partial<Record<Automation, StepResult>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Editable identifiers, shared with the project details page. Slack defaults to
  // the project's stored channel name (else derived); GitHub to its stored slug.
  const initialSlack = defaultSlackChannel ?? "";
  const initialGithub = defaultGithubSlug ?? "";
  const [slackChannel, setSlackChannel] = useState(initialSlack);
  const [githubSlug, setGithubSlug] = useState(initialGithub);
  const [savingFields, setSavingFields] = useState(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const fieldsDirty = slackChannel !== initialSlack || githubSlug !== initialGithub;

  const [piUserId, setPiUserId] = useState<string | null>(pi?.userId ?? null);
  const [savingPi, setSavingPi] = useState(false);

  const nonP3Mentors = useNonP3Mentors(open, cycleId, projectId);
  const [runCount, setRunCount] = useState(0);
  const slackWelcome = useSlackWelcome(open, cycleId, projectId, runCount);
  const [welcomeMode, setWelcomeMode] = useState<SlackWelcomeMode>("edit");
  const effectiveWelcomeMode: SlackWelcomeMode = slackWelcome?.editable ? welcomeMode : "new";
  const [promoteMentors, setPromoteMentors] = useState(true);

  // Persist the channel name + GitHub slug to the Project WITHOUT running
  // automations (keeps the project details page in sync). Cancel reverts edits.
  async function saveFields() {
    setSavingFields(true);
    setError(null);
    setSavedNote(null);
    try {
      const res = await fetch("/api/staffing/finalize", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cycleId,
          projectId,
          automations: [],
          saveFieldsOnly: true,
          slackChannel: slackChannel.trim(),
          githubTeamSlug: githubSlug.trim(),
        }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setError(json.error ?? `Save failed: ${res.status}`);
        return;
      }
      setSavedNote("Saved.");
      // Reflect the new values on the project details page if it's open.
      revalidator.revalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSavingFields(false);
    }
  }

  async function savePi(next: string | null) {
    const previous = piUserId;
    setPiUserId(next);
    setSavingPi(true);
    setError(null);
    try {
      const res = await fetch("/api/staffing/finalize", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cycleId,
          projectId,
          automations: [],
          saveFieldsOnly: true,
          piUserId: next,
        }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setPiUserId(previous);
        setError(json.error ?? `Save failed: ${res.status}`);
        return;
      }
      revalidator.revalidate();
    } catch (err) {
      setPiUserId(previous);
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSavingPi(false);
    }
  }

  function cancelFields() {
    setSlackChannel(initialSlack);
    setGithubSlug(initialGithub);
    setSavedNote(null);
    setError(null);
  }

  function toggle(id: Automation) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAll() {
    setSelected(new Set(AUTOMATIONS.filter((a) => a.configured).map((a) => a.id)));
  }

  function unselectAll() {
    setSelected(new Set());
  }

  function handleFinalize(ids: Automation[]) {
    if (ids.length === 0) {
      setError("Select at least one automation.");
      return;
    }
    setError(null);
    setConfirming(ids);
  }

  async function run(ids: Automation[]) {
    if (ids.length === 0) {
      setError("Select at least one automation.");
      return;
    }
    setConfirming(null);
    setRunning(true);
    setError(null);
    setResults(null);
    try {
      const res = await fetch("/api/staffing/finalize", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cycleId,
          projectId,
          automations: ids,
          slackChannel: slackChannel.trim() || undefined,
          githubTeamSlug: githubSlug.trim() || undefined,
          promoteMentors: promoteMentors && nonP3Mentors.length > 0,
          slackWelcome: slackWelcome ? effectiveWelcomeMode : undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        results?: Partial<Record<Automation, StepResult>>;
        error?: string;
      };
      if (!res.ok) {
        setError(json.error ?? `Request failed: ${res.status}`);
        return;
      }
      const stepResults = json.results ?? {};
      setResults(stepResults);
      setRunCount((n) => n + 1);
      // Assignments may have changed the board's confirmed state.
      revalidator.revalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setRunning(false);
    }
  }

  const succeeded =
    results !== null && !Object.values(results).some((r) => r?.status === "error");

  if (succeeded) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        labelledBy="finalize-modal-title"
        containerClassName={modalCardClass("max-w-2xl")}
      >
        <ModalHeader
          titleId="finalize-modal-title"
          title={`${projectName} is finalized`}
          subtitle="Assignments are saved and pairings are ready to review."
          onClose={onClose}
        />
        <ul className="flex flex-col gap-1.5 rounded-os-item bg-os-well p-3">
          {AUTOMATIONS.filter((a) => results?.[a.id]).map((a) => {
            const r = results![a.id]!;
            return (
              <li key={a.id} className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{a.label}</span>
                {` · ${r.message}`}
              </li>
            );
          })}
        </ul>
        <div className="mt-4 flex items-center justify-end gap-2">
          <Link
            to={`/projects/${projectId}?tab=mentorship`}
            className={buttonClasses("secondary", "sm")}
          >
            Review pairings
          </Link>
          <Button variant="primary" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      </Modal>
    );
  }

  if (confirming) {
    const labels = confirming.map((id) => AUTOMATIONS.find((a) => a.id === id)?.label ?? id);
    return (
      <Modal
        open={open}
        onClose={onClose}
        labelledBy="finalize-modal-title"
        containerClassName={modalCardClass("max-w-2xl")}
      >
        <ModalHeader
          titleId="finalize-modal-title"
          title={`Finalize ${projectName}?`}
          subtitle="Safe to re-run if anything needs another pass."
          onClose={onClose}
        />
        <div className="rounded-os-item bg-[var(--os-role-blue-fill)] p-3 text-sm text-[var(--os-role-blue-ink)]">
          <p>This will run the steps below and update Slack, GitHub and Google as selected.</p>
          <ul className="mt-1.5 list-disc pl-5">
            {labels.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
        <div className="mt-4 flex items-center justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={() => setConfirming(null)}>
            Back
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="!bg-[var(--os-role-blue-ink)] !text-[var(--os-role-blue-fill)] hover:!bg-[var(--os-role-blue-ink)]/90"
            onClick={() => void run(confirming)}
          >
            Finalize now
          </Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="finalize-modal-title"
      containerClassName={modalCardClass("max-w-2xl")}
      disableEscape={running}
    >
      <ModalHeader
        titleId="finalize-modal-title"
        title={`Finalize ${projectName}`}
        subtitle="Run the selected automations. Safe to re-run."
        onClose={onClose}
        hideClose={running}
      />

      {error && (
        <div className="bg-destructive/10 border border-destructive/30 text-destructive text-sm rounded-md px-3 py-2 mb-3">
          {error}
        </div>
      )}

      <div className="mb-3 flex items-center gap-3 rounded-os-item bg-os-well p-3">
        <span className="text-sm font-medium text-foreground">PI</span>
        <div className="min-w-0 flex-1">
          <PiPicker
            value={piUserId}
            pi={pi}
            coreMembers={coreMembers}
            disabled={running || savingPi}
            onChange={(v) => void savePi(v)}
          />
        </div>
      </div>

      <PromoteMentorsNotice
        mentors={nonP3Mentors}
        checked={promoteMentors}
        disabled={running}
        onChange={setPromoteMentors}
      />

      <div className="flex items-center justify-end gap-3 mb-2">
        <button
          type="button"
          disabled={running || selected.size === AUTOMATIONS.filter((a) => a.configured).length}
          onClick={selectAll}
          className="text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:hover:text-muted-foreground transition-colors"
        >
          Select all
        </button>
        <button
          type="button"
          disabled={running || selected.size === 0}
          onClick={unselectAll}
          className="text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:hover:text-muted-foreground transition-colors"
        >
          Unselect all
        </button>
      </div>

      <ul className="flex flex-col gap-2">
        {AUTOMATIONS.map((a) => {
          const r = results?.[a.id];
          return (
            <li
              key={a.id}
              className={cn(
                "p-3 flex items-start gap-3",
                "rounded-os-item bg-os-well",
              )}
            >
              <Checkbox
                checked={selected.has(a.id)}
                disabled={!a.configured || running}
                onChange={() => toggle(a.id)}
                aria-label={a.label}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-foreground">{a.label}</span>
                  {!a.configured && (
                    <span className="text-[10px] uppercase tracking-wide text-muted-foreground border border-border rounded px-1.5 py-0.5">
                      Not configured
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">{a.description}</p>
                {a.id === "slack" && (
                  <div className="mt-2">
                    <label
                      htmlFor="finalize-slack-channel"
                      className="block text-[11px] font-medium text-foreground"
                    >
                      Channel name
                    </label>
                    <TextInput
                      size="sm"
                      id="finalize-slack-channel"
                      value={slackChannel}
                      disabled={running || savingFields}
                      onChange={(e) => setSlackChannel(e.target.value)}
                      placeholder="project-name"
                      className="mt-1"
                    />
                    <p className="text-[10px] text-muted-foreground mt-0.5">
                      Lowercase + hyphens. Shared with the project page. Save to sync; the
                      channel is get-or-created when this automation runs.
                    </p>
                    {slackWelcome && (
                      <div className="mt-2">
                        <p className="text-[11px] font-medium text-foreground">
                          A welcome was already posted
                        </p>
                        <Segmented<SlackWelcomeMode>
                          className="mt-1"
                          ariaLabel="Earlier welcome post"
                          value={effectiveWelcomeMode}
                          onChange={setWelcomeMode}
                          disabled={running}
                          options={[
                            { value: "edit", label: "Edit that post", disabled: !slackWelcome.editable },
                            { value: "new", label: "Post a new one" },
                          ]}
                        />
                        <p className="text-[10px] text-muted-foreground mt-0.5">
                          {slackWelcome.editable
                            ? "Editing updates the earlier post with the current team, so a fix doesn't add a second message."
                            : "The earlier post can't be edited, so finalizing posts a new one."}
                        </p>
                      </div>
                    )}
                  </div>
                )}
                {a.id === "github" && (
                  <div className="mt-2">
                    <label
                      htmlFor="finalize-github-slug"
                      className="block text-[11px] font-medium text-foreground"
                    >
                      Team slug
                    </label>
                    <TextInput
                      size="sm"
                      id="finalize-github-slug"
                      value={githubSlug}
                      disabled={running || savingFields}
                      onChange={(e) => setGithubSlug(e.target.value)}
                      placeholder="project-team"
                      className="mt-1"
                    />
                    <p className="text-[10px] text-muted-foreground mt-0.5">
                      Shared with the project page. Save to sync; the team is get-or-created
                      when this automation runs.
                    </p>
                  </div>
                )}
                {r && (
                  <p
                    className={`text-xs mt-1.5 ${
                      r.status === "ok"
                        ? "text-os-green"
                        : r.status === "error"
                          ? "text-destructive"
                          : "text-muted-foreground"
                    }`}
                  >
                    {r.status === "ok" ? "✓ " : r.status === "error" ? "✗ " : "– "}
                    {r.message}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {/* Save/Cancel persist the channel + slug fields (synced to the project
          details page) without running automations. Shown only when edited. */}
      <div className="flex items-center justify-between gap-2 mt-4">
        <div className="flex items-center gap-2 min-h-[1.75rem]">
          {fieldsDirty && (
            <>
              <button
                type="button"
                disabled={savingFields || running}
                onClick={saveFields}
                className={buttonClasses("primary", "sm")}
              >
                {savingFields ? "Saving…" : "Save fields"}
              </button>
              <button
                type="button"
                disabled={savingFields || running}
                onClick={cancelFields}
                className="px-3 py-1.5 text-sm font-medium rounded-md border border-border hover:bg-muted disabled:opacity-60 transition-colors"
              >
                Cancel
              </button>
            </>
          )}
          {savedNote && !fieldsDirty && (
            <span className="text-xs text-os-green">{savedNote}</span>
          )}
        </div>

        <div className="flex gap-2">
          <Button
            variant="primary"
            size="sm"
            disabled={running || savingFields || selected.size === 0}
            onClick={() => void handleFinalize([...selected])}
          >
            {running
              ? "Running…"
              : selected.size === AUTOMATIONS.filter((a) => a.configured).length
                ? "Finalize"
                : `Finalize (${selected.size})`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
