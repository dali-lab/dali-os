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
import { Button, buttonClasses } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { useOsChrome } from "~/components/os-chrome";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { UPCOMING, termFilterOrder, type TermOption } from "~/lib/terms.shared";
import { cn } from "~/lib/cn";
import { formatDateShort } from "~/lib/display";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";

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
  myStatus?: string | null;
  opensAt?: string | Date | null;
  canManage: boolean;
};

const TYPES: { value: OfferingType; label: string }[] = [
  { value: "Miniseries", label: "Miniseries" },
  { value: "Workshop", label: "Workshops" },
  { value: "Fellowship", label: "Fellowships" },
];

const CHIP =
  "inline-flex items-center gap-1.5 rounded-full bg-os-raised/85 px-3 py-[5px] text-xs font-semibold text-foreground";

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

export function signUpStateLabel(o: Pick<BrowseOffering, "signUpsOpen" | "opensAt">, tz: string) {
  if (o.signUpsOpen) return "Sign-ups open";
  if (o.opensAt) return `Opens ${formatDateShort(o.opensAt, tz)}`;
  return "Sign-ups closed";
}

function SignUpChip({ offering }: { offering: BrowseOffering }) {
  const tz = useUserTimeZone();
  return (
    <span className={CHIP}>
      <span
        aria-hidden
        className={cn("h-1.5 w-1.5 rounded-full", offering.signUpsOpen ? "bg-os-green" : "bg-os-grey")}
      />
      {signUpStateLabel(offering, tz)}
    </span>
  );
}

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
  if (offering.myStatus === "Approved") {
    return (
      <Link to={`${base}/${offering.id}/hub`} className={buttonClasses("primary", "sm", width)}>
        Open course
      </Link>
    );
  }
  if (offering.signedUp) {
    return (
      <Link to={`${base}/${offering.id}`} className={buttonClasses("secondary", "sm", width)}>
        <Check className="h-3.5 w-3.5" aria-hidden />
        {offering.myStatus === "Submitted"
          ? "Under review"
          : offering.myStatus === "Waitlisted"
            ? "On the waitlist"
            : "Signed up"}
      </Link>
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
  return (
    <article className="flex flex-col overflow-hidden rounded-os-card bg-os-card border border-os-container">
      <OfferingCoverArt src={offering.coverSrc} className="h-[150px]">
        {!offering.coverSrc && (
          <div className="absolute inset-0 flex items-center justify-center">
            <OfferingTypeTile type={offering.type} size="lg" />
          </div>
        )}
        <div className="absolute left-3 top-3">
          <SignUpChip offering={offering} />
        </div>
        <span className={cn(CHIP, "absolute right-3 top-3")}>{offering.type}</span>
      </OfferingCoverArt>
      <div className="flex flex-1 flex-col gap-3 p-[17px]">
        <div className="min-w-0">
          <Link
            to={`${base}/${offering.id}`}
            className="block truncate text-xl font-semibold text-foreground hover:underline"
          >
            {offering.title}
          </Link>
          <p className="mt-0.5 text-sm text-os-grey">{whenLabel(offering, tz)}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {offering.termCode && <Pill size="sm">{offering.termCode}</Pill>}
          <Pill size="sm">{sessionsLabel(offering.sessionCount)}</Pill>
          {offering.locations.slice(0, 1).map((l) => (
            <Pill key={l} size="sm">
              {l}
            </Pill>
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
    <div className="overflow-x-auto rounded-os-card bg-os-card border border-os-container">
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
                <Pill size="sm" dot={o.signUpsOpen ? "success" : "neutral"}>
                  {signUpStateLabel(o, tz)}
                </Pill>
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
        <div className={chrome.panel}>
          {offerings.length === 0 ? (
            <EmptyState
              art="term-calendar"
              title={selectedTerm === UPCOMING ? "No upcoming offerings" : "No offerings this term"}
            >
              Pick another term to see what ran then.
            </EmptyState>
          ) : (
            <EmptyState
              art="search"
              title="No offerings match"
              actions={
                <Button variant="secondary" size="sm" onClick={clearAll}>
                  Clear filters
                </Button>
              }
            >
              Try a different search or filter.
            </EmptyState>
          )}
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
