import { Notice } from "~/components/ui/Notice";
import { PageTitle } from "~/components/PageTitle";
import { ProjectsEmpty } from "~/projects/components/ProjectsEmptyStates";
import { useMemo, useState } from "react";
import {
  redirect,
  type ShouldRevalidateFunctionArgs,
  useActionData,
  useLoaderData,
  useSearchParams,
} from "react-router";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import type { Route } from "./+types/projects.hub";
import { requireAuth, redirectToPortalUnlessLabMember } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { currentTerm, getUserRoles } from "~/lib/roles";
import { ALL_TERMS } from "~/lib/terms.shared";
import { TermPicker } from "~/components/TermPicker";
import {
  captureProjectTemplate,
  instantiateProjectTemplate,
} from "~/lib/project-templates.server";
import { prisma } from "~/lib/db.server";
import { memberActor, withEvents } from "~/lib/events/emit.server";
import { insertProject } from "~/projects/lib/project-create.server";
import { resolveProjectCover, resolveProjectCoverThumb } from "~/projects/lib/project-cover.server";
import { resolvePhotoUrl } from "~/lib/photo";
import { timed } from "~/lib/server-timing";
import { githubTeamSlug } from "~/lib/github-slug";
import { ensureProjectGroup } from "~/lib/groups.server";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import {
  listProvisionTargets,
  provisionProjectInfra,
  provisionRequestFromForm,
  type ProvisionTargets,
} from "~/lib/infra/provision.server";
import { NewProjectDialog } from "~/projects/components/NewProjectDialog";
import { Button } from "~/components/ui/Button";
import { OsProjectCard } from "~/projects/components/OsProjectCard";
import { CircleDot, Globe, Handshake, Plus } from "lucide-react";
import {
  ColumnFilters,
  useColumnFilters,
  type FilterColumn,
} from "~/projects/components/ColumnFilters";
import { clearFilterColumn, filterValues, type ColumnFilter } from "~/projects/lib/submission-filters";
import {
  SHOWCASE_FILTER_NONE,
  type ShowcaseStatusValue,
} from "../lib/showcase-filter";

export const meta: Route.MetaFunction = () => [{ title: "Projects · DALI OS" }];

type ProjectStatus = "Active" | "Paused" | "Archived";

// A project matches a term when it ran in it. The term has a picker of its own,
// so its column is only for matching.
const COLUMNS: FilterColumn[] = [
  { key: "status", label: "Status", icon: CircleDot },
  { key: "term", label: "Term", scope: true },
  { key: "website", label: "Website", icon: Globe },
  { key: "partner", label: "Partner", icon: Handshake },
];

const NO_SHOWCASE_LABEL = "Not written up";

const SHOWCASE_LABELS: Record<ShowcaseStatusValue, string> = {
  Published: "Live",
  NeedsReview: "In review",
  InProgress: "In progress",
  NotStarted: "Not started",
  Archive: "Archived",
};

type ProjectPartnerOut = {
  name: string;
  logoUrl: string | null;
};

type ProjectRow = {
  id: string;
  name: string;
  iconEmoji: string | null;
  status: ProjectStatus;
  firstTermCode: string | null;
  termCodes: string[];
  imageUrl: string | null;
  thumbUrl: string | null;
  partners: ProjectPartnerOut[];
  // Publication state of the project's public showcase card, or null when it
  // has none yet. Distinct from `status`, which is the internal lifecycle.
  showcaseStatus: ShowcaseStatusValue | null;
};

export function shouldRevalidate({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (formMethod && formMethod.toUpperCase() !== "GET") return defaultShouldRevalidate;
  // The loader reads no search params (?new= and ?public= are client-only),
  // so a search-only change never needs a reload.
  if (currentUrl.pathname === nextUrl.pathname && currentUrl.search !== nextUrl.search) {
    return false;
  }
  return defaultShouldRevalidate;
}

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const [portalRedirect, [terms, current], projects, [roles, partnerOrgs]] = await Promise.all([
    redirectToPortalUnlessLabMember(auth, request),
    timed(request, "hub.terms", () =>
      Promise.all([
        prisma.term.findMany({ orderBy: { sortKey: "desc" }, select: { id: true, code: true } }),
        currentTerm(request),
      ]),
    ),
    timed(request, "hub.projects", () =>
      prisma.project.findMany({
        orderBy: [{ status: "asc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          iconEmoji: true,
          status: true,
          imageUrl: true,
          projectTerms: {
            orderBy: { term: { sortKey: "asc" } },
            select: { term: { select: { code: true, sortKey: true } } },
          },
          partners: { select: { partnerOrg: { select: { name: true, logoUrl: true } } } },
          showcase: { select: { status: true } },
        },
      }),
    ),
    timed(request, "hub.meta", () =>
      Promise.all([
        getUserRoles(auth.user.sub, request),
        prisma.partnerOrg.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
      ]),
    ),
  ]);
  if (portalRedirect) return portalRedirect;

  const rows: ProjectRow[] = await Promise.all(
    projects.map(async (p) => ({
      id: p.id,
      name: p.name,
      iconEmoji: p.iconEmoji,
      status: p.status,
      firstTermCode: p.projectTerms[0]?.term.code ?? null,
      termCodes: p.projectTerms.map((pt) => pt.term.code),
      imageUrl: await resolveProjectCover(p.imageUrl),
      thumbUrl: await resolveProjectCoverThumb(p.imageUrl),
      partners: await Promise.all(
        p.partners.map(async (pp) => ({
          name: pp.partnerOrg.name,
          logoUrl: await resolvePhotoUrl(pp.partnerOrg.logoUrl),
        })),
      ),
      showcaseStatus: p.showcase?.status ?? null,
    })),
  );

  const canEdit = roles.isCore;
  const canStaff = roles.canViewStaffing;

  const [projectTemplates, provisionTargets] = await Promise.all([
    canEdit
      ? prisma.projectTemplate.findMany({
          orderBy: [{ isDefault: "desc" }, { name: "asc" }],
          select: { id: true, name: true, iconEmoji: true },
        })
      : [],
    (async (): Promise<ProvisionTargets | null> =>
      roles.isAdmin && (await isFeatureEnabled("infra-dashboard", auth.user.sub, roles, request))
        ? listProvisionTargets()
        : null)(),
  ]);

  return {
    rows,
    terms,
    currentTermCode: current?.code ?? null,
    partnerOrgs,
    canEdit,
    canStaff,
    projectTemplates,
    provisionTargets,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const portalRedirect = await redirectToPortalUnlessLabMember(auth, request);
  if (portalRedirect) return portalRedirect;
  const actionRoles = await getUserRoles(auth.user.sub, request);
  if (!actionRoles.isCore) {
    return { error: "You don't have permission to create projects." };
  }

  const form = await request.formData();
  const intent = (form.get("intent") as string | null) ?? "create";

  // Capture: save an existing project's structure as a template (posted from
  // the project page's "Save as template" control). Core-gated above.
  if (intent === "capture") {
    const projectId = (form.get("projectId") as string | null)?.trim() ?? "";
    const templateName = (form.get("templateName") as string | null)?.trim() ?? "";
    if (!projectId || !templateName) return { error: "A project and template name are required." };
    try {
      await captureProjectTemplate({
        projectId,
        name: templateName,
        description: (form.get("templateDescription") as string | null) ?? null,
        createdBy: auth.user.sub,
        includeOverviewPage: form.get("includeOverviewPage") === "on",
      });
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Could not save template." };
    }
    return redirect(`/projects/${projectId}`);
  }

  const name = (form.get("name") as string | null)?.trim() ?? "";
  const description = (form.get("description") as string | null)?.trim() ?? "";

  // Optional starting infra runs after the project exists; a failed step lands
  // on the new project's Infrastructure section instead of blocking the create.
  const canProvision =
    actionRoles.isAdmin && (await isFeatureEnabled("infra-dashboard", auth.user.sub, actionRoles, request));
  const openCreated = async (projectId: string) => {
    const want = canProvision ? provisionRequestFromForm(form, name, githubTeamSlug(name)) : {};
    const { errors } = await provisionProjectInfra({ userId: auth.user.sub, projectId, request, want });
    const qs = errors.length ? `?infraErrors=${encodeURIComponent(errors.join("\n"))}` : "";
    return redirect(`/projects/${projectId}${qs}`);
  };
  const iconEmoji = (form.get("iconEmoji") as string | null)?.trim() ?? "";
  const status = (form.get("status") as string | null) ?? "Active";

  // Start from template: when the create modal picked a template, build the new
  // project from its blueprint instead of a blank one.
  const fromTemplateId = (form.get("fromTemplateId") as string | null)?.trim() ?? "";
  if (fromTemplateId) {
    if (!name) return { error: "A project name is required." };
    const initialTermId = (form.get("firstTermId") as string | null)?.trim() || null;
    const partnerOrgId = (form.get("partnerOrgId") as string | null)?.trim() || null;
    try {
      const created = await instantiateProjectTemplate({
        templateId: fromTemplateId,
        name,
        createdBy: auth.user.sub,
        initialTermId,
        partnerOrgId,
      });
      return openCreated(created.id);
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Could not create from template." };
    }
  }
  // The create form's term picker seeds the project's first term. The term set
  // is then editable on the detail page; the start term is derived as the
  // earliest member.
  const initialTermId = (form.get("firstTermId") as string | null)?.trim() ?? "";
  const partnerOrgId = (form.get("partnerOrgId") as string | null)?.trim() ?? "";

  if (!name) return { error: "A project name is required." };
  const STATUSES: ProjectStatus[] = ["Active", "Paused", "Archived"];
  if (!STATUSES.includes(status as ProjectStatus)) {
    return { error: "Invalid status." };
  }
  if (initialTermId) {
    const term = await prisma.term.findUnique({
      where: { id: initialTermId },
      select: { id: true },
    });
    if (!term) return { error: "That term no longer exists." };
  }
  if (partnerOrgId) {
    const org = await prisma.partnerOrg.findUnique({
      where: { id: partnerOrgId },
      select: { id: true },
    });
    if (!org) return { error: "That partner no longer exists." };
  }

  const created = await withEvents((tx) =>
    insertProject(tx, {
      actor: memberActor(auth.user.sub),
      request,
      data: {
        name,
        githubTeamSlug: githubTeamSlug(name) || null,
        description: description === "" ? null : description,
        iconEmoji: iconEmoji === "" ? null : iconEmoji,
        status: status as ProjectStatus,
        ...(initialTermId
          ? { projectTerms: { create: { termId: initialTermId } } }
          : {}),
        ...(partnerOrgId
          ? { partners: { create: { partnerOrgId } } }
          : {}),
      },
    }),
  );
  await ensureProjectGroup(created.id, created.name);
  return openCreated(created.id);
}

export default function ProjectsListPage() {
  const {
    rows,
    terms,
    currentTermCode,
    partnerOrgs,
    canEdit,
    projectTemplates,
    provisionTargets,
  } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const [searchParams] = useSearchParams();
  // Deep link from the Drive templates gallery: ?new=<templateId> opens the
  // create modal prefilled with that project template.
  const presetTemplateId = searchParams.get("new") ?? "";
  const [creating, setCreating] = useState(() => canEdit && presetTemplateId !== "");
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 300 });

  // An old ?public= link (from the Drive templates gallery era of this filter)
  // opens with the matching Website filter already in the builder; an unknown
  // value is ignored so a stale link just shows everything.
  const publicParam = searchParams.get("public");
  const linkedWebsite =
    publicParam === SHOWCASE_FILTER_NONE
      ? NO_SHOWCASE_LABEL
      : (SHOWCASE_LABELS[publicParam as ShowcaseStatusValue] ?? null);
  const initialFilters: ColumnFilter[] = [
    ...(currentTermCode ? [{ columnKey: "term", values: [currentTermCode] }] : []),
    ...(linkedWebsite ? [{ columnKey: "website", values: [linkedWebsite] }] : []),
  ];

  const filterRows = useMemo(
    () =>
      rows.map((r) => ({
        ...r,
        cells: {
          status: r.status,
          term: r.termCodes,
          website: r.showcaseStatus ? SHOWCASE_LABELS[r.showcaseStatus] : NO_SHOWCASE_LABEL,
          partner: r.partners.map((p) => p.name),
        },
      })),
    [rows],
  );

  const columnFilters = useColumnFilters(COLUMNS, initialFilters, { inUrl: true });
  const termOptions = useMemo(
    () => terms.map((t) => ({ ...t, isCurrent: t.code === currentTermCode })),
    [terms, currentTermCode],
  );
  const pickedTerm = filterValues(columnFilters.filters, "term")[0];
  const setTerm = (termId: string) => {
    const code = terms.find((t) => t.id === termId)?.code;
    columnFilters.setFilters([
      ...clearFilterColumn(columnFilters.filters, "term"),
      ...(code ? [{ columnKey: "term", values: [code] }] : []),
    ]);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return filterRows.filter((r) => {
      if (!columnFilters.predicate(r)) return false;
      if (!q) return true;
      if (r.name.toLowerCase().includes(q)) return true;
      return r.partners.some((p) => p.name.toLowerCase().includes(q));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterRows, query, columnFilters.active]);

  return (
    <div className="flex flex-col gap-4">
      <PageTitle hidden>Projects</PageTitle>

      {actionData?.error && (
        <Notice tone="danger">
          {actionData.error}
        </Notice>
      )}

      {creating && canEdit && (
        <NewProjectDialog
          terms={termOptions}
          partnerOrgs={partnerOrgs}
          templates={projectTemplates}
          presetTemplateId={presetTemplateId}
          provisionTargets={provisionTargets}
          onClose={() => setCreating(false)}
        />
      )}

      <ColumnFilters
        search={{ value: query, onChange: setQuery, placeholder: "Search projects" }}
        lead={
          <TermPicker
            terms={termOptions}
            selected={terms.find((t) => t.code === pickedTerm)?.id ?? ALL_TERMS}
            onChange={setTerm}
          />
        }
        end={
          canEdit && (
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus className="size-icon-sm" aria-hidden />
              New project
            </Button>
          )
        }
        columns={COLUMNS.filter((c) => c.key !== "term")}
        rows={filterRows}
        filters={columnFilters.filters}
        onChange={columnFilters.setFilters}
        shownCount={filtered.length}
        noun={["project", "projects"]}
      />

      {filtered.length === 0 ? (
        <ProjectsEmpty
          searching={Boolean(query)}
          filtered={columnFilters.active.length > 0 && rows.length > 0}
          onNew={canEdit ? () => setCreating(true) : undefined}
          onClearFilters={() => {
            setQuery("");
            columnFilters.setFilters([]);
          }}
        />
      ) : (
        <ProjectsCards rows={filtered} />
      )}
    </div>
  );
}

function ProjectsCards({ rows }: { rows: ProjectRow[] }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-6">
      {rows.map((p) => (
        <OsProjectCard key={p.id} project={p} lazy />
      ))}
    </div>
  );
}
