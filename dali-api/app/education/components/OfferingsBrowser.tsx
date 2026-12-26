import { TermPicker } from "~/components/TermPicker";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import type { CardColor } from "~/components/cover/CoverPattern";
import { CoverCard } from "~/components/ui/CoverCard";
import { Table } from "~/components/ui/Table";
import { PageTitle } from "~/components/PageTitle";
import { useQueuedSearchParams } from "~/hooks/useQueuedSearchParams";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { useMemo, type ComponentProps } from "react";
import { Link, useNavigate } from "react-router";
import { Check, Shapes } from "lucide-react";
import type { OfferingType } from "~/education/lib/offering-type";
import { holdsAPlace, manageCoursePath } from "~/education/lib/studio-model";
import { OfferingTypeTile } from "~/education/components/OfferingTypeTile";
import { OfferingCoverArt } from "~/education/components/OfferingCover";
import { filterCountText } from "~/components/FilterBar";
import { ColumnFilters, type FilterColumn } from "~/projects/components/ColumnFilters";
import type { ColumnFilter } from "~/projects/lib/submission-filters";
import { ViewToggle, useViewPreference } from "~/components/ViewToggle";
import { buttonClasses } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { useOsChrome } from "~/components/os-chrome";
import { APPLICATION_TZ } from "~/lib/timezone";
import { UPCOMING, type TermOption } from "~/lib/terms.shared";
import { cn } from "~/lib/cn";
import { formatDateShort, formatDateTime, formatDateRange, termCodeLabel } from "~/lib/display";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export type BrowseOffering = {
  id: string;
  title: string;
  type: OfferingType;
  coverSrc: string | null;
  iconEmoji: string | null;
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

export function whenLabel(o: Pick<BrowseOffering, "startsAt" | "endsAt" | "sessionCount">, tz: string = APPLICATION_TZ) {
  if (!o.startsAt) return "Dates to be announced";
  const start = new Date(o.startsAt);
  const end = o.endsAt ? new Date(o.endsAt) : start;
  if (o.sessionCount <= 1 || formatDateShort(start, tz) === formatDateShort(end, tz)) return formatDateTime(start, tz);
  return formatDateRange(start, end, tz);
}

export function offeringFilterState(types: readonly OfferingType[]): ColumnFilter[] {
  return [
    ...(types.length ? [{ columnKey: "type", values: [...types] }] : []),
  ];
}

function OfferingFilters({
  types,
  onTypesChange,
  terms,
  termId,
  fullNames,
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
  fullNames: boolean;
  onTermChange: (id: string) => void;
}) {
  const columns = useMemo<FilterColumn[]>(
    () => [
      { key: "type", label: "Type", icon: Shapes, hideCounts: true, order: TYPES.map((t) => t.value), optionLabel: (v) => TYPES.find((t) => t.value === v)?.label ?? v },
    ],
    [],
  );
  return (
    <ColumnFilters
      columns={columns}
      rows={[]}
      filters={offeringFilterState(types)}
      onChange={(next) => {
        const values = (key: string) => next.find((f) => f.columnKey === key)?.values ?? [];
        onTypesChange(values("type") as OfferingType[]);
      }}
      shownCount={0}
      showCount={false}
      lead={<TermPicker terms={terms} selected={termId} onChange={onTermChange} includeUpcoming fullNames={fullNames} />}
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

export function signUpStateLabel(o: Pick<BrowseOffering, "signUpsOpen" | "opensAt">, tz: string = APPLICATION_TZ) {
  if (o.signUpsOpen) return "Open for sign-up";
  if (o.opensAt) return `Opens ${formatDateShort(o.opensAt, tz)}`;
  return "Closed";
}

type Base = "/education" | "/portal/education";

const termText = (o: BrowseOffering, base: Base) =>
  o.termCode && (base === "/portal/education" ? termCodeLabel(o.termCode) : o.termCode);

/** Opens the course as a person taking it, which for someone who runs it is not where Manage goes. */
const coursePath = (o: BrowseOffering, base: Base) =>
  `${base}/${o.id}${o.canManage && !holdsAPlace(o.myStatus) ? "?as=applicant" : ""}`;

function OfferingAction({ offering, base, block = false }: { offering: BrowseOffering; base: Base; block?: boolean }) {
  const width = block ? "w-full justify-center" : "";
  if (offering.canManage) {
    const mine = holdsAPlace(offering.myStatus);
    const manage = (
      <Link
        to={mine ? manageCoursePath(offering.id) : `/education/${offering.id}`}
        className={buttonClasses("secondary", "md", width)}
      >
        Manage
      </Link>
    );
    if (!mine) return manage;
    return (
      <div className={cn("flex items-center gap-2", block ? "w-full" : "justify-end")}>
        <OfferingAction offering={{ ...offering, canManage: false }} base={base} block={block} />
        {manage}
      </div>
    );
  }
  if (offering.myStatus === "Approved") {
    return (
      <Link to={`${base}/${offering.id}`} className={buttonClasses("primary", "md", width)}>
        Open course
      </Link>
    );
  }
  if (offering.signedUp) {
    return (
      <Link to={`${base}/${offering.id}`} className={buttonClasses("secondary", "md", width)}>
        <Check className="size-icon-sm" aria-hidden />
        {offering.myStatus === "Submitted"
          ? "In review"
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

const TYPE_COLOR: Record<OfferingType, CardColor> = { Miniseries: "forest", Workshop: "wine", Fellowship: "plum" };

function OfferingCard({ offering, base }: { offering: BrowseOffering; base: Base }) {
  const shared = {
    to: coursePath(offering, base),
    title: offering.title,
    status: <Pill dot={offering.signUpsOpen ? "done" : "unset"}>{signUpStateLabel(offering)}</Pill>,
    facts: [
      whenLabel(offering),
      offering.type,
      termText(offering, base),
      sessionsLabel(offering.sessionCount),
      ...offering.locations.slice(0, 1),
    ]
      .filter(Boolean)
      .join(", "),
    action: <OfferingAction offering={offering} base={base} block />,
  };
  if (offering.coverSrc) return <CoverCard {...shared} cover={<OfferingCoverArt src={offering.coverSrc} className="h-full" />} />;
  return (
    <CoverCard
      {...shared}
      variant="color"
      color={TYPE_COLOR[offering.type]}
      cover={<OfferingTypeTile type={offering.type} iconEmoji={offering.iconEmoji} size="cover" />}
    />
  );
}

function OfferingsTable({ offerings, base }: { offerings: BrowseOffering[]; base: Base }) {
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
              onClick={() => navigate(coursePath(o, base))}
              className="cursor-pointer"
            >
              <td>
                <Link
                  to={coursePath(o, base)}
                  onClick={(e) => e.stopPropagation()}
                  className="font-semibold text-foreground hover:underline"
                >
                  {o.title}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {[termText(o, base), o.type, sessionsLabel(o.sessionCount), ...o.locations.slice(0, 1)].filter(Boolean).join(", ")}
                </p>
              </td>
              <td className="text-muted-foreground">{whenLabel(o)}</td>
              <td>
                <Pill dot={o.signUpsOpen ? "done" : "unset"}>
                  {signUpStateLabel(o)}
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
        fullNames={base === "/portal/education"}
        onTermChange={setTerm}
        end={<ViewToggle value={view} onChange={setView} />}
      />

      {shown.length === 0 ? (
        <div className={chrome.panel}>
          {offerings.length === 0 ? (
            <EmptyState
              art="term-calendar"
              title={selectedTerm === UPCOMING ? "No upcoming courses" : "No courses this term"}
            >
              Pick another term to see what ran then.
            </EmptyState>
          ) : (
            <NoResults title="No courses match" onClear={clearAll}>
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
