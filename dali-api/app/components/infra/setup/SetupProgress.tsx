import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { AlertTriangle, CheckCircle2, Circle, CircleSlash, Loader2 } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import {
  SETUP_STEP_KEYS,
  STEP_TITLES,
  type SetupResource,
  type SetupRunView,
  type SetupStepKey,
  type SetupStepState,
} from "~/lib/infra/setup/types";
import { formatAgo, formatDuration } from "./format";

const POLL_MS = 3000;
const ENDPOINT = "/api/infra/setup";

type Reply = { ok?: boolean; error?: string; run?: SetupRunView | null; results?: { name: string; ok: boolean; error?: string }[] };

export function stepTitle(key: SetupStepKey, s: SetupStepState): string {
  const t = STEP_TITLES[key];
  if (s.status === "done") return t.done;
  if (s.status === "failed") return s.message ? `${t.todo} is partly done` : `${t.todo} didn't finish`;
  return t.todo;
}

function stepDescription(s: SetupStepState): string {
  if (s.status === "not_started") return "Not started";
  if (s.status === "skipped") return s.message ?? "Skipped";
  return s.message ?? (s.status === "running" ? "Running" : "");
}

function StepIcon({ status }: { status: SetupStepState["status"] }) {
  const base = "h-[18px] w-[18px] shrink-0";
  if (status === "done") return <CheckCircle2 aria-hidden className={cn(base, "text-os-green")} />;
  if (status === "running") return <Loader2 aria-hidden className={cn(base, "animate-spin text-os-accent")} />;
  if (status === "failed") return <AlertTriangle aria-hidden className={cn(base, "text-os-amber")} />;
  if (status === "skipped") return <CircleSlash aria-hidden className={cn(base, "text-os-grey")} />;
  return <Circle aria-hidden className={cn(base, "text-os-grey")} />;
}

function heading(run: SetupRunView, doneCount: number): { title: string; subtitle: string } {
  const by = run.startedByName ? `Started by ${run.startedByName}` : "Started";
  if (run.status === "finished") {
    const took = run.finishedAt ? `, finished in ${formatDuration(new Date(run.finishedAt).getTime() - new Date(run.createdAt).getTime())}` : "";
    return { title: "Infrastructure is set up", subtitle: `${by}${took}.` };
  }
  if (run.status === "cancelled") return { title: "Setup was cancelled", subtitle: `Cancelled after step ${doneCount}.` };
  if (run.status === "failed") return { title: "Setup needs attention", subtitle: `${by}.` };
  return { title: "Setting up infrastructure", subtitle: by };
}

function ResourceList({ resources }: { resources: SetupResource[] }) {
  return (
    <ul className="mt-2 list-disc pl-5 text-sm">
      {resources.map((r) => (
        <li key={`${r.kind}:${r.id}`}>{r.name}</li>
      ))}
    </ul>
  );
}

export function SetupProgress({
  projectId,
  runId,
  initialRun,
  canManage = true,
  infrastructureHref,
  onViewInfrastructure,
  onChange,
}: {
  projectId?: string;
  runId?: string;
  initialRun?: SetupRunView | null;
  canManage?: boolean;
  infrastructureHref?: string;
  onViewInfrastructure?: () => void;
  onChange?: (run: SetupRunView | null) => void;
}) {
  const poll = useFetcher<Reply>();
  const act = useFetcher<Reply>();
  const dialog = useDialog();
  const toast = useToast();
  const { actionBtnPrimary } = useOsChrome();
  const [run, setRun] = useState<SetupRunView | null | undefined>(initialRun);
  const [now, setNow] = useState(() => Date.now());
  const seen = useRef<unknown>(null);

  const query = runId ? `runId=${encodeURIComponent(runId)}` : `projectId=${encodeURIComponent(projectId ?? "")}`;
  const url = `${ENDPOINT}?view=run&${query}`;

  useEffect(() => {
    if (initialRun === undefined && poll.state === "idle" && !poll.data) poll.load(url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const incoming = poll.state === "idle" ? poll.data : undefined;
    if (incoming && incoming !== seen.current && incoming.run !== undefined) {
      seen.current = incoming;
      setRun(incoming.run);
      onChange?.(incoming.run);
    }
  }, [poll.state, poll.data, onChange]);

  useEffect(() => {
    const incoming = act.state === "idle" ? act.data : undefined;
    if (!incoming || incoming === seen.current) return;
    seen.current = incoming;
    if (incoming.run !== undefined) {
      setRun(incoming.run);
      onChange?.(incoming.run);
    }
    if (incoming.error) toast.error(incoming.error);
    else if (incoming.results) {
      const failed = incoming.results.filter((r) => !r.ok);
      if (failed.length) toast.error(`${incoming.results.length - failed.length} of ${incoming.results.length} removed. ${failed.map((f) => `${f.name}: ${f.error}`).join(" ")}`);
      else toast.success("Removed what setup created.");
    }
  }, [act.state, act.data, onChange, toast]);

  const active = run?.status === "running";
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => {
      setNow(Date.now());
      if (poll.state === "idle") poll.load(url);
    }, POLL_MS);
    return () => clearInterval(id);
  }, [active, poll, url]);

  if (!run) return null;

  const send = (body: Record<string, unknown>) =>
    act.submit({ ...body, runId: run.id }, { method: "POST", action: ENDPOINT, encType: "application/json" });
  const busy = act.state !== "idle";

  const steps = SETUP_STEP_KEYS.map((key) => ({ key, state: run.steps[key] }));
  const total = steps.filter((s) => s.state.status !== "skipped").length;
  const doneCount = steps.filter((s) => s.state.status === "done").length;
  const { title, subtitle } = heading(run, doneCount);

  async function remove() {
    const resources = run!.resources;
    const name = (resources.find((r) => r.kind === "fly-app") ?? resources.find((r) => r.kind === "neon-project") ?? resources[0])!.name;
    const typed = await dialog.prompt({
      title: "Remove what setup created?",
      tone: "destructive",
      confirmLabel: "Remove",
      description: (
        <div>
          <p>These are deleted for good. Team access and the Vaultwarden group stay.</p>
          <ResourceList resources={resources} />
        </div>
      ),
      label: `Type "${name}" to confirm`,
      validate: (v) => (v.trim() === name ? null : "Names don't match"),
    });
    if (typed !== null) send({ intent: "remove" });
  }

  const canRemove = canManage && run.resources.length > 0 && run.status !== "running";

  return (
    <section aria-label="Infrastructure setup" className="flex flex-col gap-4 rounded-os-card bg-os-hover p-8">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-heading text-2xl font-medium text-foreground">{title}</h2>
          <p className="text-sm text-os-grey">{run.status === "running" ? `${subtitle} ${formatAgo(run.createdAt, now)}` : subtitle}</p>
        </div>
        <span className="shrink-0 pt-2 text-xs font-medium text-os-grey">
          {doneCount} of {total} done
        </span>
      </div>

      <ol className="overflow-hidden rounded-os-card bg-os-card">
        {steps.map(({ key, state }) => {
          const failed = state.status === "failed";
          const muted = state.status === "not_started" || state.status === "skipped";
          const took = state.status === "done" && state.startedAt && state.finishedAt
            ? formatDuration(new Date(state.finishedAt).getTime() - new Date(state.startedAt).getTime())
            : null;
          return (
            <li
              key={key}
              data-step={key}
              data-status={state.status}
              className={cn("flex items-center gap-3 border-b border-os-container px-5 py-3 last:border-b-0", failed && "bg-os-amber/10")}
            >
              <StepIcon status={state.status} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className={cn("text-sm font-medium", muted ? "text-os-grey" : "text-foreground")}>{stepTitle(key, state)}</span>
                <span className="text-xs text-os-grey">{stepDescription(state)}</span>
                {failed && state.error && <span className="mt-0.5 text-xs text-foreground">{state.error}</span>}
              </div>
              {state.link && (
                <a href={state.link.href} target="_blank" rel="noreferrer" className="shrink-0 text-xs font-medium text-os-accent">
                  {state.link.label}
                </a>
              )}
              {failed && canManage && (
                <div className="flex shrink-0 items-center gap-2">
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => send({ intent: "skip", step: key })}>
                    Skip
                  </Button>
                  <Button variant="secondary" size="sm" disabled={busy} onClick={() => send({ intent: "retry", step: key })}>
                    Retry
                  </Button>
                </div>
              )}
              {took && <span className="shrink-0 text-xs text-os-grey">{took}</span>}
            </li>
          );
        })}
      </ol>

      {run.flyInvite && run.steps.team.status !== "not_started" && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-os-grey">
          <span>Fly invites are sent from Fly.</span>
          {run.flyInvite.emails.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void navigator.clipboard?.writeText(run.flyInvite!.emails.join(", "));
                toast.success("Copied the team's email addresses.");
              }}
            >
              Copy emails
            </Button>
          )}
          <a href={run.flyInvite.membersUrl} target="_blank" rel="noreferrer" className="font-medium text-os-accent">
            Invite in Fly ↗
          </a>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3">
        {canManage && run.status === "running" && (
          <Button variant="ghost" size="sm" disabled={busy || run.cancelRequested} onClick={() => send({ intent: "cancel" })}>
            {run.cancelRequested ? "Stopping after this step" : "Cancel setup"}
          </Button>
        )}
        {canRemove && (
          <Button variant="ghost" size="sm" className="text-destructive" disabled={busy} onClick={remove}>
            Remove what setup created
          </Button>
        )}
        {canManage && run.status === "cancelled" && (
          <button type="button" disabled={busy} className={cn(actionBtnPrimary, "disabled:opacity-50")} onClick={() => send({ intent: "resume" })}>
            Resume setup
          </button>
        )}
        {run.status === "finished" &&
          (infrastructureHref ? (
            <a href={infrastructureHref} className={actionBtnPrimary}>
              View infrastructure
            </a>
          ) : (
            <button type="button" className={actionBtnPrimary} onClick={onViewInfrastructure}>
              View infrastructure
            </button>
          ))}
      </div>
    </section>
  );
}
