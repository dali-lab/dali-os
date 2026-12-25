import { useSearchParams } from "react-router";
import { ChartColumn, ClipboardList, Download, Inbox, type LucideIcon } from "lucide-react";
import { Tabs } from "~/components/ui/Tabs";
import { buttonClasses } from "~/components/ui/Button";
import { Tooltip } from "~/components/ui/floating";

export type ResultsView = "questions" | "summary" | "responses";

export function resultsViewParams(
  searchParams: URLSearchParams,
  view: ResultsView,
  versionNumber: number,
): URLSearchParams {
  if (view === "questions") return new URLSearchParams();
  const next = new URLSearchParams(searchParams);
  next.set("view", "results");
  if (!next.has("version")) next.set("version", String(versionNumber));
  next.delete("page");
  if (view === "responses") next.set("show", "responses");
  else next.delete("show");
  return next;
}

export function ResultsTabs({
  view,
  versionNumber,
  responseCount,
  byline,
}: {
  view: ResultsView;
  versionNumber: number;
  responseCount: number;
  byline: string;
}) {
  const [searchParams] = useSearchParams();
  const tab = (to: ResultsView, label: string, icon: LucideIcon, count?: number) => ({
    label,
    icon,
    count,
    active: view === to,
    href: `?${resultsViewParams(searchParams, to, versionNumber)}`,
  });
  return (
    <div className="flex flex-col gap-2">
      <Tabs
        label="Form view"
        items={[
          tab("questions", "Questions", ClipboardList),
          tab("summary", "Summary", ChartColumn),
          tab("responses", "Responses", Inbox, responseCount),
        ]}
      />
      <p className="text-xs text-os-muted">{byline}</p>
    </div>
  );
}

export function exportCsvHref(
  formId: string,
  versionNumber: number,
  searchParams: URLSearchParams,
  { search = true }: { search?: boolean } = {},
): string {
  const out = new URLSearchParams({ version: String(versionNumber) });
  const q = search ? (searchParams.get("q") ?? "").trim() : "";
  if (q) out.set("q", q);
  const slot = searchParams.get("slot");
  if (slot) out.set("slot", slot);
  for (const entry of searchParams.getAll("a")) out.append("a", entry);
  return `/forms/responses/${formId}/export.csv?${out}`;
}

export function ExportCsvLink({
  formId,
  versionNumber,
  searchParams,
  matching,
  search = true,
}: {
  formId: string;
  versionNumber: number;
  searchParams: URLSearchParams;
  // Set when a search or filter is on: how many responses the file will hold.
  matching?: number;
  search?: boolean;
}) {
  return (
    <CsvLink
      href={exportCsvHref(formId, versionNumber, searchParams, { search })}
      matching={matching}
      allTip="Export every response to this version as CSV"
    />
  );
}

export function CsvLink({
  href,
  matching,
  allTip,
}: {
  href: string;
  matching?: number;
  allTip: string;
}) {
  return (
    <Tooltip
      content={
        matching === undefined
          ? allTip
          : "Export the responses that match the current search and filters as CSV"
      }
    >
      <a href={href} download className={buttonClasses("secondary", "md")}>
        <Download className="size-icon" aria-hidden />
        {matching === undefined ? "Export" : `Export ${matching}`}
      </a>
    </Tooltip>
  );
}
