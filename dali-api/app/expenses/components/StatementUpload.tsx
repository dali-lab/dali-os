import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { Field } from "~/components/ui/modal-fields";
import { Toggle } from "~/components/ui/Toggle";
import { Select } from "~/components/ui/floating";
import { countPendingRows, readStatementHeaders } from "../lib/statement-csv";
import { formatDateShort } from "~/lib/display";
import type { ImportSummaryView } from "./types";

export type Mapping = { date: string; merchant: string; amount: string; status?: string; invertSign: boolean };

export type LastBatch = { id: string; count: number; importedAt: string };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function importSummaryLine(s: ImportSummaryView): string {
  const parts = [
    s.imported > 0 ? `${plural(s.imported, "new charge", "new charges")}.` : "No new charges.",
    ...(s.skipped > 0 ? [`${s.skipped} ${s.skipped === 1 ? "was" : "were"} already here from the last upload.`] : []),
    ...(s.skippedPending > 0 ? [`${plural(s.skippedPending, "pending charge", "pending charges")} left out until ${s.skippedPending === 1 ? "it posts" : "they post"}.`] : []),
  ];
  return parts.join(" ");
}

export function matchSummaryLine(s: ImportSummaryView): string {
  const parts = [`${s.matched} matched`, `${s.needsReceipt} need a receipt`, ...(s.ambiguous > 0 ? [`${s.ambiguous} need you to pick`] : [])];
  return `${parts.join(", ")}.${s.errors.length > 0 ? ` ${plural(s.errors.length, "row", "rows")} couldn't be read.` : ""}`;
}

export function mappingReady(headers: string[], m: Mapping): boolean {
  const cols = [m.date, m.merchant, m.amount, ...(m.status ? [m.status] : [])];
  return cols.every((c) => headers.includes(c)) && new Set(cols).size === cols.length;
}

export function importFields(cardId: string, csv: string, m: Mapping): Record<string, string> {
  return { cardId, csv, date: m.date, merchant: m.merchant, amount: m.amount, ...(m.status ? { status: m.status } : {}), ...(m.invertSign ? { invertSign: "1" } : {}) };
}

export function StatementUpload({
  cardId,
  busy,
  error,
  summary,
  lastBatch,
  onImport,
  onUndo,
}: {
  cardId: string;
  busy: boolean;
  error: string | null;
  summary: ImportSummaryView | null;
  lastBatch: LastBatch | null;
  onImport: (fields: Record<string, string>) => void;
  onUndo: (batch: LastBatch) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [readError, setReadError] = useState<string | null>(null);
  const [mapping, setMapping] = useState<Mapping>({ date: "", merchant: "", amount: "", status: "", invertSign: false });

  const load = async (file: File) => {
    setReadError(null);
    const text = await file.text();
    const found = readStatementHeaders(text);
    if (found.length === 0) {
      setCsv(null);
      setHeaders([]);
      setReadError("That file doesn't look like a CSV with a header row.");
      return;
    }
    setCsv(text);
    setFileName(file.name);
    setHeaders(found);
    setMapping({ date: "", merchant: "", amount: "", status: "", invertSign: false });
  };

  const options = headers.map((h) => ({ value: h, label: h }));
  const pending = csv && mapping.status ? countPendingRows(csv, mapping.status) : 0;
  return (
    <section className="flex flex-col gap-3" aria-label="Upload a statement">
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={picker}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          aria-label="Choose statement file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void load(f);
          }}
        />
        <Button variant="secondary" onClick={() => picker.current?.click()}>
          <Upload className="size-icon" aria-hidden /> Upload statement
        </Button>
        <span className="text-sm text-muted-foreground">{csv ? fileName : "Export the card's transactions as a CSV, then upload it here."}</span>
      </div>
      {csv && (
        <div className="os-form flex flex-wrap items-end gap-3">
          <Field label="Date column">
            <Select ariaLabel="Date column" value={mapping.date} onChange={(v) => setMapping({ ...mapping, date: v })} options={options} placeholder="Choose" />
          </Field>
          <Field label="Merchant column">
            <Select ariaLabel="Merchant column" value={mapping.merchant} onChange={(v) => setMapping({ ...mapping, merchant: v })} options={options} placeholder="Choose" />
          </Field>
          <Field label="Amount column">
            <Select ariaLabel="Amount column" value={mapping.amount} onChange={(v) => setMapping({ ...mapping, amount: v })} options={options} placeholder="Choose" />
          </Field>
          <Field label="Status column, if there is one">
            <Select
              ariaLabel="Status column"
              value={mapping.status}
              onChange={(v) => setMapping({ ...mapping, status: v })}
              options={[{ value: "", label: "None" }, ...options]}
              placeholder="None"
            />
          </Field>
          <Toggle label="Amounts are negative for charges" checked={mapping.invertSign} onChange={(e) => setMapping({ ...mapping, invertSign: e.target.checked })} />
          <Button disabled={busy || !mappingReady(headers, mapping)} onClick={() => onImport(importFields(cardId, csv, mapping))}>
            Import
          </Button>
        </div>
      )}
      {(readError || error) && (
        <p role="alert" className="text-sm text-destructive">
          {readError ?? error}
        </p>
      )}
      {pending > 0 && (
        <p className="text-sm text-muted-foreground">
          {plural(pending, "row says", "rows say")} Pending and {pending === 1 ? "is" : "are"} left out. They come in with a later upload once they post.
        </p>
      )}
      {(summary || lastBatch) && (
        <div role="status" className="flex flex-wrap items-center gap-3 text-sm text-foreground">
          <span className="min-w-0 flex-1">
            {summary ? (
              <>
                {fileName && <span className="font-medium">{fileName}. </span>}
                {importSummaryLine(summary)} {matchSummaryLine(summary)}
              </>
            ) : (
              lastBatch && `Last upload on ${formatDateShort(lastBatch.importedAt)} added ${plural(lastBatch.count, "charge", "charges")}.`
            )}
          </span>
          {lastBatch && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => onUndo(lastBatch)}>
              Undo upload
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
