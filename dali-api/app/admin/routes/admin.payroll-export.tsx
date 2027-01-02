import { PersonLabel, type PersonOption } from "~/components/ui/PersonPicker";
import { resolvePhotoUrl } from "~/lib/photo";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { Notice } from "~/components/ui/Notice";
import { Table } from "~/components/ui/Table";
import { ChartNoAxesColumnIncreasing, Layers } from "lucide-react";
import { FilterBar, listFilter } from "~/components/FilterBar";
import { StatusCounts } from "~/components/StatusCounts";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ShouldRevalidateFunctionArgs } from "react-router";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import { useSearchParamChoice } from "~/hooks/useSearchParamState";
import {
  redirect,
  useFetcher,
  useLoaderData,
  useSearchParams,
  useSubmit,
} from "react-router";
import type { Route } from "./+types/admin.payroll-export";
import { AdminSectionHeader, adminHandle } from "~/admin/adminNav";
import { Pill } from "~/admin/components/console-ui";
import { PayrollEmpty } from "~/admin/components/AdminEmptyStates";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isAdmin, currentTermMemberWhere } from "~/lib/roles";
import { MEMBER_LIST_ORDER_BY } from "~/lib/prisma-shapes";
import { fullName } from "~/lib/display";
import { logAuditEvent } from "~/lib/audit";
import { Download, Plus, Trash2 } from "lucide-react";
import { Checkbox } from "~/components/ui/Checkbox";
import { useDialog } from "~/components/ui/dialog";
import { Popover, Tooltip, InfoTip } from "~/components/ui/floating";
import { SearchInput } from "~/components/ui/SearchInput";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { TermPicker } from "~/components/TermPicker";
import { ALL_LEVELS, isLevel } from "~/lib/level";
import {
  buildPayrollRows,
  listCoreCandidates,
  listInstructorCandidates,
  listTechnigalaCandidates,
  listTermDomains,
  pickDefaultTermId,
  type PayrollRow,
  type RoleCandidate,
} from "~/admin/lib/payroll-export";
import { Button, buttonClasses } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";

type AddableMember = { id: string; name: string; netId: string | null; photoUrl: string | null };

function parseCsvParam(raw: string | null): string[] {
  if (!raw) return [];
  return [...new Set(raw.split(",").map((s) => s.trim()).filter(Boolean))];
}

export const handle = adminHandle("hire-setup");

export const meta: Route.MetaFunction = () => [
  { title: "Hire setup · Admin · DALI OS" },
];

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isAdmin(auth.user.sub))) return redirect("/admin/members");

  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const userId = String(form.get("userId") ?? "");
  const termId = String(form.get("termId") ?? "");
  if (!userId || !termId) {
    return Response.json({ ok: false, error: "Missing userId or termId" }, { status: 400 });
  }

  if (intent === "add-technigala") {
    // Idempotent: a double-click or stale board shouldn't 500 on the unique key.
    await prisma.technigalaAssignment.upsert({
      where: { userId_termId: { userId, termId } },
      update: {},
      create: { userId, termId, createdById: auth.user.sub },
    });
  } else if (intent === "remove-technigala") {
    await prisma.technigalaAssignment.deleteMany({ where: { userId, termId } });
  } else {
    return Response.json({ ok: false, error: "Unknown intent" }, { status: 400 });
  }

  await logAuditEvent({
    action: `payroll.technigala.${intent === "add-technigala" ? "add" : "remove"}`,
    userId: auth.user.sub,
    targetId: userId,
    metadata: { termId },
    request,
  });

  return Response.json({ ok: true });
}

// The role view is client side; term and the domain and level pills scope the loader.
export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return skipClientOnlySearchChange(args, ["term", "domain", "level"]);
}

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isAdmin(auth.user.sub))) return redirect("/admin/members");

  const url = new URL(request.url);
  const requestedTermId = url.searchParams.get("term");
  const selectedDomainIds = parseCsvParam(url.searchParams.get("domain"));
  const selectedLevels = parseCsvParam(url.searchParams.get("level")).filter(isLevel);

  const terms = await prisma.term.findMany({
    orderBy: { sortKey: "desc" },
    select: { id: true, code: true, startDate: true, endDate: true },
  });

  const selectedTermId =
    (requestedTermId && terms.some((t) => t.id === requestedTermId)
      ? requestedTermId
      : pickDefaultTermId(terms));
  const selectedTerm = terms.find((t) => t.id === selectedTermId);

  if (!selectedTerm) {
    return {
      terms: [],
      selectedTermId: null,
      projectRows: [] as PayrollRow[],
      coreCandidates: [] as RoleCandidate[],
      instructorCandidates: [] as RoleCandidate[],
      technigalaCandidates: [] as RoleCandidate[],
      addableMembers: [] as AddableMember[],
      termDomains: [] as { id: string; displayName: string }[],
      selectedDomainIds,
      selectedLevels,
      isAdmin: true,
    };
  }

  const [projectRows, coreCandidates, instructorCandidates, technigalaCandidates, termDomains, addableMembers] =
    await Promise.all([
      buildPayrollRows(selectedTerm.id, {
        domainIds: selectedDomainIds,
        levels: selectedLevels,
      }),
      listCoreCandidates(selectedTerm.id),
      listInstructorCandidates(selectedTerm.id),
      listTechnigalaCandidates(selectedTerm.id),
      listTermDomains(selectedTerm.id),
      // Payroll runs on a recent term, so "who could work Technigala" is the
      // live membership rather than the selected term's roster.
      (async (): Promise<AddableMember[]> => {
        const where = await currentTermMemberWhere();
        const users = await prisma.user.findMany({
          where,
          orderBy: MEMBER_LIST_ORDER_BY,
          select: { id: true, firstName: true, lastName: true, netId: true, photoUrl: true },
        });
        return Promise.all(
          users.map(async (u) => ({
            id: u.id,
            name: fullName(u),
            netId: u.netId,
            photoUrl: await resolvePhotoUrl(u.photoUrl),
          })),
        );
      })(),
    ]);

  const now = new Date();
  const currentTermId =
    terms.find((t) => t.startDate <= now && now <= t.endDate)?.id ?? null;

  return {
    terms: terms.map((t) => ({ id: t.id, code: t.code, isCurrent: t.id === currentTermId })),
    selectedTermId: selectedTerm.id,
    selectedTermCode: selectedTerm.code,
    projectRows,
    coreCandidates,
    instructorCandidates,
    technigalaCandidates,
    addableMembers,
    termDomains,
    selectedDomainIds,
    selectedLevels,
    isAdmin: true,
  };
}

type Role = "Project" | "Core" | "Instructor" | "Technigala";
const ROLE_VIEWS = ["all", "Project", "Core", "Instructor", "Technigala"] as const satisfies readonly ("all" | Role)[];
type RoleView = (typeof ROLE_VIEWS)[number];

type HireRow = {
  key: string;
  role: Role;
  /** Set for the opt-in roles, whose inclusion is a checkbox. */
  userId: string | null;
  netId: string;
  name: string;
  detail: string;
  jobId: string;
  wage: string;
  hireStart: string;
  hireEnd: string;
  chartStringType: string;
  chartString: string;
  warnings: string[];
};

const ROLE_LABEL: Record<Role, string> = {
  Project: "Project",
  Core: "Core",
  Instructor: "Instructor",
  Technigala: "Technigala",
};

const TECHNIGALA_JOB_ID = "8274";

function candidateRow(role: Exclude<Role, "Project">, c: RoleCandidate): HireRow {
  return {
    key: `${role}-${c.userId}`,
    role,
    userId: c.userId,
    netId: c.netId ?? "",
    name: `${c.firstName} ${c.lastName}`.trim(),
    detail: role === "Technigala" ? "" : c.subtitle,
    jobId: role === "Technigala" ? TECHNIGALA_JOB_ID : "",
    wage: "",
    hireStart: "",
    hireEnd: "",
    chartStringType: "",
    chartString: "",
    warnings: c.netId ? [] : ["User missing NetID"],
  };
}

function toggleIn(set: Set<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export default function PayrollExport() {
  const data = useLoaderData<typeof loader>();
  return <HireSetup key={data.selectedTermId} data={data} />;
}

function HireSetup({ data }: { data: ReturnType<typeof useLoaderData<typeof loader>> }) {
  const [searchParams] = useSearchParams();
  const submit = useSubmit();
  const fetcher = useFetcher();
  const dialog = useDialog();
  const { panel, bodyText } = useOsChrome();
  const [view, setView] = useSearchParamChoice<RoleView>("role", ROLE_VIEWS, "all");

  // Every candidate starts checked: admins uncheck people who didn't work the
  // term (Summer is the main case). Not persisted across reloads.
  const [coreSelected, setCoreSelected] = useState<Set<string>>(
    () => new Set(data.coreCandidates.map((c) => c.userId)),
  );
  const [instructorSelected, setInstructorSelected] = useState<Set<string>>(
    () => new Set(data.instructorCandidates.map((c) => c.userId)),
  );

  // Technigala's roster changes in place (add/remove revalidates without a
  // remount), so reconcile the selection when it changes: keep prior state for
  // hires still here, default a new hire to checked, drop removed hires.
  const technigalaHires = data.technigalaCandidates;
  const [technigalaSelected, setTechnigalaSelected] = useState<Set<string>>(
    () => new Set(technigalaHires.map((c) => c.userId)),
  );
  const prevTechIdsRef = useRef<Set<string>>(new Set(technigalaHires.map((c) => c.userId)));
  useEffect(() => {
    const ids = technigalaHires.map((c) => c.userId);
    setTechnigalaSelected((prev) => {
      const next = new Set<string>();
      for (const id of ids) {
        if (!prevTechIdsRef.current.has(id) || prev.has(id)) next.add(id);
      }
      return next;
    });
    prevTechIdsRef.current = new Set(ids);
  }, [technigalaHires]);

  const hiredIds = useMemo(() => new Set(technigalaHires.map((h) => h.userId)), [technigalaHires]);
  const addable = useMemo(
    () =>
      data.addableMembers
        .filter((m) => !hiredIds.has(m.id))
        .map((m): PersonOption => ({ id: m.id, name: m.name, photoUrl: m.photoUrl, secondary: m.netId })),
    [data.addableMembers, hiredIds],
  );

  if (!data.selectedTermId) {
    return (
      <div className="flex flex-col gap-6">
        <AdminSectionHeader section="hire-setup" />
        <div className={panel}>
          <PayrollEmpty title="No terms found">Seed terms before generating a payroll export.</PayrollEmpty>
        </div>
      </div>
    );
  }

  const {
    terms,
    selectedTermId,
    projectRows,
    coreCandidates,
    instructorCandidates,
    termDomains,
    selectedDomainIds,
    selectedLevels,
 } = data;
  const selectedTermCode = "selectedTermCode" in data ? data.selectedTermCode : "";

  const selection: Record<Exclude<Role, "Project">, { set: Set<string>; setter: (s: Set<string>) => void; total: number }> = {
    Core: { set: coreSelected, setter: setCoreSelected, total: coreCandidates.length },
    Instructor: { set: instructorSelected, setter: setInstructorSelected, total: instructorCandidates.length },
    Technigala: { set: technigalaSelected, setter: setTechnigalaSelected, total: technigalaHires.length },
  };

  const rows: HireRow[] = [
    ...projectRows.map((r, i) => ({
      key: `Project-${i}`,
      role: "Project" as const,
      userId: null,
      netId: r.netId,
      name: `${r.firstName} ${r.lastName}`.trim(),
      detail: [r.domain, r.level].filter(Boolean).join(" · "),
      jobId: r.jobId,
      wage: r.hourlyWage,
      hireStart: r.hireStart,
      hireEnd: r.hireEnd,
      chartStringType: r.chartStringType,
      chartString: r.chartString,
      warnings: r.warnings,
    })),
    ...coreCandidates.map((c) => candidateRow("Core", c)),
    ...instructorCandidates.map((c) => candidateRow("Instructor", c)),
    ...technigalaHires.map((c) => candidateRow("Technigala", c)),
  ];

  const isIncluded = (r: HireRow) =>
    r.role === "Project" || (r.userId !== null && selection[r.role].set.has(r.userId));
  const visible = view === "all" ? rows : rows.filter((r) => r.role === view);
  const showActions = visible.some((r) => r.role === "Technigala");
  const flagged = rows.filter((r) => isIncluded(r) && r.warnings.length > 0);

  const filterActive = selectedDomainIds.length > 0 || selectedLevels.length > 0;
  const filterSummary = [
    termDomains
      .filter((d) => selectedDomainIds.includes(d.id))
      .map((d) => d.displayName)
      .join(", "),
    selectedLevels.join(", "),
  ]
    .filter(Boolean)
    .join(" · ");

  const totalRows =
    projectRows.length + coreSelected.size + instructorSelected.size + technigalaSelected.size;

  const csvParams = new URLSearchParams({ term: selectedTermId });
  if (selectedDomainIds.length > 0) csvParams.set("domain", selectedDomainIds.join(","));
  if (selectedLevels.length > 0) csvParams.set("level", selectedLevels.join(","));
  if (coreSelected.size > 0) csvParams.set("core", [...coreSelected].join(","));
  if (instructorSelected.size > 0) csvParams.set("instructor", [...instructorSelected].join(","));
  if (technigalaSelected.size > 0) csvParams.set("technigala", [...technigalaSelected].join(","));
  const csvHref = `/admin/payroll-export.csv?${csvParams.toString()}`;

  function setCsvParam(key: "domain" | "level", values: string[]) {
    const params = new URLSearchParams(searchParams);
    if (values.length > 0) params.set(key, values.join(","));
    else params.delete(key);
    submit(params, { method: "get" });
  }

  function clearParams(...keys: string[]) {
    const params = new URLSearchParams(searchParams);
    for (const key of keys) params.delete(key);
    submit(params, { method: "get" });
  }

  function addTechnigala(userId: string) {
    if (!userId) return;
    fetcher.submit({ intent: "add-technigala", userId, termId: selectedTermId! }, { method: "post" });
  }

  async function removeTechnigala(userId: string, name: string) {
    const ok = await dialog.confirm({
      title: `Remove ${name} from Technigala?`,
      description:
        "Their Technigala hours drop off this payroll export. You can add them back from the picker.",
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (!ok) return;
    fetcher.submit({ intent: "remove-technigala", userId, termId: selectedTermId! }, { method: "post" });
  }

  const optIn = view === "Core" || view === "Instructor" || view === "Technigala" ? selection[view] : null;
  const optInAll = optIn ? optIn.total > 0 && optIn.set.size === optIn.total : false;
  const optInIds = (role: Exclude<Role, "Project">) =>
    rows.filter((r) => r.role === role).map((r) => r.userId!);

  const emptyLabel: Record<RoleView, { title: string; body?: string }> = {
    all: { title: "No hires for this term" },
    Project: { title: "No project assignments for this term" },
    Core: { title: "No Core assignments for this term" },
    Instructor: { title: "No Instructor assignments for this term" },
    Technigala: {
      title: "No Technigala hires for this term",
      body: "Add lab members with New Technigala hire.",
    },
  };
  const emptyState = emptyLabel[view];

  return (
    <div className="flex flex-col gap-6">
      <AdminSectionHeader section="hire-setup" />
      <div className="flex flex-col gap-4">
        <FilterBar
          lead={
            <TermPicker
              terms={terms}
              selected={selectedTermId}
              includeAll={false}
              replace
              clearOnChange={["domain", "level"]}
            />
          }
          columns={[
            ...(termDomains.length > 0
              ? [
                  listFilter({
                    key: "domain",
                    label: "Domain",
                    icon: Layers,
                    values: selectedDomainIds,
                    options: termDomains.map((d) => ({ value: d.id, label: d.displayName })),
                    onChange: (next) => setCsvParam("domain", next),
                  }),
                ]
              : []),
            listFilter({
              key: "level",
              label: "Level",
              icon: ChartNoAxesColumnIncreasing,
              values: selectedLevels,
              options: ALL_LEVELS.map((l) => ({ value: l, label: l })),
              onChange: (next) => setCsvParam("level", next),
            }),
          ]}
          onClearAll={() => clearParams("role", "domain", "level")}
          end={
            <>
              {optIn &&
            optIn.total > 0 && (
              <span className="flex items-center gap-3 text-sm text-muted-foreground">
                <span className="tabular-nums">
                  {optIn.set.size} of {optIn.total} included
                </span>
                <Button
                  variant="secondary"
                  onClick={() => optIn.setter(optInAll ? new Set() : new Set(optInIds(view as Exclude<Role, "Project">)))}
                >
                  {optInAll ? "Uncheck all" : "Check all"}
                </Button>
              </span>
            )}
              <a href={csvHref} download data-discover="false" className={buttonClasses("secondary")}>
                <Download className="size-icon" aria-hidden /> Export CSV
              </a>
              <TechnigalaPicker people={addable} onPick={addTechnigala} />
            </>
          }
        />
        <StatusCounts<Role>
          label="Role"
          counts={[
            { value: "Project", label: "Projects", count: projectRows.length },
            { value: "Core", label: "Core", count: coreCandidates.length },
            { value: "Instructor", label: "Instructors", count: instructorCandidates.length },
            { value: "Technigala", label: "Technigala", count: technigalaHires.length },
          ]}
          value={view === "all" ? null : view}
          onChange={(next) => setView(next ?? "all")}
        />
        <p className={cn(bodyText, "flex flex-wrap items-center gap-1.5")}>
          <span>
            <span className="tabular-nums text-foreground">{totalRows}</span>{" "}
            {totalRows === 1 ? "row" : "rows"} in the export: {projectRows.length} project,{" "}
            {coreSelected.size} Core, {instructorSelected.size} Instructors, {technigalaSelected.size} Technigala.
          </span>
          <InfoTip content="Project assignments are always included. Core, Instructors and Technigala are opt in per person: uncheck anyone not working this term. The trash icon removes a Technigala hire. Supervisors and anticipated hours per week are constants; phone, term and max-hours columns are blank per the payroll spec." />
        </p>
      </div>

      {flagged.length > 0 && (
        <Notice tone="warning" role="alert">
          
          <p>
            {flagged.length} {flagged.length === 1 ? "row" : "rows"} with missing data. Export still works, but
            check {flagged.length === 1 ? "it" : "them"} first:{" "}
            {flagged
              .slice(0, 6)
              .map((r) => `${r.name || r.netId} (${r.warnings.join("; ")})`)
              .join(", ")}
            {flagged.length > 6 ? `, and ${flagged.length - 6} more` : ""}.
          </p>
        </Notice>
      )}

      <div className="flex flex-col gap-3">
        {filterActive && (
          <p className="text-xs text-muted-foreground">
            Project assignments narrowed to <strong className="text-foreground">{filterSummary}</strong>. Core,
            Instructor and Technigala selections are unaffected, so check them to include those people too (for example
            PMs plus Core).
          </p>
        )}

        <div className="overflow-hidden rounded-os-card border border-border bg-card">
          {visible.length === 0 && view === "Project" && filterActive ? (
            <NoResults title="No project assignments match" onClear={() => clearParams("domain", "level")} />
          ) : visible.length === 0 ? (
            <PayrollEmpty title={emptyState.title}>{emptyState.body}</PayrollEmpty>
          ) : (
            <Table dense card={false} minWidth={960}>
              <thead>
                <tr>
                  <th className="w-10">
                    <span className="sr-only">Include</span>
                  </th>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Domain, level or title</th>
                  <th>Job ID</th>
                  <th className="text-right">Wage</th>
                  <th>Hire dates</th>
                  <th>Chart string</th>
                  <th>Status</th>
                  {showActions && (
                    <th className="w-12">
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const included = isIncluded(r);
                  return (
                    <tr key={r.key} className={cn(!included && "opacity-50")}>
                      <td>
                        {r.role === "Project" ? (
                          <Tooltip content="Project assignments are always included">
                            <span className="inline-flex">
                              <Checkbox tone="os" checked disabled readOnly aria-label={`${r.name} is always included`} />
                            </span>
                          </Tooltip>
                        ) : (
                          <Checkbox
                            tone="os"
                            checked={included}
                            onChange={() => {
                              const sel = selection[r.role as Exclude<Role, "Project">];
                              sel.setter(toggleIn(sel.set, r.userId!));
                            }}
                            aria-label={`Include ${r.name} in payroll export`}
                          />
                        )}
                      </td>
                      <td>
                        <p className="whitespace-nowrap font-semibold text-foreground">{r.name || "—"}</p>
                        <p className="font-mono text-xs text-os-muted">{r.netId || "—"}</p>
                      </td>
                      <td className="text-muted-foreground">{ROLE_LABEL[r.role]}</td>
                      <td className="max-w-[14rem] text-muted-foreground">{r.detail || "—"}</td>
                      <td className="font-mono text-foreground">{r.jobId || "—"}</td>
                      <td className="text-right text-foreground">
                        {r.wage ? `$${r.wage}` : "—"}
                      </td>
                      <td className="whitespace-nowrap tabular-nums text-muted-foreground">
                        {r.hireStart ? (
                          <>
                            <span className="block">{r.hireStart}</span>
                            <span className="block text-xs text-os-muted">to {r.hireEnd}</span>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        {r.chartString ? (
                          <>
                            <p className="whitespace-nowrap font-mono text-xs text-foreground">{r.chartString}</p>
                            {r.chartStringType && <p className="text-xs text-os-muted">{r.chartStringType}</p>}
                          </>
                        ) : (
                          <span className="text-os-muted">—</span>
                        )}
                      </td>
                      <td className="min-w-[10rem]">
                        {!included ? (
                          <Pill tone="idle">Skipped</Pill>
                        ) : r.warnings.length > 0 ? (
                          <div className="flex flex-col items-start gap-1">
                            {r.warnings.map((w) => (
                              <Tooltip key={w} content={w}>
                                <span className="inline-grid max-w-[11rem]">
                                  <Pill tone="warn">
                                    <span className="truncate">{w}</span>
                                  </Pill>
                                </span>
                              </Tooltip>
                            ))}
                          </div>
                        ) : (
                          <Pill tone="ok">Ready</Pill>
                        )}
                      </td>
                      {showActions && (
                      <td className="text-right">
                        {r.role === "Technigala" && (
                          <IconButton
                            label={`Remove ${r.name} from Technigala`}
                            tooltip="Remove from Technigala"
                            icon={Trash2}
                            tone="destructive"
                            onClick={() => void removeTechnigala(r.userId!, r.name)}
                          />
                        )}
                      </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </div>
      </div>
    </div>
  );
}

function TechnigalaPicker({
  people,
  onPick,
}: {
  people: PersonOption[];
  onPick: (userId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const matches = q ? people.filter((p) => `${p.name} ${p.secondary ?? ""}`.toLowerCase().includes(q)) : people;
  return (
    <Popover
      align="right"
      ariaLabel="Add a Technigala hire"
      trigger={
        <button type="button" className={buttonClasses("primary")}>
          <Plus className="size-icon" aria-hidden /> New Technigala hire
        </button>
      }
    >
      {(close) => (
        <div className="flex w-72 flex-col gap-1">
          <SearchInput
            size="sm"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search lab members"
            aria-label="Find a lab member"
            autoFocus
          />
          <ul className="max-h-72 overflow-y-auto">
            {matches.length === 0 ? (
              <li className="px-2.5 py-2 text-sm text-os-muted">
                {people.length === 0 ? "Everyone eligible is already hired." : "No matches"}
              </li>
            ) : (
              matches.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onPick(p.id);
                      setQuery("");
                      close();
                    }}
                    className="flex w-full rounded-lg px-2.5 py-2 text-left text-sm text-foreground transition-colors hover:bg-muted"
                  >
                    <PersonLabel {...p} />
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </Popover>
  );
}
