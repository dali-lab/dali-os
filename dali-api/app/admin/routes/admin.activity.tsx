import { DottedName } from "~/components/ui/DottedName";
import { formatTimeOnly } from "~/lib/display";
import { Bot, CalendarRange, FileText, Layers, ScrollText, User } from "lucide-react";
import { FilterBar, choiceFilter, dateRangeFilter, filterCountText } from "~/components/FilterBar";
import { useQueuedSearchParams } from "~/hooks/useQueuedSearchParams";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { Link, redirect, useLoaderData } from "react-router";
import { useMemo, useState } from "react";
import type { Route } from "./+types/admin.activity";
import { AdminSectionHeader, adminHandle } from "~/admin/adminNav";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore, isAdmin } from "~/lib/roles";
import { cn } from "~/lib/cn";
import { AUDIT_ACTIONS, AUDIT_AREAS, auditAreaOf } from "~/lib/audit-actions";
import { resolveAuditTargets, type ResolvedTarget } from "~/lib/audit-targets";
import { APPLICATION_TZ, APPLICATION_TZ_LABEL, getZonedYMD, zonedDayLabel } from "~/lib/timezone";
import {
  parseAuditFilters,
  buildAuditWhere,
  resolveAuditTextFilters,
  activeFilterParams,
  hasAnyFilter,
} from "~/lib/audit-query";
import { ChevronDown, ChevronUp, type LucideIcon } from "lucide-react";
import { PagerLinks } from "~/components/ui/Pager";
import { offsetPage, offsetWindow, parsePageParam } from "~/lib/pagination";
import { InfoTip } from "~/components/ui/floating";
import { useOsChrome } from "~/components/os-chrome";
import { Pill } from "~/admin/components/console-ui";
import { ActivityEmpty } from "~/admin/components/AdminEmptyStates";
import {
  AuditActorAvatar,
  AuditActorName,
  ShortId,
  auditPersonName,
  type AuditPerson,
} from "~/admin/components/AuditActor";
import { loadPeopleById } from "~/admin/lib/people.server";
import { IconButton } from "~/components/ui/IconButton";

export const handle = adminHandle("audit-log");

export const meta: Route.MetaFunction = () => [{ title: "Audit log · Admin · DALI OS" }];

const PAGE_SIZE = 50;

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub))) return redirect("/");

  const url = new URL(request.url);
  const oldPerson = url.searchParams.get("person");
  if (oldPerson !== null) {
    url.searchParams.delete("person");
    url.searchParams.set("q", oldPerson);
    return redirect(`${url.pathname}${url.search}`);
  }
  const page = parsePageParam(url.searchParams.get("page"));
  const filters = parseAuditFilters(url.searchParams, { hideMcpReads: true });
  const baseWhere = buildAuditWhere(filters);
  const textPatch = await resolveAuditTextFilters(prisma, filters);
  const where = { ...baseWhere, ...textPatch };

  // One extra row detects a next page; count() over a large AuditLog is expensive.
  const rows = await prisma.auditLog.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...offsetWindow(page, PAGE_SIZE),
  });

  const { items: entries, hasNext } = offsetPage(rows, PAGE_SIZE);

  const ids = new Set<string>();
  for (const e of entries) {
    if (e.userId) ids.add(e.userId);
    if (e.targetId) ids.add(e.targetId);
  }
  const userById = await loadPeopleById(prisma, ids);

  const resolvedTargets = await resolveAuditTargets(
    prisma,
    entries.filter((e) => e.targetId && !userById.has(e.targetId)),
  );

  const admin = await isAdmin(auth.user.sub);
  return {
    now: new Date().toISOString(),
    page,
    hasNext,
    filters,
    anyFilter: hasAnyFilter(filters),
    actions: AUDIT_ACTIONS,
    areas: AUDIT_AREAS,
    isAdmin: admin,
    entries: entries.map((e) => ({
      id: e.id,
      createdAt: e.createdAt.toISOString(),
      action: e.action,
      actor: e.userId ? (userById.get(e.userId) ?? null) : null,
      actorId: e.userId,
      target: e.targetId ? (userById.get(e.targetId) ?? null) : null,
      resolvedTarget: e.targetId ? (resolvedTargets.get(e.targetId) ?? null) : null,
      targetId: e.targetId,
      metadata: e.metadata,
      ip: e.ip,
    })),
  };
}


// A missing userId means an unauthenticated request (token validation failure,
// etc.), and "system" is the meaningful label.
function displayTarget(
  u: AuditPerson | null,
  resolved: ResolvedTarget | null,
  targetId: string | null,
) {
  if (u) return <span className="text-foreground">{auditPersonName(u)}</span>;
  if (resolved?.href) {
    return (
      <Link to={resolved.href} className="text-foreground hover:text-os-accent-ink hover:underline">
        {resolved.label}
      </Link>
    );
  }
  if (resolved) return <span className="text-foreground">{resolved.label}</span>;
  return targetId ? <ShortId id={targetId} /> : <span className="text-os-muted">—</span>;
}

function groupByDay<T extends { createdAt: string }>(
  entries: T[],
  now: Date,
): Array<{ dayKey: string; label: string; items: T[] }> {
  const groups: Array<{ dayKey: string; label: string; items: T[] }> = [];
  const seen = new Map<string, number>();
  for (const e of entries) {
    const { year, month, day } = getZonedYMD(new Date(e.createdAt), APPLICATION_TZ);
    const key = `${year}-${month}-${day}`;
    if (!seen.has(key)) {
      seen.set(key, groups.length);
      groups.push({
        dayKey: key,
        label: zonedDayLabel(e.createdAt, now, APPLICATION_TZ, {
          month: "short",
          day: "numeric",
          year: "numeric",
        }),
        items: [],
      });
    }
    groups[seen.get(key)!].items.push(e);
  }
  return groups;
}

type EntryRow = ReturnType<typeof useLoaderData<typeof loader>>["entries"][number];

function TimelineEntry({ e, areaLabel }: { e: EntryRow; areaLabel: string }) {
  const [open, setOpen] = useState(false);
  const hasDetail = !!(e.metadata || e.ip);
  const time = formatTimeOnly(e.createdAt);

  return (
    <li>
      <div className="flex items-center gap-3 rounded-os-item px-4 py-3 transition-colors hover:bg-os-card-hover">
        <AuditActorAvatar actor={e.actor} actorId={e.actorId} />
        <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground wrap-anywhere">
          <AuditActorName actor={e.actor} actorId={e.actorId} />
          <span className="rounded-md bg-muted/70 px-1.5 py-0.5 font-mono text-xs text-foreground">
            <DottedName name={e.action} />
          </span>
          {(e.target || e.targetId) && (
            <span className="flex min-w-0 items-center gap-1">
              <span className="text-os-muted">→</span>
              {displayTarget(e.target, e.resolvedTarget, e.targetId)}
            </span>
          )}
        </p>
        <span className="hidden sm:block">
          <Pill>{areaLabel}</Pill>
        </span>
        <time
          dateTime={e.createdAt}
          className="w-16 shrink-0 text-right text-xs tabular-nums text-os-muted"
        >
          {time}
        </time>
        {hasDetail ? (
          <IconButton
            label={open ? "Hide details" : "Show details"}
            icon={open ? ChevronUp : ChevronDown}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          />
        ) : (
          <span className="w-7 shrink-0" aria-hidden />
        )}
      </div>
      {open && hasDetail && (
        <div className="mb-2 ml-[60px] mr-4 space-y-2 rounded-os-item bg-popover p-3 border border-border">
          {e.metadata && (
            <pre className="whitespace-pre-wrap break-all font-mono text-xs leading-relaxed text-muted-foreground">
              {JSON.stringify(e.metadata, null, 2)}
            </pre>
          )}
          {e.ip && <p className="font-mono text-xs text-os-muted">IP: {e.ip}</p>}
        </div>
      )}
    </li>
  );
}

export default function AdminConsoleActivity() {
  const { page, hasNext, filters, anyFilter, actions, areas, entries, now } =
    useLoaderData<typeof loader>();
  const { panel } = useOsChrome();
  const [, setSearchParams] = useQueuedSearchParams();
  const [person, setPerson] = useSearchParamState("q", { debounceMs: 300, resets: "page" });
  const patch = (next: Partial<Record<string, string>>) =>
    setSearchParams((prev) => {
      for (const [key, value] of Object.entries(next)) {
        if (value) prev.set(key, value);
        else prev.delete(key);
      }
      prev.delete("page");
      return prev;
    });
  const areaLabelOf = useMemo(() => new Map(areas.map((a) => [a.value, a.label])), [areas]);

  const clearAll = () => patch({ area: "", action: "", from: "", to: "", mcpReads: "", userId: "", targetId: "" });

  const recordEntry = entries.find((e) => e.targetId === filters.targetId);
  const actorEntry = entries.find((e) => e.actorId === filters.userId);
  const linkedFilter = (key: "targetId" | "userId", label: string, icon: LucideIcon, name: string | undefined) => {
    const id = filters[key];
    if (!id) return [];
    return [
      choiceFilter({
        key,
        label,
        icon,
        value: id,
        options: [{ value: id, label: name ?? `${id.slice(0, 8)}…` }],
        onChange: (next) => patch({ [key]: next ?? "" }),
      }),
    ];
  };

  function pageHref(nextPage: number): string {
    const params = activeFilterParams(filters);
    if (nextPage > 1) params.set("page", String(nextPage));
    const qs = params.toString();
    return qs ? `?${qs}` : "?";
  }

  const groups = groupByDay(entries, new Date(now));

  return (
    <div className="flex flex-col gap-6">
      <AdminSectionHeader section="insights" />

      <FilterBar
        search={{ value: person, onChange: setPerson, placeholder: "Search by person, ID or IP", label: "Person or IP" }}
        columns={[
          choiceFilter({
            key: "area",
            label: "Area",
            icon: Layers,
            value: filters.area ?? null,
            options: areas,
            onChange: (area) => patch({ area: area ?? "" }),
          }),
          choiceFilter({
            key: "action",
            label: "Action",
            icon: ScrollText,
            value: filters.action ?? null,
            options: actions.map((a) => ({ value: a, label: a })),
            onChange: (action) => patch({ action: action ?? "" }),
          }),
          dateRangeFilter({
            key: "date",
            label: "Date",
            icon: CalendarRange,
            from: filters.from ?? "",
            to: filters.to ?? "",
            onChange: patch,
          }),
          choiceFilter({
            key: "mcpReads",
            label: "MCP reads",
            icon: Bot,
            value: filters.mcpReads ? "1" : null,
            options: [{ value: "1", label: "Included" }],
            onChange: (next) => patch({ mcpReads: next ?? "" }),
          }),
          ...linkedFilter(
            "targetId",
            "Record",
            FileText,
            recordEntry?.target ? auditPersonName(recordEntry.target) : recordEntry?.resolvedTarget?.label,
          ),
          ...linkedFilter("userId", "Done by", User, actorEntry?.actor ? auditPersonName(actorEntry.actor) : undefined),
        ]}
        onClearAll={clearAll}
        count={filterCountText(entries.length, entries.length, ["entry on this page", "entries on this page"])}
        end={
          <InfoTip content={`A person matches as the one who acted or the one it was done to. An IP address matches requests from it; a partial one like 129.170 matches the range. Times are in ${APPLICATION_TZ_LABEL}.`} />
        }
      />

      {entries.length === 0 ? (
        <div className={panel}>
          <ActivityEmpty anyFilter={Boolean(anyFilter)} onClear={() => { clearAll(); setPerson(""); }} />
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {groups.map(({ dayKey, label: dayLabel, items }) => (
            <section key={dayKey} className="flex flex-col gap-2" aria-label={dayLabel}>
              <h2 className="px-1 text-sm font-semibold text-muted-foreground">{dayLabel}</h2>
              <ol className={cn(panel, "p-2")}>
                {items.map((e) => {
                  const area = auditAreaOf(e.action);
                  return <TimelineEntry key={e.id} e={e} areaLabel={areaLabelOf.get(area) ?? area} />;
                })}
              </ol>
            </section>
          ))}
        </div>
      )}

      <PagerLinks page={page} hasNext={hasNext} hrefFor={pageHref} label="Audit log pagination" endLabel="End of log" />
    </div>
  );
}
