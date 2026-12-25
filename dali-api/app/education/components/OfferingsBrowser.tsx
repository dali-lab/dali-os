import { NoResults } from "~/components/ui/empty-state/NoResults";
import { CoverCard } from "~/components/ui/CoverCard";
import { Table } from "~/components/ui/Table";
import { PageTitle } from "~/components/PageTitle";
import { useQueuedSearchParams } from "~/hooks/useQueuedSearchParams";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { useMemo, type ComponentProps } from "react";
import { Link, useNavigate } from "react-router";
import { CalendarDays, Check, Shapes } from "lucide-react";
import type { OfferingType } from "~/education/lib/offering-type";
import { OfferingTypeTile } from "~/education/components/OfferingTypeTile";
import { OfferingCoverArt } from "~/education/components/OfferingCover";
import { filterCountText } from "~/components/FilterBar";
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
  "inline-flex items-center gap-1.5 rounded-full bg-popover/85 px-3 py-[5px] text-xs font-semibold text-foreground";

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
  search,
  count,
  end,
}: Pick<ComponentProps<typeof ColumnFilters>, "search" | "end"> & {
  count: string;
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
      { key: "term", label: "Term", scope: true, required: termId === defaultTerm, icon: CalendarDays, hideCounts: true, order: [...termLabels.keys()], optionLabel: (v) => termLabels.get(v) ?? v },
    ],
    [termLabels, termId, defaultTerm],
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
      search={search}
      end={
        <>
          <p className="text-xs text-os-muted" aria-live="polite">
            {count}
          </p>
          {end}
        </>
      }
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
        className={cn("h-1.5 w-1.5 rounded-full", offering.signUpsOpen ? "bg-os-green" : "bg-muted-foreground")}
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
      <Link to={`/education/manage/${offering.id}`} className={buttonClasses("secondary", "md", width)}>
        Manage
      </Link>
    );
  }
  if (offering.myStatus === "Approved") {
    return (
      <Link to={`${base}/${offering.id}/hub`} className={buttonClasses("primary", "md", width)}>
        Open course
      </Link>
    );
  }
  if (offering.signedUp) {
    return (
      <Link to={`${base}/${offering.id}`} className={buttonClasses("secondary", "md", width)}>
        <Check className="size-icon-sm" aria-hidden />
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
      <Link to={`${base}/${offering.id}`} className={buttonClasses("primary", "md", width)}>
        Sign up
      </Link>
    );
  }
  return (
    <Link to={`${base}/${offering.id}`} className={buttonClasses("secondary", "md", width)}>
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
    <CoverCard
      to={`${base}/${offering.id}`}
      cover={
        <OfferingCoverArt src={offering.coverSrc} className="h-full">
          {!offering.coverSrc && (
            <div className="absolute inset-0 flex items-center justify-center">
              <OfferingTypeTile type={offering.type} size="lg" />
            </div>
          )}
        </OfferingCoverArt>
      }
      title={offering.title}
      status={<Pill dot={offering.signUpsOpen ? "done" : "unset"}>{signUpStateLabel(offering, tz)}</Pill>}
      facts={[
        whenLabel(offering, tz),
        offering.type,
        offering.termCode,
        sessionsLabel(offering.sessionCount),
        ...offering.locations.slice(0, 1),
      ]
        .filter(Boolean)
        .join(", ")}
      action={<OfferingAction offering={offering} base={base} block />}
    />
  );
}

function OfferingsTable({ offerings, base }: { offerings: BrowseOffering[]; base: Base }) {
  const tz = useUserTimeZone();
  const navigate = useNavigate();
  return (
    <Table minWidth={640}>
        <thead>
          <tr>
            <th>Course</th>
            <th>When</th>
            <th>Status</th>
            <th>
              <span className="sr-only">Action</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {offerings.map((o) => (
            <tr
              key={o.id}
              onClick={() => navigate(`${base}/${o.id}`)}
              className="cursor-pointer"
            >
              <td>
                <Link
                  to={`${base}/${o.id}`}
                  onClick={(e) => e.stopPropagation()}
                  className="font-semibold text-foreground hover:underline"
                >
                  {o.title}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {[o.termCode, o.type, sessionsLabel(o.sessionCount), ...o.locations.slice(0, 1)].filter(Boolean).join(" · ")}
                </p>
              </td>
              <td className="text-muted-foreground">{whenLabel(o, tz)}</td>
              <td>
                <Pill dot={o.signUpsOpen ? "done" : "unset"}>
                  {signUpStateLabel(o, tz)}
                </Pill>
              </td>
              <td className="text-right" onClick={(e) => e.stopPropagation()}>
                <OfferingAction offering={o} base={base} />
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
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
  const [, setSearchParams] = useQueuedSearchParams();
  const setTerm = (id: string | null) =>
    setSearchParams(
      (prev) => {
        if (id === null) prev.delete("term");
        else prev.set("term", id);
        return prev;
      },
      { replace: true, preventScrollReset: true },
    );
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 300 });
  const [typeParam, setTypeParam] = useSearchParamState("type");
  const types = TYPES.map((t) => t.value).filter((t) => typeParam.split(",").includes(t));
  const setTypes = (next: OfferingType[]) => setTypeParam(next.join(","));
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
    if (termChanged) setTerm(null);
  };

  return (
    <div className="flex flex-col gap-5">
      {title && <PageTitle hidden>{title}</PageTitle>}

      <OfferingFilters
        search={{ value: query, onChange: setQuery, placeholder: "Search by course name" }}
        count={filterCountText(shown.length, offerings.length, ["course", "courses"])}
        types={types}
        onTypesChange={setTypes}
        terms={terms}
        termId={selectedTerm}
        defaultTerm={defaultTerm}
        onTermChange={setTerm}
        end={<ViewToggle value={view} onChange={setView} />}
      />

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
            <NoResults title="No offerings match" onClear={clearAll}>
              Nothing fits the search and filters.
            </NoResults>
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
