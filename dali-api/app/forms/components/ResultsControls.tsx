import { useSearchParams } from "react-router";
import { ChartColumn, ClipboardList, Download, Inbox, type LucideIcon } from "lucide-react";
import { PageTabRow, type PageRowControl } from "~/components/os-page";
import { buttonClasses } from "~/components/ui/Button";
import { Tooltip } from "~/components/ui/floating";

export type ResultsView = "questions" | "summary" | "responses";
export type FormView = ResultsView | "settings";

export function resultsViewParams(
  searchParams: URLSearchParams,
  view: ResultsView,
  versionNumber: number,
): URLSearchParams {
  if (view === "questions") return new URLSearchParams();
  const next = new URLSearchParams(searchParams);
  next.set("tab", view);
  if (!next.has("version")) next.set("version", String(versionNumber));
  next.delete("page");
  return next;
}

export function formViewOf(searchParams: URLSearchParams): FormView {
  const tab = searchParams.get("tab");
  return tab === "summary" || tab === "responses" || tab === "settings" ? tab : "questions";
}

/** The tab's address for one from before each tab had its own; null when it is already current. */
export function currentTabSearch(searchParams: URLSearchParams): string | null {
  const view = searchParams.get("view");
  if (view !== "results" && view !== "settings") return null;
  const next = new URLSearchParams(searchParams);
  next.set("tab", view === "settings" ? "settings" : next.get("show") === "responses" ? "responses" : "summary");
  next.delete("view");
  next.delete("show");
  return `?${next}`;
}

export function ResultsTabs({
  view,
  version,
  controls,
}: {
  view: FormView;
  /** The published version whose results the tabs open; none while a draft is open. */
  version: { number: number; responseCount: number } | null;
  controls?: PageRowControl[];

}) {
  const [searchParams] = useSearchParams();
  const tab = (to: ResultsView, label: string, icon: LucideIcon, count?: number) => ({
    label,
    icon,
    count,
    active: view === to,
    href: `?${resultsViewParams(searchParams, to, version?.number ?? 1)}`,
  });
  return (
      <PageTabRow
        label="Form view"
        tabs={[
          tab("questions", "Questions", ClipboardList),
          ...(version
            ? [tab("summary", "Summary", ChartColumn), tab("responses", "Responses", Inbox, version.responseCount)]
            : []),
        ]}
        controls={controls}
        settings={{ active: view === "settings", href: "?tab=settings" }}
      />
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
