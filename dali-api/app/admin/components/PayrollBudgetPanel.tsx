import { SkeletonRows } from "~/components/ui/Skeleton";
import { Table } from "~/components/ui/Table";
import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { Trash2, StickyNote } from "lucide-react";
import { PayrollEmpty } from "~/admin/components/AdminEmptyStates";
import { useOsChrome } from "~/components/os-chrome";
import { useConfirmSubmit } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { formatUsd } from "~/lib/money";
import { cn } from "~/lib/cn";
import { TextInput } from "~/components/ui/TextInput";
import { PROJECT_TYPES } from "~/admin/lib/budget.shared";
import { Select } from "~/components/ui/floating";
import type {
  BudgetData,
  BudgetGroup,
  BudgetRow,
} from "~/admin/lib/budget.shared";
import type { BudgetLoaderData } from "~/admin/routes/admin.payroll.budget";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";


function PanelMessage({ children }: { children: React.ReactNode }) {
  const { panel } = useOsChrome();
  return (
    <div className={panel}>
      <p className="py-8 text-center text-sm text-os-muted">{children}</p>
    </div>
  );
}

const BUDGET_ROUTE = "/admin/payroll/budget";

export function PayrollBudgetPanel({ term }: { term: string }) {
  const { panel } = useOsChrome();
  const fetcher = useFetcher<BudgetLoaderData>();

  useEffect(() => {
    fetcher.load(`${BUDGET_ROUTE}?term=${encodeURIComponent(term)}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term]);

  if (!fetcher.data || (fetcher.data.ok && fetcher.data.termId !== term)) {
    return (
      <div className={`${panel} px-5`}>
        <SkeletonRows rows={5} label="Loading budget" />
      </div>
    );
  }
  if (!fetcher.data.ok) {
    return (
      <PanelMessage>{fetcher.data.error}</PanelMessage>
    );
  }

  const { budget, termId } = fetcher.data;
  return <BudgetTable key={termId} budget={budget} termId={termId} />;
}

function BudgetTable({ budget, termId }: { budget: BudgetData; termId: string }) {
  const { panel } = useOsChrome();
  const anyPateo = budget.groups.some((g) => g.rows.some((r) => r.isPateo));
  const showPurchases = budget.grandTotalPurchases !== 0;

  if (budget.groups.length === 0) {
    return (
      <div className={panel}>
        <PayrollEmpty title="No budget lines for this term yet">
          Revenue and expense show up here once timesheets are uploaded or revenue is entered.
        </PayrollEmpty>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <Table dense minWidth={960}>
          <thead>
            <tr>
              <th>Project</th>
              <th>Chart string</th>
              <th>Type</th>
              <th className="text-right">Revenue</th>
              <th className="text-right">Adj. revenue</th>
              <th className="text-right">Expense</th>
              {showPurchases && <th className="text-right">Purchases</th>}
              <th className="text-right">Net</th>
              <th>Notes</th>
              <th>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {budget.groups.map((g) => (
              <GroupRows key={g.projectId ?? "__none__"} group={g} termId={termId} showPurchases={showPurchases} />
            ))}
            <tr className="font-semibold text-foreground">
              <td colSpan={3}>
                Grand total
              </td>
              <td className="text-right font-semibold">
                {formatUsd(budget.grandTotalRevenue)}
              </td>
              <td className="text-right font-semibold">
                {formatUsd(budget.grandTotalAdjustedRevenue)}
              </td>
              <td className="text-right font-semibold">
                {formatUsd(budget.grandTotalExpense)}
              </td>
              {showPurchases && (
                <td className="text-right font-semibold">
                  {formatUsd(budget.grandTotalPurchases)}
                </td>
              )}
              <td className={cn("text-right", netClass(budget.grandTotalNet), "font-semibold")}>
                {formatNet(budget.grandTotalNet)}
              </td>
              <td colSpan={2}></td>
            </tr>
          </tbody>
        </Table>
      {anyPateo && (
        <p className="text-xs text-os-muted">
          * DALI PATEO revenue adjusted at 90.29% (Dartmouth F&amp;A 63.5%, 75%
          recovery). The adjustment applies to DALI PATEO rows only; all other
          types carry revenue through unchanged.
        </p>
      )}
    </div>
  );
}

function GroupRows({ group, termId, showPurchases }: { group: BudgetGroup; termId: string; showPurchases: boolean }) {
  const isBucket = group.projectId === null;
  return (
    <>
      <tr>
        <td className="font-semibold text-foreground" colSpan={showPurchases ? 10 : 9}>
          {group.projectName}
        </td>
      </tr>
      {group.rows.map((row) => (
        <BudgetRowView
          key={`${group.projectId ?? ""}-${row.chartString}`}
          row={row}
          termId={termId}
          isBucket={isBucket}
          showPurchases={showPurchases}
        />
      ))}
      <tr className="text-foreground">
        <td className="text-muted-foreground" colSpan={3}>
          {group.projectName} subtotal
        </td>
        <td className="text-right font-semibold">
          {formatUsd(group.totalRevenue)}
        </td>
        <td className="text-right font-semibold">
          {formatUsd(group.totalAdjustedRevenue)}
        </td>
        <td className="text-right font-semibold">
          {formatUsd(group.totalExpense)}
        </td>
        {showPurchases && (
          <td className="text-right font-semibold">
            {formatUsd(group.totalPurchases)}
          </td>
        )}
        <td className={cn("text-right", "font-semibold", netClass(group.totalNet))}>
          {formatNet(group.totalNet)}
        </td>
        <td colSpan={2}></td>
      </tr>
    </>
  );
}

function BudgetRowView({
  row,
  termId,
  isBucket,
  showPurchases,
}: {
  row: BudgetRow;
  termId: string;
  isBucket: boolean;
  showPurchases: boolean;
}) {
  const [notesOpen, setNotesOpen] = useState(false);
  const keyInputs = (
    <>
      <input type="hidden" name="projectId" value={row.projectId ?? ""} />
      <input type="hidden" name="chartString" value={row.chartString} />
      <input type="hidden" name="termId" value={termId} />
    </>
  );

  return (
    <>
      <tr>
        <td className={cn(isBucket && "text-xs italic")}></td>
        <td className="font-mono text-foreground">
          {row.chartString}
        </td>
        <td>
          <ProjectTypeSelect row={row} termId={termId} keyInputs={keyInputs} />
        </td>
        <td className="text-right">
          <RevenueEdit row={row} termId={termId} keyInputs={keyInputs} />
        </td>
        <td className="text-right">
          {row.adjustedRevenue > 0 || row.revenue > 0 ? (
            <>
              {formatUsd(row.adjustedRevenue)}
              {row.isPateo && <span className="ml-0.5 text-os-accent-ink">*</span>}
            </>
          ) : (
            "—"
          )}
        </td>
        <td className="text-right">{formatUsd(row.expense)}</td>
        {showPurchases && <td className="text-right">{formatUsd(row.purchases)}</td>}
        <td className={cn("text-right", netClass(row.net), "font-semibold")}>
          {formatNet(row.net)}
        </td>
        <td>
          <IconButton
            label={`${row.note ? "Edit" : "Add"} note for ${row.chartString}`}
            tooltip={row.note ? row.note : "Add note"}
            icon={StickyNote}
            className={row.note ? "text-os-accent-ink" : undefined}
            onClick={() => setNotesOpen((o) => !o)}
            aria-expanded={notesOpen}
          />
        </td>
        <td className="text-right">
          {row.entryId && <DeleteButton entryId={row.entryId} />}
        </td>
      </tr>
      {notesOpen && (
        <tr>
          <td colSpan={showPurchases ? 10 : 9}>
            <NoteEditor
              row={row}
              termId={termId}
              keyInputs={keyInputs}
              onDone={() => setNotesOpen(false)}
            />
          </td>
        </tr>
      )}
    </>
  );
}

// ─── inline editors ──────────────────────────────────────────────────────────

type BudgetActionResult = { ok: true } | { ok: false; error: string };

const refusal = (result: BudgetActionResult | undefined) => (result && !result.ok ? result.error : null);

function useRefusalToast(fetcher: { state: string; data: BudgetActionResult | undefined }) {
  const toast = useToast();
  useEffect(() => {
    const error = fetcher.state === "idle" ? refusal(fetcher.data) : null;
    if (error) toast.error(error);
  }, [fetcher.state, fetcher.data, toast]);
}

function RevenueEdit({
  row,
  termId: _termId,
  keyInputs,
}: {
  row: BudgetRow;
  termId: string;
  keyInputs: React.ReactNode;
}) {
  const fetcher = useFetcher<BudgetActionResult>();
  const saved = row.revenue.toFixed(2);
  const [typed, setTyped] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const error = fetcher.state === "idle" && typed !== null && typed === sent ? refusal(fetcher.data) : null;

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) setTyped((t) => (t === sent ? null : t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.state, fetcher.data]);

  return (
    <fetcher.Form method="post" action={BUDGET_ROUTE} className="inline-flex flex-col items-end gap-1" onSubmit={() => setSent(typed)}>
      <input type="hidden" name="intent" value="upsert-revenue" />
      {keyInputs}
      <TextInput
        size="sm"
        align="right"
        inputMode="decimal"
        name="revenue"
        value={typed ?? saved}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={(e) => {
          if (typed === null) return;
          if (typed === saved) setTyped(null);
          else e.target.form?.requestSubmit();
        }}
        invalid={!!error}
        aria-label={`Revenue for ${row.chartString}`}
        className="w-28"
      />
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
    </fetcher.Form>
  );
}

function ProjectTypeSelect({
  row,
  termId: _termId,
  keyInputs,
}: {
  row: BudgetRow;
  termId: string;
  keyInputs: React.ReactNode;
}) {
  const fetcher = useFetcher<BudgetActionResult>();
  useRefusalToast(fetcher);
  const formRef = useRef<HTMLFormElement>(null);
  return (
    <fetcher.Form method="post" action={BUDGET_ROUTE} ref={formRef}>
      <input type="hidden" name="intent" value="update-project-type" />
      {keyInputs}
      <Select
        name="projectType"
        value={String(fetcher.formData?.get("projectType") ?? row.projectType ?? "")}
        ariaLabel={`Project type for ${row.chartString}`}
        // Submit the picked value explicitly — override the (same-tick still
        // stale) projectType field rather than re-submitting the form's DOM.
        onChange={(value) => {
          const fd = new FormData(formRef.current!);
          fd.set("projectType", value);
          fetcher.submit(fd, { method: "post", action: BUDGET_ROUTE });
        }}
        options={[
          { value: "", label: "—" },
          ...PROJECT_TYPES.map((t) => ({ value: t, label: t })),
        ]}
        size="sm"
        buttonClassName="min-w-[8rem]"
      />
    </fetcher.Form>
  );
}

function NoteEditor({
  row,
  termId: _termId,
  keyInputs,
  onDone,
}: {
  row: BudgetRow;
  termId: string;
  keyInputs: React.ReactNode;
  onDone: () => void;
}) {
  const fetcher = useFetcher<BudgetActionResult>();
  const submitting = fetcher.state !== "idle";
  useRefusalToast(fetcher);

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) onDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.state, fetcher.data]);

  return (
    <fetcher.Form
      method="post"
      action={BUDGET_ROUTE}
      className="flex items-center gap-2"
    >
      <input type="hidden" name="intent" value="upsert-note" />
      {keyInputs}
      <TextInput
        size="sm"
        name="note"
        defaultValue={row.note ?? ""}
        placeholder="Add a note"
        autoFocus
        aria-label={`Note for ${row.chartString}`}
        className="flex-1"
      />
      <Button variant="primary" type="submit" pending={submitting}>
        Save
      </Button>
    </fetcher.Form>
  );
}

function DeleteButton({ entryId }: { entryId: string }) {
  const fetcher = useFetcher<BudgetActionResult>();
  useRefusalToast(fetcher);
  const confirmSubmit = useConfirmSubmit();
  return (
    <fetcher.Form
      method="post"
      action={BUDGET_ROUTE}
      className="inline"
      onSubmit={confirmSubmit({
        title: "Delete this budget line?",
        description: "Expense will still show as an unbudgeted row.",
        confirmLabel: "Delete",
        tone: "destructive",
      })}
    >
      <input type="hidden" name="intent" value="delete-entry" />
      <input type="hidden" name="entryId" value={entryId} />
      <IconButton label="Delete budget line" icon={Trash2} tone="destructive" type="submit" />
    </fetcher.Form>
  );
}

// ─── helpers ─────────────────────────────────────────────────────────────────

function netClass(net: number): string {
  if (net > 0) return "text-os-green";
  if (net < 0) return "text-destructive";
  return "text-os-muted";
}

function formatNet(net: number): string {
  return net < 0 ? `−${formatUsd(Math.abs(net))}` : formatUsd(net);
}
