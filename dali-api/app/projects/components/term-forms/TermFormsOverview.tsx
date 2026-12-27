import { SectionHeading } from "~/components/SectionHeading";
import { termSeason } from "~/lib/display";
import { FilterBar, filterCountText } from "~/components/FilterBar";
import { TermPicker } from "~/components/TermPicker";
import { ALL_TERMS, type TermOption } from "~/lib/terms.shared";
import { PageTitle } from "~/components/PageTitle";
import { Link, useSearchParams } from "react-router";
import { Check } from "lucide-react";
import { Pill } from "~/components/ui/Pill";
import { ProgressBar } from "~/components/ui/ProgressBar";
import { buttonClasses } from "~/components/ui/Button";
import { cn } from "~/lib/cn";
import { NeedsCoreList } from "~/components/NeedsCoreList";
import type { TermFormRow } from "~/projects/lib/term-forms.server";
import type { TermFormsNeedsCoreItem } from "~/projects/lib/term-forms-needs-core.server";
import { formsSummary, rowActions, rowChip, rowDetail, rowProgress, termFormHref, TERM_SLOT_CONFIG, type RowAction } from "~/projects/lib/term-forms-copy";

export type TermFormsOverviewProps = {
  rows: TermFormRow[];
  terms: TermOption[];
  /** Null while each form shows its own round. */
  termId: string | null;
  needsCore: { count: number; items: TermFormsNeedsCoreItem[] };
  reuse: Record<string, string | null>;
};

const ACTION_FOR_KIND: Record<TermFormsNeedsCoreItem["kind"], string> = {
  "level-up-undecided": "Review",
  "closing-soon": "See who",
  "closed-missing": "See who",
};

function ActionCell({ action, row }: { action: RowAction; row: TermFormRow }) {
  if (!action || !row.term) return null;
  if (action.kind === "link") {
    return (
      <Link to={termFormHref(row.slot, row.term.id)} className="text-sm font-semibold text-os-accent-ink hover:underline">
        {action.label}
      </Link>
    );
  }
  return (
    <Link
      to={termFormHref(row.slot, row.term.id, { action: action.kind })}
      className={cn(buttonClasses(action.primary ? "primary" : "secondary"), "whitespace-nowrap")}
    >
      {action.label}
    </Link>
  );
}

export function TermFormsOverview({ rows, terms, termId, needsCore, reuse }: TermFormsOverviewProps) {
  const actions = rowActions(rows);
  const items = needsCore.items.map((i) => ({
    key: `${i.kind}:${i.slot}:${i.term.id}`,
    text: i.text,
    href: i.kind === "level-up-undecided" ? i.href : `${i.href}&view=missing`,
    action: ACTION_FOR_KIND[i.kind],
    icon: i.kind === "level-up-undecided" ? ("level-up" as const) : ("other" as const),
  }));
  const status = rows.find((r) => r.state === "open")
    ? "Forms are collecting."
    : "Every response is in.";

  const [, setParams] = useSearchParams();
  const pickTerm = (value: string) =>
    setParams(value === ALL_TERMS ? {} : { term: value }, { replace: true, preventScrollReset: true });

  return (
    <div className="flex w-full flex-col gap-6">
      <PageTitle hidden>Term forms</PageTitle>
      <FilterBar
        columns={[]}
        lead={
          <TermPicker
            terms={terms}
            selected={termId ?? ALL_TERMS}
            onChange={pickTerm}
            formatLabel={(label) => (label === "All terms" ? "Latest forms" : label)}
          />
        }
        count={filterCountText(rows.length, rows.length, ["form", "forms"])}
      />
      <NeedsCoreList count={needsCore.count} items={items} emptyNote={status} />
      <section className="flex flex-col gap-3" aria-label="Forms">
        <SectionHeading title="Forms" hint={formsSummary(rows)} />
        <ol className="@container overflow-hidden rounded-os-card border border-border bg-card">
          {rows.map((row, i) => {
            const progress = rowProgress(row);
            const chip = rowChip(row);
            const reusesFrom = reuse[row.slot] ? termSeason(reuse[row.slot]!) : null;
            return (
              <li
                key={row.slot}
                className={cn(
                  "grid grid-cols-[28px_minmax(0,1fr)_auto] gap-x-3 gap-y-2 @4xl:grid-cols-[28px_minmax(0,1fr)_240px_96px_150px] items-center @4xl:gap-4 border-b border-border px-4 py-3 last:border-0",
                  row.state === "not-open" && !row.term ? "text-os-muted" : "",
                )}
              >
                <span
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-full border text-xs font-semibold",
                    row.state === "closed" ? "border-os-green bg-os-green/15 text-os-green" : "border-os-accent-ink text-os-accent-ink",
                  )}
                >
                  {row.state === "closed" ? <Check className="size-icon-sm" aria-hidden /> : i + 1}
                </span>
                <Link to={termFormHref(row.slot, row.term?.id)} className="min-w-0 touch:min-h-[40px]">
                  <div className="truncate text-sm font-semibold text-foreground">{TERM_SLOT_CONFIG[row.slot].label}</div>
                  <div className="truncate text-xs text-muted-foreground">{rowDetail(row, { reusesFrom, term: termId === null })}</div>
                </Link>
                <div className="min-w-0 text-xs text-muted-foreground @max-4xl:col-span-2 @max-4xl:col-start-2">
                  <div className="truncate">{progress.text}</div>
                  {progress.pct !== null && (
                    <ProgressBar label={`${TERM_SLOT_CONFIG[row.slot].label} answered`} pct={progress.pct} tone={row.state === "closed" ? "success" : "accent"} className="mt-1" />
                  )}
                </div>
                <div className="@max-4xl:col-start-3 @max-4xl:row-start-1">{row.term && <Pill dot={chip.tone}>{chip.label}</Pill>}</div>
                <div className="flex justify-end @max-4xl:col-span-2 @max-4xl:col-start-2 @max-4xl:justify-start">
                  <ActionCell action={actions[i]} row={row} />
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
