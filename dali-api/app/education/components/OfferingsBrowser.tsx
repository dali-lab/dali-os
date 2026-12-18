import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { CalendarDays, Check, Shapes } from "lucide-react";
import type { OfferingType } from "~/education/lib/offering-type";
import { OfferingTypeTile } from "~/education/components/OfferingTypeTile";
import { OfferingCoverArt } from "~/education/components/OfferingCover";
import { SearchInput } from "~/components/ui/SearchInput";
import { ColumnFilters, type FilterColumn } from "~/projects/components/ColumnFilters";
import type { ColumnFilter } from "~/projects/lib/submission-filters";
import { pickedValue } from "~/projects/components/StaffingFilters";
import { ViewToggle, useViewPreference } from "~/components/ViewToggle";
import { buttonClasses } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { useOsChrome } from "~/components/os-chrome";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { UPCOMING, termFilterOrder, type TermOption } from "~/lib/terms.shared";
import { cn } from "~/lib/cn";

export type BrowseOffering = {
  id: string;
  title: string;
  type: OfferingType;
  coverSrc: string | null;
  termCode: string | null;
  startsAt: string | Date | null;
  endsAt: string | Date | null;
  sessionCount: number;
  locations: string[];
  signUpsOpen: boolean;
  signedUp: boolean;
  canManage: boolean;
};

const TYPES: { value: OfferingType; label: string }[] = [
  { value: "Miniseries", label: "Miniseries" },
  { value: "Workshop", label: "Workshops" },
  { value: "Fellowship", label: "Fellowships" },
];

const CHIP =
  "inline-flex items-center gap-1.5 bg-os-bg/85 px-3 py-[5px] text-xs font-semibold text-foreground";

export function whenLabel(o: Pick<BrowseOffering, "startsAt" | "endsAt" | "sessionCount">, tz: string) {
  if (!o.startsAt) return "Dates TBD";
  const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: tz });
  const start = new Date(o.startsAt);
  const end = o.endsAt ? new Date(o.endsAt) : start;
  if (o.sessionCount <= 1 || day.format(start) === day.format(end)) {
    const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });
    return `${day.format(start)} · ${time.format(start)}`;
  }
  return `${day.format(start)} to ${day.format(end)}`;
}

export function offeringFilterState(types: readonly OfferingType[], termId: string): ColumnFilter[] {
  return [
    ...(types.length ? [{ columnKey: "type", values: [...types] }] : []),
    ...(termId ? [{ columnKey: "term", values: [termId] }] : []),
  ];
}

function OfferingFilters({
  types,
  onTypesChange,
  terms,
  termId,
  defaultTerm,
  onTermChange,
}: {
  types: OfferingType[];
  onTypesChange: (next: OfferingType[]) => void;
  terms: TermOption[];
  termId: string;
  defaultTerm: string;
  onTermChange: (id: string) => void;
}) {
  const termLabels = useMemo(() => new Map(termFilterOrder(terms, { includeUpcoming: true }).map((o) => [o.value, o.label])), [terms]);
  const columns = useMemo<FilterColumn[]>(
    () => [
      { key: "type", label: "Type", icon: Shapes, hideCounts: true, order: TYPES.map((t) => t.value), optionLabel: (v) => TYPES.find((t) => t.value === v)?.label ?? v },
      { key: "term", label: "Term", icon: CalendarDays, hideCounts: true, order: [...termLabels.keys()], optionLabel: (v) => termLabels.get(v) ?? v },
    ],
    [termLabels],
  );
  return (
    <ColumnFilters
      columns={columns}
      rows={[]}
      filters={offeringFilterState(types, termId)}
      onChange={(next) => {
        const values = (key: string) => next.find((f) => f.columnKey === key)?.values ?? [];
        onTypesChange(values("type") as OfferingType[]);
        const term = pickedValue(values("term"), termId, defaultTerm);
        if (term !== termId) onTermChange(term);
      }}
      shownCount={0}
      showCount={false}
    />
  );
}

function SignUpEyebrow({ open }: { open: boolean }) {
  return (
    <div
      data-testid="signup-eyebrow"
      className={cn(
        "flex items-center gap-1.5 text-xs font-semibold",
        open ? "text-os-green" : "text-os-grey",
      )}
    >
      <span aria-hidden className="relative flex h-2 w-2">
        {open && (
          <span
            data-testid="signup-pulse"
            className="absolute inline-flex h-full w-full rounded-full bg-os-green opacity-60 motion-safe:animate-ping"
          />
        )}
        <span className={cn("relative inline-flex h-2 w-2 rounded-full", open ? "bg-os-green" : "bg-os-muted")} />
      </span>
      {open ? "Sign-ups open" : "Sign-ups closed"}
    </div>
  );
}

const CARD_TINT: Record<OfferingType, string> = {
  Workshop: "bg-accent-coral/10",
  Miniseries: "bg-accent-teal/10",
  Fellowship: "bg-accent-yellow/15",
};

type Base = "/education" | "/portal/education";

function OfferingAction({ offering, base, block = false }: { offering: BrowseOffering; base: Base; block?: boolean }) {
  const width = block ? "w-full justify-center" : "";
  if (offering.canManage) {
    return (
      <Link to={`/education/manage/${offering.id}`} className={buttonClasses("primary", "sm", width)}>
        Manage
      </Link>
    );
  }
  if (offering.signedUp) {
    return (
      <span className={cn(buttonClasses("secondary", "sm", width), "pointer-events-none")} aria-disabled>
        <Check className="h-3.5 w-3.5" aria-hidden />
        Signed up
      </span>
    );
  }
  if (offering.signUpsOpen) {
    return (
      <Link to={`${base}/${offering.id}`} className={buttonClasses("primary", "sm", width)}>
        Sign up
      </Link>
    );
  }
  return (
    <Link to={`${base}/${offering.id}`} className={buttonClasses("secondary", "sm", width)}>
      View
    </Link>
  );
}

function sessionsLabel(n: number) {
  return `${n} session${n === 1 ? "" : "s"}`;
}

function OfferingCard({ offering, base }: { offering: BrowseOffering; base: Base }) {
  const tz = useUserTimeZone();
  const typePill = (
    <span data-testid="type-pill" className={cn(CHIP, "absolute right-3 top-3 rounded-os-item")}>
      {offering.type}
    </span>
  );
  return (
    <article className={cn("flex flex-col overflow-hidden rounded-os-card", CARD_TINT[offering.type])}>
      {offering.coverSrc ? (
        <OfferingCoverArt src={offering.coverSrc} className="h-[150px]">
          {typePill}
        </OfferingCoverArt>
      ) : (
        <div className="relative flex h-[150px] items-center justify-center">
          <OfferingTypeTile type={offering.type} size="lg" />
          {typePill}
        </div>
      )}
      <div className="flex flex-1 flex-col gap-3 p-[17px]">
        <div className="min-w-0">
          <SignUpEyebrow open={offering.signUpsOpen} />
          <Link
            to={`${base}/${offering.id}`}
            title={offering.title}
            className="mt-1 block truncate text-xl font-semibold text-foreground hover:underline"
          >
            {offering.title}
          </Link>
          <p className="mt-0.5 text-sm text-os-grey">{whenLabel(offering, tz)}</p>
        </div>
        <div className="flex min-w-0 flex-wrap gap-1.5">
          {offering.termCode && <Pill size="sm">{offering.termCode}</Pill>}
          <Pill size="sm">{sessionsLabel(offering.sessionCount)}</Pill>
          {offering.locations.slice(0, 1).map((l) => (
            <span key={l} title={l} className="inline-flex min-w-0 max-w-full">
              <Pill size="sm" className="min-w-0 max-w-full">
                <span className="truncate">{l}</span>
              </Pill>
            </span>
          ))}
        </div>
        <div className="mt-auto pt-1">
          <OfferingAction offering={offering} base={base} block />
        </div>
      </div>
    </article>
  );
}

function OfferingsTable({ offerings, base }: { offerings: BrowseOffering[]; base: Base }) {
  const tz = useUserTimeZone();
  const navigate = useNavigate();
  return (
    <div className="overflow-x-auto rounded-os-card bg-os-card">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="text-xs uppercase tracking-wide text-os-grey">
          <tr>
            <th className="px-5 py-3 text-left font-semibold">Course</th>
            <th className="px-5 py-3 text-left font-semibold">When</th>
            <th className="px-5 py-3 text-left font-semibold">Status</th>
            <th className="px-5 py-3">
              <span className="sr-only">Action</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {offerings.map((o) => (
            <tr
              key={o.id}
              onClick={() => navigate(`${base}/${o.id}`)}
              className="cursor-pointer border-t border-border hover:bg-os-hover"
            >
              <td className="px-5 py-3">
                <Link
                  to={`${base}/${o.id}`}
                  onClick={(e) => e.stopPropagation()}
                  className="font-semibold text-foreground hover:underline"
                >
                  {o.title}
                </Link>
                <p className="text-xs text-os-grey">
                  {[o.termCode, o.type, sessionsLabel(o.sessionCount), ...o.locations.slice(0, 1)].filter(Boolean).join(" · ")}
                </p>
              </td>
              <td className="px-5 py-3 text-os-grey">{whenLabel(o, tz)}</td>
              <td className="px-5 py-3">
                <SignUpEyebrow open={o.signUpsOpen} />
              </td>
              <td className="px-5 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                <OfferingAction offering={o} base={base} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function OfferingsBrowser({
  offerings,
  terms,
  selectedTerm,
  defaultTerm,
  base,
  title = "Offerings",
}: {
  offerings: BrowseOffering[];
  terms: TermOption[];
  selectedTerm: string;
  defaultTerm: string;
  base: Base;
  title?: string | null;
}) {
  const chrome = useOsChrome();
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const [types, setTypes] = useState<OfferingType[]>([]);
  const [view, setView] = useViewPreference("education.offerings.view", "card");

  const q = query.trim().toLowerCase();
  const shown = offerings.filter(
    (o) =>
      (types.length === 0 || types.includes(o.type)) &&
      (q === "" || o.title.toLowerCase().includes(q)),
  );
  const termChanged = selectedTerm !== defaultTerm;
  const anyFilter = q !== "" || types.length > 0 || termChanged;

  const clearAll = () => {
    setQuery("");
    setTypes([]);
    if (termChanged) {
      const next = new URLSearchParams(searchParams);
      next.delete("term");
      setSearchParams(next, { replace: true });
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {title && <h1 className="sr-only">{title}</h1>}

      <div className="flex flex-wrap items-center gap-3">
        <SearchInput
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by course name"
          containerClassName="flex-1 min-w-[240px] max-w-[420px]"
        />
        <OfferingFilters
          types={types}
          onTypesChange={setTypes}
          terms={terms}
          termId={selectedTerm}
          defaultTerm={defaultTerm}
          onTermChange={(id) => {
            const next = new URLSearchParams(searchParams);
            next.set("term", id);
            setSearchParams(next, { replace: true });
          }}
        />
        {anyFilter && (
          <button
            type="button"
            onClick={clearAll}
            className="text-sm font-medium text-os-grey hover:text-foreground"
          >
            Clear all
          </button>
        )}
        <div className="ml-auto">
          <ViewToggle value={view} onChange={setView} />
        </div>
      </div>

      {shown.length === 0 ? (
        <div className={cn(chrome.panel, "p-8 text-center")}>
          <p className="font-semibold text-foreground">
            {offerings.length === 0
              ? selectedTerm === UPCOMING
                ? "No upcoming offerings"
                : "No offerings this term"
              : "No offerings match"}
          </p>
          <p className="mt-1 text-sm text-os-grey">
            {offerings.length === 0
              ? "Pick another term to see what ran then."
              : "Try a different search or filter."}
          </p>
        </div>
      ) : view === "list" ? (
        <OfferingsTable offerings={shown} base={base} />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-6">
          {shown.map((o) => (
            <OfferingCard key={o.id} offering={o} base={base} />
          ))}
        </div>
      )}
    </div>
  );
}
