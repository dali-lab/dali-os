import { useMemo, useState } from "react";
import { useRevalidator } from "react-router";
import { ListFilter, Send, SlidersHorizontal } from "lucide-react";
import { PageRowControls } from "~/components/os-page";
import { useOsChrome } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { Checkbox } from "~/components/ui/Checkbox";
import { EmptyState } from "~/components/ui/EmptyState";
import { Pill, type PillTone } from "~/components/ui/Pill";
import { SortableTh } from "~/components/ui/SortableTh";
import { Select } from "~/components/ui/floating";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { cn } from "~/lib/cn";
import { BarButton, BulkBarShell } from "~/projects/progress/list/bulk-bar-parts";
import { AddAlumDialog } from "./outreach/AddAlumDialog";
import { useOutreachOptional } from "./outreach/outreach-context";
import { SendInvitesDialog } from "./SendInvitesDialog";
import { RosterDisplay } from "./RosterDisplay";
import { ROSTER_STAGES, ROSTER_STAGE_LABELS, rosterNoMatchTitle, stageCounts, type RosterStage } from "~/alumni/lib/roster-stage";
import {
  DEFAULT_ROSTER_SORT,
  ROSTER_COLUMNS,
  ROSTER_COLUMN_LABELS,
  classYearOptions,
  copyableEmails,
  filterRosterRows,
  nextRosterSort,
  parseClassYear,
  parseRosterStage,
  planSelection,
  sortRosterRows,
  type RosterColumn,
  type RosterRow,
  type RosterSort,
} from "~/alumni/lib/roster-rows";
import { plural, postRosterAction, type NewLinksResponse } from "~/alumni/lib/roster-client";

const STAGE_DOTS: Record<RosterStage, PillTone> = {
  notInvited: "neutral",
  invited: "accent",
  linkExpired: "warning",
  signedIn: "accent",
  onboarded: "success",
};

const TH = "px-4 py-2.5 text-left text-xs font-medium text-muted-foreground";
const TD = "px-4 py-2.5 align-middle";

const DATE: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" };
const fmt = (iso: string) => new Date(iso).toLocaleDateString("en-US", DATE);

function inviteCell(r: RosterRow): string {
  if (!r.inviteSentAt) return "Not sent";
  const when = r.inviteUsedAt ? `Used ${fmt(r.inviteUsedAt)}` : r.stage === "linkExpired" && r.inviteExpiresAt ? `Expired ${fmt(r.inviteExpiresAt)}` : `Sent ${fmt(r.inviteSentAt)}`;
  return r.batch ? `${r.batch} · ${when}` : when;
}

export function RosterTab({ rows }: { rows: RosterRow[] }) {
  const os = useOsChrome();
  const toast = useToast();
  const dialog = useDialog();
  const revalidator = useRevalidator();
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 200 });
  const [stageParam, setStageParam] = useSearchParamState("stage");
  const [yearParam, setYearParam] = useSearchParamState("year");
  const [sort, setSort] = useState<RosterSort>(DEFAULT_ROSTER_SORT);
  const [columns, setColumns] = useState<Record<RosterColumn, boolean>>({ stage: true, contact: true, invite: true, lastSignIn: true });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [inviting, setInviting] = useState<string[] | null>(null);
  const outreach = useOutreachOptional();
  const [adding, setAdding] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  const stage = parseRosterStage(stageParam);
  const classYear = parseClassYear(yearParam);
  const counts = useMemo(() => stageCounts(rows.map((r) => r.stage)), [rows]);
  const years = useMemo(() => classYearOptions(rows), [rows]);
  const shown = useMemo(
    () => sortRosterRows(filterRosterRows(rows, { stage, classYear, query }), sort),
    [rows, stage, classYear, query, sort],
  );
  const selectedRows = useMemo(() => shown.filter((r) => selected.has(r.id)), [shown, selected]);
  const plan = useMemo(() => planSelection(selectedRows), [selectedRows]);
  const shownPlan = useMemo(() => planSelection(shown), [shown]);
  const visibleColumns = ROSTER_COLUMNS.filter((c) => columns[c]);
  const allSelected = shown.length > 0 && selectedRows.length === shown.length;

  const clear = () => setSelected(new Set());
  const refresh = () => revalidator.revalidate();

  async function sendNewLinks() {
    setBusy(true);
    try {
      const res = await postRosterAction<NewLinksResponse>({ intent: "newLinks", userIds: plan.newLink });
      const held = res.cooldown + res.notEligible;
      toast.success(`Sent ${plural(res.queued, "new link", "new links")}.${held > 0 ? ` ${held} skipped.` : ""}`);
      clear();
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not send the links.");
    } finally {
      setBusy(false);
    }
  }

  async function setBatch() {
    const batch = await dialog.prompt({
      title: "Set batch",
      description: "Renames the batch on the latest invite of each selected alum who has one.",
      label: "Batch name",
      confirmLabel: "Set batch",
      validate: (v) => (v.trim() && v.trim().length <= 80 ? null : "Enter a name up to 80 characters"),
    });
    if (batch === null) return;
    setBusy(true);
    try {
      const res = await postRosterAction<{ updated: number }>({ intent: "setBatch", userIds: selectedRows.map((r) => r.id), batch: batch.trim() });
      toast.success(`Updated ${plural(res.updated, "invite", "invites")}.`);
      clear();
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not set the batch.");
    } finally {
      setBusy(false);
    }
  }

  async function copyEmails() {
    const emails = copyableEmails(selectedRows);
    try {
      await navigator.clipboard.writeText(emails.join(", "));
      toast.success(`Copied ${plural(emails.length, "address", "addresses")}.`);
    } catch {
      toast.error("Could not copy the addresses.");
    }
  }

  const controls = [
    { kind: "search" as const, key: "search", label: "Search alumni", value: query, onChange: setQuery },
    {
      kind: "custom" as const,
      key: "year",
      label: "Class year",
      icon: ListFilter,
      render: () => (
        <Select<string>
          ariaLabel="Class year"
          value={classYear === null ? "" : String(classYear)}
          onChange={(v) => setYearParam(v)}
          options={[{ value: "", label: "All class years" }, ...years.map((y) => ({ value: String(y), label: String(y) }))]}
        />
      ),
    },
    {
      kind: "custom" as const,
      key: "display",
      label: "Display",
      icon: SlidersHorizontal,
      render: () => <RosterDisplay columns={columns} onChange={setColumns} />,
    },
    {
      key: "send",
      label: "Send invites",
      icon: Send,
      primary: true,
      disabled: shownPlan.invite.length === 0,
      onClick: () => setInviting(shownPlan.invite),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageRowControls controls={controls} />

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by stage">
          {ROSTER_STAGES.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={stage === s}
              onClick={() => setStageParam(stage === s ? "" : s)}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition-colors",
                stage === s ? "border-os-accent bg-os-accent/15 text-foreground" : "border-os-container text-os-grey hover:border-os-container-hi hover:text-foreground",
              )}
            >
              {ROSTER_STAGE_LABELS[s]}
              <span className="font-semibold tabular-nums text-foreground">{counts[s]}</span>
            </button>
          ))}
        </div>
        <div className="flex h-1 w-full overflow-hidden rounded-full bg-os-container" aria-hidden>
          {ROSTER_STAGES.map((s) => (
            <span key={s} data-stage={s} className="h-full bg-os-accent first:rounded-l-full last:rounded-r-full" style={{ width: `${rows.length ? (counts[s] / rows.length) * 100 : 0}%`, opacity: 0.35 + ROSTER_STAGES.indexOf(s) * 0.16 }} />
          ))}
        </div>
      </div>

      <div className={cn("relative overflow-x-auto", os.panel)}>
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-border">
              <th className={cn(TH, "w-10")}>
                <Checkbox
                  tone="os"
                  aria-label="Select all alumni"
                  checked={allSelected}
                  disabled={shown.length === 0}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(shown.map((r) => r.id)))}
                />
              </th>
              <SortableTh className={TH} label="Name" sortKey="name" sort={sort} onSort={(k) => setSort((c) => nextRosterSort(c, k))} />
              {visibleColumns.map((c) => (
                <SortableTh key={c} className={TH} label={ROSTER_COLUMN_LABELS[c]} sortKey={c} sort={sort} onSort={(k) => setSort((cur) => nextRosterSort(cur, k))} />
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr>
                <td colSpan={visibleColumns.length + 2}>
                  <EmptyState
                    art="search"
                    title={rosterNoMatchTitle(stage, query)}
                    actions={
                      <>
                        {query.trim() && (
                          <Button size="sm" variant="secondary" onClick={() => setQuery("")}>
                            Clear search
                          </Button>
                        )}
                        {stage && (
                          <Button size="sm" variant="ghost" onClick={() => setStageParam("")}>
                            Show every stage
                          </Button>
                        )}
                      </>
                    }
                  />
                </td>
              </tr>
            )}
            {shown.map((r) => (
              <tr key={r.id} data-selected={selected.has(r.id) || undefined} className={cn("border-b border-border last:border-b-0 hover:bg-muted/40", selected.has(r.id) && "bg-os-accent/10")}>
                <td className={cn(TD, "w-10")}>
                  <Checkbox
                    tone="os"
                    aria-label={`Select ${r.name}`}
                    checked={selected.has(r.id)}
                    onChange={() =>
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (!next.delete(r.id)) next.add(r.id);
                        return next;
                      })
                    }
                  />
                </td>
                <td className={TD}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span data-testid="roster-name" className="font-medium text-foreground">{r.name}</span>
                    {r.classYear && <span className="text-xs text-muted-foreground">{r.classYear}</span>}
                    {r.dartmouthOnly && <Pill size="xs">Dartmouth address only</Pill>}
                  </div>
                </td>
                {columns.stage && (
                  <td className={TD}>
                    <Pill size="sm" dot={STAGE_DOTS[r.stage]}>{ROSTER_STAGE_LABELS[r.stage]}</Pill>
                  </td>
                )}
                {columns.contact && <td className={cn(TD, "text-muted-foreground")}>{r.contactEmail ?? "No address"}</td>}
                {columns.invite && <td className={cn(TD, "whitespace-nowrap text-muted-foreground")}>{inviteCell(r)}</td>}
                {columns.lastSignIn && (
                  <td className={cn(TD, "whitespace-nowrap text-muted-foreground")}>{r.lastActiveAt ? fmt(r.lastActiveAt) : "Never"}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selectedRows.length > 0 && (
        <BulkBarShell count={selectedRows.length} busy={busy} ariaLabel="Edit selected alumni" testId="roster-bulk-bar" onClear={clear}>
          {plan.invite.length > 0 && <BarButton onClick={() => setInviting(plan.invite)}>Send invite</BarButton>}
          {plan.newLink.length > 0 && <BarButton onClick={sendNewLinks}>Send new link</BarButton>}
          <BarButton onClick={setBatch}>Set batch</BarButton>
          <BarButton onClick={copyEmails}>Copy emails</BarButton>
          {outreach && <BarButton onClick={() => setAdding(selectedRows.map((r) => r.id))}>Add to an initiative</BarButton>}
          {plan.skipped > 0 && (
            <span className="px-2 text-xs text-background/70">{plural(plan.skipped, "row", "rows")} not eligible for a send</span>
          )}
        </BulkBarShell>
      )}

      {adding && outreach && (
        <AddAlumDialog
          seed={{}}
          fixedAlumIds={adding}
          ownerOptions={outreach.owners}
          currentUserId={outreach.currentUserId}
          onClose={() => setAdding(null)}
          onDone={clear}
        />
      )}

      {inviting && (
        <SendInvitesDialog
          userIds={inviting}
          onClose={() => setInviting(null)}
          onDone={() => {
            clear();
            refresh();
          }}
        />
      )}
    </div>
  );
}
