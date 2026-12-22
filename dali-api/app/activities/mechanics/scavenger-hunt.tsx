// Scavenger-hunt mechanic — client half (specs/archive/activities.md §8): the Surface
// (submit + progress + leaderboard, shown in the shell's activity modal) and
// the admin config editor (the code list). Codes are submitted from the modal,
// which is reachable from any page. Codes tied to a spot show on the page
// through <HuntSpot>.
// Client-safe; no server imports.

import { useEffect, useState, type ReactNode } from "react";
import { useFetcher } from "react-router";
import { CheckCircle2, Circle, ExternalLink, Lightbulb, Lock, Plus, Sparkles, Trash2, Trophy, Users } from "lucide-react";
import { Select } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
import { buttonClasses } from "~/components/ui/Button";
import { TextInput } from "~/components/ui/TextInput";
import { DEFAULT_HINT_POLICY } from "~/lib/activities";
import type {
  HuntCode,
  HuntConfig,
  HuntHintMode,
  HuntHintPolicy,
  HuntLeaderboard,
} from "~/lib/activities";
import type { AdminEditorProps, MechanicClient, SurfaceProps } from "./registry";
import { HUNT_SPOTS, huntSpotTarget, parseTargetId, type HuntSpotKey } from "../hunt-spots";

const NO_SPOT = "none";
const SPOT_OPTIONS = [
  { value: NO_SPOT, label: "Not on the site (clue doc, in person)" },
  ...HUNT_SPOTS.map((s) => ({
    value: s.key,
    label: s.kind === "task" ? s.label : `${s.label} (hidden)`,
  })),
];

type HuntClue = {
  id: string;
  label: string; // never the code value itself
  description: string; // the clue itself, always shown
  found: boolean; // this member (or, in team mode, their team) has entered it
  foundByUserId: string | null; // team mode: the partner who entered it
  hint: string | null; // present when the policy allows showing it now
  cost: number | null; // points mode: cost to reveal (not yet revealed)
  unlocksAt: number | null; // delay mode: epoch ms until it unlocks
};

type HuntProgress = {
  total: number;
  found: number;
  complete: boolean;
  foundCodeIds: string[];
  instructionsUrl: string | null;
  hintMode: HuntHintMode;
  clues: HuntClue[];
  team: { name: string; memberIds: string[] } | null;
  teamless: boolean; // team activity, member not paired up yet
};

// One competitor: a member (individual scoring) or a team (team scoring).
type HuntResultRow = {
  id: string;
  userId: string | null;
  teamName: string | null;
  memberIds: string[];
  points: number;
  found: number;
  lastAt: number;
};
type HuntResults = {
  visibility: HuntLeaderboard;
  total: number;
  mode: "individual" | "team";
  rows: HuntResultRow[];
} | null;

// ─── Surface: the hunt's submit + progress + leaderboard (in the modal) ──────

function Surface({
  active,
  progress,
  results,
  currentUserId,
  nameByUserId,
  submitAction,
  onChanged,
  initialCode,
  unlocks,
}: SurfaceProps) {
  const p = progress as HuntProgress;
  const board = results as HuntResults;
  const fetcher = useFetcher<{ ok?: boolean; message?: string }>();
  const [code, setCode] = useState(initialCode ?? "");
  const busy = fetcher.state !== "idle";

  // On a successful find, clear the field and tell the modal to reload so the
  // progress bar + leaderboard reflect the new event.
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) {
      setCode("");
      onChanged?.();
    }
  }, [fetcher.state, fetcher.data, onChanged]);

  const pct = p.total > 0 ? Math.round((p.found / p.total) * 100) : 0;

  return (
    <div className="flex flex-col gap-5">
      {/* Submit a code */}
      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="mb-1 text-sm font-semibold text-foreground">Enter a code</h2>
        <p className="mb-3 text-xs text-muted-foreground">
          Found a code out in the wild? Drop it in.
        </p>
        <fetcher.Form method="post" action={submitAction} className="flex gap-2">
          <TextInput
            name="code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="e.g. MARLIN"
            autoComplete="off"
            disabled={!active}
            className="flex-1"
          />
          <button
            type="submit"
            disabled={busy || !code.trim() || !active}
            className={buttonClasses("primary", "md")}
          >
            {busy ? "Checking…" : "Submit"}
          </button>
        </fetcher.Form>
        {fetcher.data?.message &&
          (fetcher.data.ok ? (
            <p className="mt-3 flex items-center gap-2 rounded-lg border border-os-green/30 bg-os-green/10 px-3 py-2 text-sm text-os-green">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {fetcher.data.message}
            </p>
          ) : (
            <p className="mt-2 text-sm text-destructive">{fetcher.data.message}</p>
          ))}
      </section>

      {/* Progress */}
      <section className="rounded-xl border border-border bg-card p-5">
        {p.team && (
          <p className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-border bg-background px-3 py-2 text-xs text-muted-foreground">
            <Users className="h-3.5 w-3.5 shrink-0 text-accent-coral" />
            <span>
              You're hunting with{" "}
              <span className="font-medium text-foreground">{p.team.name}</span>
            </span>
            <span className="text-muted-foreground">
              ·{" "}
              {p.team.memberIds
                .filter((id) => id !== currentUserId)
                .map((id) => nameByUserId[id] ?? "a teammate")
                .join(", ") || "just you, for now"}
            </span>
          </p>
        )}
        {p.teamless && (
          <p className="mb-3 rounded-lg border border-border bg-background px-3 py-2 text-xs text-muted-foreground">
            This hunt is scored by team and you're not on one yet — ask Core to
            pair you up. Codes you enter now still count once you are.
          </p>
        )}
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-foreground">
            {p.team ? "Your team's progress" : "Your progress"}
          </h2>
          {p.complete ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-accent-coral/10 px-2.5 py-1 text-xs font-medium text-accent-coral">
              <CheckCircle2 className="h-3.5 w-3.5" /> All found!
            </span>
          ) : (
            <span className="text-sm text-muted-foreground">
              {p.found} of {p.total} found
            </span>
          )}
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-accent-coral transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
        <ClueList
          clues={p.clues}
          unlocks={unlocks ?? {}}
          onUse={setCode}
          nameByUserId={nameByUserId}
          submitAction={submitAction}
          onChanged={onChanged}
          active={active}
        />
        {p.instructionsUrl && (
          <a
            href={p.instructionsUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex items-center gap-1.5 text-sm text-accent-coral hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open the instructions
          </a>
        )}
      </section>

      {/* Leaderboard */}
      {board && board.rows.length > 0 && (
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
            <Trophy className="h-4 w-4 text-accent-coral" />{" "}
            {board.mode === "team" ? "Team leaderboard" : "Leaderboard"}
          </h2>
          <ol className="flex flex-col divide-y divide-border">
            {board.rows.map((r, i) => {
              const isMe = r.memberIds.includes(currentUserId);
              const roster =
                r.teamName === null
                  ? null
                  : r.memberIds.map((id) => nameByUserId[id] ?? "Member").join(", ");
              return (
                <li
                  key={r.id}
                  className={cn(
                    "flex items-start justify-between gap-3 py-2 text-sm",
                    isMe && "font-semibold text-accent-coral",
                  )}
                >
                  <span className="flex min-w-0 items-start gap-3">
                    <span className="w-5 shrink-0 text-right tabular-nums text-muted-foreground">
                      {i + 1}
                    </span>
                    <span className="min-w-0">
                      <span className="block break-words">
                        {r.teamName ?? nameByUserId[r.userId ?? ""] ?? "Member"}
                        {isMe ? " (you)" : ""}
                      </span>
                      {roster && (
                        <span className="block break-words text-xs font-normal text-muted-foreground">
                          {roster}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {r.found}/{board.total} · {r.points} pts
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
}

// ─── Clue checklist: every clue, struck through once its code is entered ─────
// Shows labels and (per the hint policy) hints — never the code values, which
// members have to find out in the world.

function formatUnlock(ms: number): string {
  return new Date(ms).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function ClueList({
  clues,
  unlocks,
  onUse,
  nameByUserId,
  submitAction,
  onChanged,
  active,
}: {
  clues: HuntClue[];
  unlocks: Record<string, string>;
  onUse: (code: string) => void;
  nameByUserId: Record<string, string>;
  submitAction: string;
  onChanged?: () => void;
  active: boolean;
}) {
  if (!clues.length) return null;
  return (
    <ul className="mt-4 flex flex-col divide-y divide-border border-t border-border">
      {clues.map((c) => (
        <ClueRow
          key={c.id}
          clue={c}
          unlocked={unlocks[c.id] ?? null}
          onUse={onUse}
          nameByUserId={nameByUserId}
          submitAction={submitAction}
          onChanged={onChanged}
          active={active}
        />
      ))}
    </ul>
  );
}

function ClueRow({
  clue,
  unlocked,
  onUse,
  nameByUserId,
  submitAction,
  onChanged,
  active,
}: {
  clue: HuntClue;
  unlocked: string | null;
  onUse: (code: string) => void;
  nameByUserId: Record<string, string>;
  submitAction: string;
  onChanged?: () => void;
  active: boolean;
}) {
  const fetcher = useFetcher<{ ok?: boolean; message?: string; data?: { hint?: string } }>();
  const [open, setOpen] = useState(false);
  const busy = fetcher.state !== "idle";

  // Available when the policy already permits it (free / delay-unlocked /
  // previously revealed) or when this reveal just succeeded.
  const text = clue.hint ?? (fetcher.data?.ok ? fetcher.data.data?.hint ?? null : null);

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) {
      setOpen(true);
      onChanged?.();
    }
  }, [fetcher.state, fetcher.data, onChanged]);

  return (
    <li className="py-2 text-sm">
      <div className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 items-start gap-2">
          {clue.found ? (
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-coral" />
          ) : (
            <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          )}
          <span
            className={cn(
              "min-w-0 break-words font-medium text-foreground",
              clue.found && "text-muted-foreground line-through",
            )}
          >
            {clue.label}
            {clue.description && !clue.found && (
              <span className="mt-0.5 block font-normal text-muted-foreground">{clue.description}</span>
            )}
          </span>
        </span>
        {clue.found ? (
          clue.foundByUserId ? (
            <span className="shrink-0 text-xs text-muted-foreground">
              found by {nameByUserId[clue.foundByUserId] ?? "a teammate"}
            </span>
          ) : null
        ) : unlocked ? (
          <button
            type="button"
            onClick={() => onUse(unlocked)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-os-accent/10 px-2 py-0.5 text-xs font-medium text-os-accent hover:bg-os-accent/20"
          >
            <Sparkles className="h-3 w-3" aria-hidden /> Code unlocked
          </button>
        ) : text ? (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="shrink-0 text-xs font-medium text-accent-coral hover:underline"
          >
            {open ? "Hide hint" : "Show hint"}
          </button>
        ) : clue.unlocksAt != null ? (
          <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
            <Lock className="h-3 w-3" /> Unlocks {formatUnlock(clue.unlocksAt)}
          </span>
        ) : clue.cost != null ? (
          <fetcher.Form method="post" action={submitAction} className="shrink-0">
            <input type="hidden" name="reveal" value={clue.id} />
            <button
              type="submit"
              disabled={busy || !active}
              className="text-xs font-medium text-accent-coral hover:underline disabled:opacity-50"
            >
              {busy ? "Revealing…" : clue.cost > 0 ? `Reveal hint (−${clue.cost} pts)` : "Reveal hint"}
            </button>
          </fetcher.Form>
        ) : null}
      </div>
      {!clue.found && open && text && (
        <p className="mt-1 ml-5 flex items-start gap-1.5 text-muted-foreground">
          <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-coral" />
          {text}
        </p>
      )}
      {fetcher.data && !fetcher.data.ok && fetcher.data.message && (
        <p className="mt-1 text-xs text-destructive">{fetcher.data.message}</p>
      )}
    </li>
  );
}

// ─── Admin editor: the code list + leaderboard/instructions/hint settings ────

function coerceConfig(value: unknown): HuntConfig {
  const v = (value ?? {}) as Partial<HuntConfig>;
  return {
    codes: Array.isArray(v.codes) ? v.codes : [],
    leaderboard: v.leaderboard ?? "public",
    instructionsUrl: v.instructionsUrl ?? "",
    hintPolicy: { ...DEFAULT_HINT_POLICY, ...(v.hintPolicy ?? {}) },
  };
}

function AdminEditor({ value, onChange }: AdminEditorProps) {
  const cfg = coerceConfig(value);
  const policy = cfg.hintPolicy ?? DEFAULT_HINT_POLICY;

  const update = (patch: Partial<HuntConfig>) => onChange({ ...cfg, ...patch });
  const updatePolicy = (patch: Partial<HuntHintPolicy>) =>
    update({ hintPolicy: { ...policy, ...patch } });
  const updateCode = (i: number, patch: Partial<HuntCode>) => {
    const codes = cfg.codes.map((c, idx) => (idx === i ? { ...c, ...patch } : c));
    update({ codes });
  };
  const addCode = () =>
    update({
      codes: [
        ...cfg.codes,
        { id: crypto.randomUUID(), value: "", label: "", points: 1, hint: "", description: "" },
      ],
    });
  const removeCode = (i: number) =>
    update({ codes: cfg.codes.filter((_, idx) => idx !== i) });

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-foreground">Leaderboard</span>
          <Select<HuntLeaderboard>
            value={cfg.leaderboard}
            onChange={(leaderboard) => update({ leaderboard })}
            options={[
              { value: "public", label: "Public — everyone sees it" },
              { value: "core", label: "Core only" },
              { value: "off", label: "Off" },
            ]}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-foreground">Instructions doc URL</span>
          <TextInput
            value={cfg.instructionsUrl ?? ""}
            onChange={(e) => update({ instructionsUrl: e.target.value })}
            placeholder="https://docs.google.com/…"
          />
          <span className="text-xs text-muted-foreground">
            Full link to the Drive clue doc. Members open it from the hunt (the
            “Open the instructions” link). Optional.
          </span>
        </label>
      </div>

      {/* Hint policy — configurable per activity */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4">
        <div className="flex items-center gap-2">
          <Lightbulb className="h-4 w-4 text-accent-coral" />
          <h3 className="text-sm font-semibold text-foreground">Hints</h3>
        </div>
        <p className="text-xs text-muted-foreground">
          Add an optional hint to any code below. This controls how members may
          reveal them.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-foreground">Reveal</span>
            <Select<HuntHintMode>
              value={policy.mode}
              onChange={(mode) => updatePolicy({ mode })}
              options={[
                { value: "free", label: "Free — reveal anytime" },
                { value: "points", label: "Costs points" },
                { value: "delay", label: "Unlock after a delay" },
              ]}
            />
          </label>
          {policy.mode === "points" && (
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-foreground">Points per hint</span>
              <TextInput
                type="number"
                min={0}
                value={policy.penalty}
                onChange={(e) => updatePolicy({ penalty: Number(e.target.value) || 0 })}
              />
            </label>
          )}
          {policy.mode === "delay" && (
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-foreground">Unlock after (minutes)</span>
              <TextInput
                type="number"
                min={0}
                value={policy.delayMinutes}
                onChange={(e) => updatePolicy({ delayMinutes: Number(e.target.value) || 0 })}
              />
              <span className="text-xs text-muted-foreground">
                Minutes after the activity’s start time.
              </span>
            </label>
          )}
        </div>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground">
            Codes ({cfg.codes.length})
          </h3>
          <button type="button" onClick={addCode} className={buttonClasses("secondary", "sm")}>
            <Plus className="h-3.5 w-3.5" /> Add code
          </button>
        </div>
        {cfg.codes.length === 0 ? (
          <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
            No codes yet. Add one for each thing to find.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {cfg.codes.map((c, i) => (
              <div
                key={c.id}
                className="flex flex-col gap-2 rounded-md border border-border bg-background p-2"
              >
                <div className="grid grid-cols-[1fr_1fr_4rem_auto] items-end gap-2">
                  <Field label="Code">
                    <TextInput
                      size="sm"
                      value={c.value}
                      onChange={(e) => updateCode(i, { value: e.target.value })}
                      placeholder="MARLIN"
                    />
                  </Field>
                  <Field label="Label">
                    <TextInput
                      size="sm"
                      value={c.label}
                      onChange={(e) => updateCode(i, { label: e.target.value })}
                      placeholder="Gallery"
                    />
                  </Field>
                  <Field label="Points">
                    <TextInput
                      size="sm"
                      type="number"
                      min={0}
                      value={c.points}
                      onChange={(e) => updateCode(i, { points: Number(e.target.value) || 0 })}
                    />
                  </Field>
                  <button
                    type="button"
                    onClick={() => removeCode(i)}
                    aria-label="Remove code"
                    className={buttonClasses("ghost", "sm")}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <Field label="Shows on">
                  <Select<string>
                    value={c.spot ?? NO_SPOT}
                    onChange={(v) => {
                      const spot = v === NO_SPOT ? undefined : (v as HuntSpotKey);
                      updateCode(i, {
                        spot,
                        targetId: spot && huntSpotTarget(spot) ? c.targetId : undefined,
                      });
                    }}
                    options={SPOT_OPTIONS}
                  />
                </Field>
                {c.spot && huntSpotTarget(c.spot) && (
                  <Field label="Meeting">
                    <TextInput
                      size="sm"
                      value={c.targetId ?? ""}
                      onChange={(e) => updateCode(i, { targetId: parseTargetId(e.target.value) || undefined })}
                      placeholder="Paste the meeting link or id"
                    />
                    <span className="text-xs normal-case tracking-normal text-muted-foreground">
                      {huntSpotTarget(c.spot)} Leave empty to count any check-in during the hunt.
                    </span>
                  </Field>
                )}
                <Field label="Clue members see">
                  <TextInput
                    size="sm"
                    value={c.description ?? ""}
                    onChange={(e) => updateCode(i, { description: e.target.value })}
                    placeholder="e.g. Every picture deserves a reaction."
                  />
                </Field>
                <Field label="Hint (optional)">
                  <TextInput
                    size="sm"
                    value={c.hint ?? ""}
                    onChange={(e) => updateCode(i, { hint: e.target.value })}
                    placeholder="Where should they look? e.g. “Check a project’s Overview tab.”"
                  />
                </Field>
              </div>
            ))}
          </div>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          Members enter codes from the activity modal on any page. A code with a
          spot also shows on that page: hidden spots always, task spots once the
          member has done the task. They see the{" "}
          <strong>Label</strong> (never the code) in their clue checklist, struck
          through once they’ve entered it.
        </p>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      {children}
    </label>
  );
}

export const scavengerHuntClient: MechanicClient = {
  kind: "scavenger_hunt",
  Surface,
  AdminEditor,
  defaultConfig: (): HuntConfig => ({
    codes: [],
    leaderboard: "public",
    hintPolicy: DEFAULT_HINT_POLICY,
  }),
  bannerCta: "Find the codes →",
};
