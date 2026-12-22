import { useEffect, useMemo, useRef, useState } from "react";
import { canEditGroup } from "~/members/lib/group-access";
import {
  Form,
  redirect,
  useActionData,
  useLoaderData,
  useSearchParams,
} from "react-router";
import type { ShouldRevalidateFunctionArgs } from "react-router";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import type { Route } from "./+types/members";
import { requireAuth, redirectToPortalUnlessLabMember } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore } from "~/lib/roles";
import { canGrantRoles as viewerCanGrantRoles } from "~/admin/lib/role-grants.server";
import { graduateProgramLabel } from "~/lib/dartmouth-people";
import { prisma } from "~/lib/db.server";
import {
  createOrPromoteMember,
  MemberInputError,
  PROFILE_TEXT_FIELDS,
} from "~/members/lib/membership.server";
import { primaryEmail } from "~/lib/display";
import { LAB_MEMBER_WHERE, LEGACY_DOMAIN_ID, MEMBER_LIST_ORDER_BY } from "~/lib/prisma-shapes";
import { resolvePhotoUrl } from "~/lib/photo";
import { deriveCoreTitles } from "~/lib/core-titles";
import {
  BookOpen,
  Briefcase,
  Building2,
  FolderKanban,
  GraduationCap,
  Home,
  Layers,
  MapPin,
  Plus,
} from "lucide-react";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { SearchInput } from "~/components/ui/SearchInput";
import { Segmented } from "~/components/ui/Segmented";
import {
  ColumnFilters,
  useColumnFilters,
  type FilterColumn,
} from "~/projects/components/ColumnFilters";
import type { ColumnFilter } from "~/projects/lib/submission-filters";
import {
  MembersTable,
  type MemberRow,
  type MemberStatus,
} from "~/members/components/MembersTable";
import { MembersBulkBar } from "~/members/components/MembersBulkBar";
import { rangeIds, selectedRows } from "~/members/lib/bulk-export";
import { TextInput } from "~/components/ui/TextInput";
export const meta: Route.MetaFunction = () => [{ title: "Directory · People · DALI OS" }];


// The filter bar's columns. A list-valued cell (domains, projects, roles,
// companies) matches a picked value on any one of its entries.
const FILTER_COLUMNS: FilterColumn[] = [
  { key: "domain", label: "Domain", icon: Layers },
  { key: "project", label: "Project", icon: FolderKanban },
  { key: "classYear", label: "Class year", icon: GraduationCap },
  { key: "role", label: "Role", icon: Briefcase },
  { key: "major", label: "Major", icon: BookOpen },
  { key: "basedIn", label: "Based in", icon: MapPin },
  { key: "company", label: "Company", icon: Building2 },
  { key: "hometown", label: "Hometown", icon: Home },
];

function parseStatus(raw: string | null): MemberStatus {
  return raw === "alumni" ? "alumni" : "active";
}

// Search and the filter builder run in the browser. ?status= scopes the
// loader; the old ?domain= / ?project= / ?class= links only seed filters.
export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return skipClientOnlySearchChange(args, ["status", "domain", "project", "class"]);
}

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const portalRedirect = await redirectToPortalUnlessLabMember(auth, request);
  if (portalRedirect) return portalRedirect;

  const url = new URL(request.url);
  const status = parseStatus(url.searchParams.get("status"));

  // Domain, project and class are filter-bar columns now, matched in the
  // browser. The old ?domain= / ?project= / ?class= links (the Groups page
  // still sends the first two) open with that filter already applied; an
  // unknown id is ignored so a stale link just shows everyone.
  const [domainParam, projectParam] = ["domain", "project"].map(
    (k) => url.searchParams.get(k) ?? "",
  );

  // None of these three depend on each other's result — the linked
  // domain/project lookups only need the parsed url params and canEdit only
  // needs the viewer id — so they run as one wave instead of a chain of
  // sequential round-trips.
  const [linkedDomain, linkedProject, canEdit, canGrantRoles, groupRows] = await Promise.all([
    domainParam
      ? prisma.domain.findUnique({ where: { id: domainParam }, select: { displayName: true } })
      : null,
    projectParam
      ? prisma.project.findUnique({ where: { id: projectParam }, select: { name: true } })
      : null,
    isCore(auth.user.sub, request),
    viewerCanGrantRoles(auth.user.sub),
    prisma.groupDefinition.findMany({
      where: { type: "Static", systemKey: null, archivedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true, staticMemberIds: true, createdById: true },
    }),
  ]);
  const domainRows = canEdit
    ? await prisma.domain.findMany({
        where: { id: { not: LEGACY_DOMAIN_ID } },
        orderBy: { displayName: "asc" },
        select: { id: true, displayName: true },
      })
    : [];

  const classParam = Number(url.searchParams.get("class"));
  const initialFilters: ColumnFilter[] = [
    ...(linkedDomain ? [{ columnKey: "domain", values: [linkedDomain.displayName] }] : []),
    ...(linkedProject ? [{ columnKey: "project", values: [linkedProject.name] }] : []),
    ...(Number.isInteger(classParam) && classParam > 0
      ? [{ columnKey: "classYear", values: [String(classParam)] }]
      : []),
  ];

  // Lab members are Users with a DALIMember row attached. Roles derive from
  // AdminMembership + CoreAssignment per the Phase 2 identity model — see
  // app/admin/routes/api.members.ts for the canonical shape.
  // Each view pins the stored membership status onto the same base set (both
  // still require a DALIMember row); Alumni sorts by class year.
  // membershipStatus is authoritative — no derivation here.
  const statusCondition =
    status === "alumni"
      ? { membershipStatus: "Alumni" as const }
      : { membershipStatus: "Active" as const };

  const users = await prisma.user.findMany({
    where: {
      ...LAB_MEMBER_WHERE,
      ...statusCondition,
    },
    orderBy:
      status === "alumni"
        ? [{ classYear: "desc" as const }, ...MEMBER_LIST_ORDER_BY]
        : MEMBER_LIST_ORDER_BY,
    select: {
      id: true,
      firstName: true,
      lastName: true,
      daliEmail: true,
      dartmouthEmail: true,
      pronouns: true,
      classYear: true,
      dartmouthDepartmentClass: true,
      photoUrl: true,
      createdAt: true,
      birthday: true,
      daliMember: { select: { onboardedAt: true } },
      adminMembership: { select: { isStaff: true } },
      coreAssignments: { select: { leadTitle: true } },
      majors: true,
      hometown: true,
      currentLocation: true,
      // Every term's assignments: the Project filter matches anyone who was
      // ever on the project, for active members and alumni alike.
      projectAssignments: {
        select: { project: { select: { name: true } } },
      },
      workExperiences: { where: { endDate: null }, select: { company: true } },
      domainEligibilities: {
        where: { domainId: { not: LEGACY_DOMAIN_ID } },
        select: {
          level: true,
          domain: { select: { displayName: true } },
        },
      },
    },
  });

  const rows: MemberRow[] = await Promise.all(users.map(async (u) => {
    const coreTitles = deriveCoreTitles(u.coreAssignments);
    const isStaff = u.adminMembership?.isStaff === true;
    return {
      id: u.id,
      firstName: u.firstName,
      lastName: u.lastName,
      email: primaryEmail(u),
      pronouns: u.pronouns,
      classYear: u.classYear,
      gradProgram: graduateProgramLabel(u.dartmouthDepartmentClass),
      photoUrl: await resolvePhotoUrl(u.photoUrl),
      isStaff,
      createdAt: u.createdAt.toISOString(),
      onboardedAt: u.daliMember?.onboardedAt?.toISOString() ?? null,
      birthday: u.birthday ? u.birthday.toISOString() : null,
      // Core pills: one per distinct lead title (deduped across terms — a
      // "Hiring Lead" who held the title for three terms shows one chip). A Core
      // member with assignments but no title set still gets a plain "Core" pill
      // so their Core status is visible rather than dropped.
      coreTitles,
      domainRoles: u.domainEligibilities.map((e) => ({
        domainName: e.domain.displayName,
        level: e.level,
      })),
      cells: {
        domain: u.domainEligibilities.map((e) => e.domain.displayName),
        project: [...new Set(u.projectAssignments.map((a) => a.project.name))],
        classYear: u.classYear?.toString() ?? "",
        role: [...coreTitles, ...(isStaff ? ["Staff"] : [])],
        major: u.majors,
        basedIn: u.currentLocation ?? "",
        company: [...new Set(u.workExperiences.map((w) => w.company))],
        hometown: u.hometown ?? "",
      },
    };
  }));

  return {
    rows,
    initialFilters,
    canEdit,
    canGrantRoles,
    status,
    groups: groupRows
      .filter((g) =>
        canEditGroup(
          { type: "Static", systemKey: null, staticMemberIds: g.staticMemberIds, createdById: g.createdById },
          { userId: auth.user.sub, manageAll: canEdit },
        ),
      )
      .map((g) => ({ id: g.id, name: g.name, memberCount: g.staticMemberIds.length })),
    domains: domainRows.map((d) => ({ id: d.id, name: d.displayName })),
  };
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const portalRedirect = await redirectToPortalUnlessLabMember(auth, request);
  if (portalRedirect) return portalRedirect;
  if (!(await isCore(auth.user.sub))) {
    return { error: "You don't have permission to add members." };
  }

  const form = await request.formData();
  const text = (key: string) => (form.get(key) as string | null) ?? "";
  try {
    const { id } = await createOrPromoteMember(
      {
        firstName: text("firstName"),
        lastName: text("lastName"),
        email: text("email"),
        dartmouthEmail: text("dartmouthEmail"),
        classYear: text("classYear"),
        ...Object.fromEntries(PROFILE_TEXT_FIELDS.map((f) => [f, text(f)])),
      },
      auth.user.sub,
      { request },
    );
    return redirect(`/members/${id}`);
  } catch (err) {
    if (err instanceof MemberInputError) return { error: err.message };
    throw err;
  }
}

export default function MembersList() {
  const {
    rows,
    initialFilters,
    canEdit,
    canGrantRoles,
    status,
    groups,
    domains,
  } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 300 });

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const lastToggled = useRef<string | null>(null);
  useEffect(() => {
    setSelectedIds(new Set());
    lastToggled.current = null;
  }, [status]);

  const columnFilters = useColumnFilters(FILTER_COLUMNS, initialFilters, { inUrl: true });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (!columnFilters.predicate(r)) return false;
      if (!q) return true;
      const name = `${r.firstName} ${r.lastName}`.toLowerCase();
      const email = (r.email ?? "").toLowerCase();
      return name.includes(q) || email.includes(q);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, query, columnFilters.active]);

  const selection = {
    ids: selectedIds,
    onToggle(id: string, shiftKey: boolean) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        const anchor = lastToggled.current;
        if (shiftKey && anchor && anchor !== id) {
          const turnOn = !prev.has(id);
          for (const rid of rangeIds(filtered.map((r) => r.id), anchor, id)) {
            if (turnOn) next.add(rid);
            else next.delete(rid);
          }
        } else if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      lastToggled.current = id;
    },
    onToggleAll(checked: boolean) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const r of filtered) {
          if (checked) next.add(r.id);
          else next.delete(r.id);
        }
        return next;
      });
    },
  };

  return (
    <div className="flex flex-col gap-4">
      <h1 className="sr-only">People</h1>

      {actionData?.error && (
        <div className="bg-destructive/10 border border-destructive/30 text-destructive text-sm rounded-md px-3 py-2">
          {actionData.error}
        </div>
      )}

      {creating && canEdit && (
        <Form
          method="post"
          onSubmit={() => setCreating(false)}
          className="bg-card border border-border rounded-lg p-4 flex flex-col gap-3"
        >
          <h2 className="text-sm font-semibold text-foreground">New member</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <CreateField name="firstName" label="First name" required autoFocus />
            <CreateField name="lastName" label="Last name" required />
            <CreateField
              name="email"
              label="Email"
              type="email"
              required
              placeholder="name@dali.dartmouth.edu"
            />
            <CreateField
              name="dartmouthEmail"
              label="Dartmouth email (optional)"
              type="email"
              placeholder="name@dartmouth.edu"
            />
            <CreateField
              name="classYear"
              label="Class year"
              type="number"
              placeholder="2026"
            />
            <CreateField name="pronouns" label="Pronouns" />
            <CreateField name="major" label="Majors" placeholder="Separate with commas" />
            <CreateField name="hometown" label="Hometown" />
            <CreateField name="linkedinUrl" label="LinkedIn URL" />
            <CreateField name="personalSite" label="Personal site" />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="os-btn-ghost"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="os-btn-primary"
            >
              Create
            </button>
          </div>
        </Form>
      )}

      {/* Active/Alumni is a scope switch, not a filter, but it belongs with the
          rest of the controls rather than on a row of its own — a lone segmented
          control above the toolbar read as a second, competing tab bar, which is
          exactly what the design does away with. Leading the row keeps it first
          in reading order and first in the tab order. */}
      <div className="flex flex-wrap items-center gap-2 pt-2">
        <StatusTabs status={status} />
        <SearchInput
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={status === "alumni" ? "Search alumni by name or email" : "Search members by name or email"}
          placeholder={status === "alumni" ? "Search alumni by name or email" : "Search by name or email"}
          className="touch:h-11"
          containerClassName="min-w-0 max-w-[420px] flex-[1_1_16rem]"
        />
        <ColumnFilters
          inToolbar
          columns={FILTER_COLUMNS}
          rows={rows}
          filters={columnFilters.filters}
          onChange={columnFilters.setFilters}
          shownCount={filtered.length}
          noun={status === "alumni" ? ["alum", "alumni"] : ["member", "members"]}
        />
        {canEdit && !creating && (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="os-add-btn h-9 touch:min-h-11 !font-medium"
          >
            New member
            <Plus className="h-[17px] w-[17px]" strokeWidth={1.5} aria-hidden />
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        status === "alumni" && rows.length === 0 ? (
          <EmptyState art="grad-cap" title="No alumni yet">
            Members who finish their time at DALI show up here.
          </EmptyState>
        ) : (
          <EmptyState art="search" title={status === "alumni" ? "No alumni match" : "No members match"}>
            {status === "alumni" ? "Alumni that match the search show up here." : "Members that match the search show up here."}
          </EmptyState>
        )
      ) : (
        <MembersTable
          rows={filtered}
          status={status}
          resetKey={JSON.stringify([status, query, columnFilters.active])}
          selection={selection}
        />
      )}
      <MembersBulkBar
        selected={selectedRows(rows, selectedIds)}
        canEdit={canEdit}
        canGrantRoles={canGrantRoles}
        groups={groups}
        domains={domains}
        onClear={() => setSelectedIds(new Set())}
      />
    </div>
  );
}

// Active ↔ Alumni segmented tab. Drives the loader via `?status=`: Alumni
// scopes the list to members whose stored membershipStatus is Alumni.
function StatusTabs({ status }: { status: MemberStatus }) {
  const [searchParams, setSearchParams] = useSearchParams();
  function set(next: MemberStatus) {
    const params = new URLSearchParams(searchParams);
    if (next === "alumni") {
      params.set("status", "alumni");
    } else {
      params.delete("status");
    }
    setSearchParams(params);
  }
  return (
    <Segmented<MemberStatus>
      value={status}
      onChange={set}
      ariaLabel="Member status"
      className="!rounded-lg [&>button]:rounded-md [&>span]:rounded-md"
      size="md"
      options={[
        { value: "active", label: "Active" },
        { value: "alumni", label: "Alumni" },
      ]}
    />
  );
}

function CreateField({
  name,
  label,
  type = "text",
  required = false,
  autoFocus = false,
  placeholder,
}: {
  name: string;
  label: string;
  type?: string;
  required?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className="text-muted-foreground">
        {label}
        {required && <span className="text-destructive"> *</span>}
      </span>
      <TextInput name={name} type={type} required={required} autoFocus={autoFocus} placeholder={placeholder} />
    </label>
  );
}
