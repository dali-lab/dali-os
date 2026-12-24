// Admin → Onboarding → editor: the Scoring & teams panel (specs/archive/activities.md
// §4). Picks whether an activity scores per member or per team, and for a team
// activity builds the teams: auto-assign the audience into teams of N, or pair
// people up by hand with the member search.
//
// All of it is client state, serialized into the editor's one <Form> (the same
// shape audienceRoles and the mechanic config already use); the server
// reconciles it in saveActivityTeams. Nothing here writes on its own, so an
// abandoned edit is just a page the operator never saved.

import { buttonClasses } from "~/components/ui/Button";
import { useMemo } from "react";
import { Shuffle, Trash2, UserPlus, Users, X } from "lucide-react";
import { Select, Tooltip } from "~/components/ui/floating";
import { PersonPicker } from "~/components/ui/PersonPicker";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { useDialog } from "~/components/ui/dialog";
import { TextInput } from "~/components/ui/TextInput";
import {
  autoAssignTeams,
  clampTeamSize,
  defaultTeamName,
  removeFromTeams,
  shuffled,
  MAX_TEAM_SIZE,
  MIN_TEAM_SIZE,
  type ActivityScoring,
  type ActivityTeamView,
  type RosterMember,
} from "~/lib/activities";

// Teams the editor invents locally carry a `new:` id so saveActivityTeams can
// tell them from rows that already exist (whose ids it must preserve).
const newTeamId = () => `new:${crypto.randomUUID()}`;

export function ActivityTeamsEditor({
  scoring,
  onScoringChange,
  teamSize,
  onTeamSizeChange,
  teams,
  onTeamsChange,
  roster,
  nameByUserId,
}: {
  scoring: ActivityScoring;
  onScoringChange: (v: ActivityScoring) => void;
  teamSize: number;
  onTeamSizeChange: (v: number) => void;
  teams: ActivityTeamView[];
  onTeamsChange: (v: ActivityTeamView[]) => void;
  /** The audience: who auto-assign draws from and the search offers. */
  roster: RosterMember[];
  /** Names for everyone the panel can render — the roster plus anyone already
   *  on a team who has since dropped out of the audience. */
  nameByUserId: Record<string, string>;
}) {
  const dialog = useDialog();
  const { panel, sectionShell, sectionTitle, bodyText, fieldLabel, formTrigger, formClass, actionBtn, iconBtn } =
    useOsChrome();

  const assigned = useMemo(
    () => new Set(teams.flatMap((t) => t.memberIds)),
    [teams],
  );
  const unassigned = roster.filter((m) => !assigned.has(m.id));

  // The search offers only people who are free — someone already paired up has
  // to be taken off their team first, which keeps "who is on two teams?" from
  // ever being a question.
  const addPeople = unassigned.map((m) => ({ id: m.id, name: m.name }));

  const addMember = (teamIndex: number, userId: string) => {
    const cleared = removeFromTeams(teams, userId);
    onTeamsChange(
      cleared.map((t, i) =>
        i === teamIndex ? { ...t, memberIds: [...t.memberIds, userId] } : t,
      ),
    );
  };

  const autoAssign = () => {
    // Shuffle so pairings aren't just the roster's alphabetical order.
    onTeamsChange(
      autoAssignTeams({
        roster: shuffled(roster.map((m) => m.id)),
        teams,
        teamSize,
        newTeamId,
      }),
    );
  };

  const clearTeams = async () => {
    const ok = await dialog.confirm({
      title: "Clear every team?",
      description:
        "All pairings are removed. Codes members already found are kept. They stop counting toward a team until you pair people up again.",
      confirmLabel: "Clear teams",
      tone: "destructive",
    });
    if (ok) onTeamsChange([]);
  };

  return (
    <section className={sectionShell} aria-labelledby="scoring-title">
      <div>
        <h2 id="scoring-title" className={sectionTitle}>
          Scoring
        </h2>
        <p className={cn(bodyText, "mt-1")}>
          Who competes: each member on their own, or teams sharing one score.
        </p>
      </div>

      <div className={cn(panel, "flex flex-col gap-5 p-6")}>
      <div className={cn(formClass, "grid gap-4 sm:grid-cols-2")}>
        <label className={fieldLabel}>
          Competitors
          <Select<ActivityScoring>
            buttonClassName={formTrigger}
            value={scoring}
            onChange={onScoringChange}
            ariaLabel="Scoring"
            options={[
              {
                value: "Individual",
                label: "Individuals",
                description: "Everyone plays for themselves; the leaderboard ranks members.",
              },
              {
                value: "Team",
                label: "Teams",
                description: "Points are pooled per team; the leaderboard ranks teams.",
              },
            ]}
          />
        </label>
        {scoring === "Team" && (
          <label className={fieldLabel}>
            People per team
            <TextInput
              type="number"
              min={MIN_TEAM_SIZE}
              max={MAX_TEAM_SIZE}
              value={teamSize}
              onChange={(e) => onTeamSizeChange(clampTeamSize(Number(e.target.value)))}
            />
            <span className="text-xs text-os-muted">
              Used when auto-assigning. {MIN_TEAM_SIZE} pairs people up.
            </span>
          </label>
        )}
      </div>

      {scoring === "Team" && (
        <div className="flex flex-col gap-3 border-t border-os-container pt-5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="mr-auto text-sm font-semibold text-foreground">
              Teams <span className="font-normal text-os-muted">{teams.length}</span>
            </h3>
            <Tooltip
              content={
                unassigned.length === 0 ? "Everyone in the audience is already on a team." : null
              }
            >
              <span tabIndex={unassigned.length === 0 ? 0 : -1} className="inline-flex">
                <button
                  type="button"
                  onClick={autoAssign}
                  disabled={unassigned.length === 0}
                  className={cn(buttonClasses("secondary"), "disabled:pointer-events-none disabled:opacity-50")}
                >
                  <Shuffle className="h-4 w-4" /> Auto-assign ({unassigned.length})
                </button>
              </span>
            </Tooltip>
            <button
              type="button"
              onClick={() =>
                onTeamsChange([
                  ...teams,
                  { id: newTeamId(), name: defaultTeamName(teams.length), memberIds: [] },
                ])
              }
              className={buttonClasses("secondary")}
            >
              <UserPlus className="h-4 w-4" /> New team
            </button>
            {teams.length > 0 && (
              <button type="button" onClick={clearTeams} className={buttonClasses("secondary")}>
                Clear all
              </button>
            )}
          </div>

          {roster.length === 0 && (
            <p className="rounded-os-item border border-dashed border-os-container px-4 py-5 text-center text-sm text-os-muted">
              No one is in this activity's audience yet. Set the audience (a group,
              a role, or everyone) and the people in it show up here to pair up.
            </p>
          )}

          {teams.length === 0 ? (
            roster.length > 0 && (
              <p className="rounded-os-item border border-dashed border-os-container px-4 py-5 text-center text-sm text-os-muted">
                No teams yet. Auto-assign pairs up all {roster.length} of them, or
                add a team and pick people by hand.
              </p>
            )
          ) : (
            <div className="flex flex-col gap-2">
              {teams.map((team, i) => (
                <div
                  key={team.id}
                  className="flex flex-col gap-2.5 rounded-os-item border border-os-container p-3"
                >
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 shrink-0 text-os-muted" />
                    <TextInput
                      size="sm"
                      value={team.name}
                      onChange={(e) =>
                        onTeamsChange(
                          teams.map((t, idx) =>
                            idx === i ? { ...t, name: e.target.value } : t,
                          ),
                        )
                      }
                      aria-label={`Team ${i + 1} name`}
                      className="flex-1 font-medium"
                    />
                    <span
                      className={cn(
                        "shrink-0 text-xs tabular-nums",
                        team.memberIds.length > teamSize ? "text-os-amber" : "text-os-muted",
                      )}
                    >
                      {team.memberIds.length}/{teamSize}
                    </span>
                    <Tooltip content="Remove team">
                      <button
                        type="button"
                        onClick={() => onTeamsChange(teams.filter((_, idx) => idx !== i))}
                        aria-label={`Remove ${team.name || `team ${i + 1}`}`}
                        className={cn(iconBtn, "hover:text-destructive")}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </Tooltip>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {team.memberIds.map((id) => (
                      <span
                        key={id}
                        className="inline-flex items-center gap-1 rounded-full border border-os-container py-1 pl-3 pr-1 text-sm text-foreground"
                      >
                        {nameByUserId[id] ?? "Former member"}
                        <button
                          type="button"
                          onClick={() => onTeamsChange(removeFromTeams(teams, id))}
                          aria-label={`Remove ${nameByUserId[id] ?? "member"} from ${team.name}`}
                          className="rounded-full p-0.5 text-os-muted transition-colors hover:bg-os-container hover:text-foreground"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    ))}
                    <PersonPicker
                      value={null}
                      people={addPeople}
                      onChange={(userId) => userId && addMember(i, userId)}
                      ariaLabel={`Add a member to ${team.name || `team ${i + 1}`}`}
                      placeholder="Search people…"
                      noMatchesLabel={addPeople.length === 0 ? "Everyone is assigned" : "No matches"}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {unassigned.length > 0 && teams.length > 0 && (
            <p className="text-sm text-os-grey">
              <span className="font-medium text-foreground">
                Not on a team ({unassigned.length}):
              </span>{" "}
              {unassigned.map((m) => m.name).join(", ")}. They can still enter
              codes, and their finds start counting the moment they join a team.
            </p>
          )}
        </div>
      )}
      </div>
    </section>
  );
}
