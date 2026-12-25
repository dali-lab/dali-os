import { partnerTabHandle } from "~/partners/components/PartnerCrmNav";
import { FilterBar, filterCountText, listFilter } from "~/components/FilterBar";
import { Segmented } from "~/components/ui/Segmented";
import { useCallback, useMemo, useState } from "react";
import type { ShouldRevalidateFunctionArgs } from "react-router";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import { useSearchParamChoice } from "~/hooks/useSearchParamState";
import { Link, redirect, useLoaderData, useNavigate, useRevalidator } from "react-router";
import type { Route } from "./+types/core.partners.planning";
import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore } from "~/lib/roles";
import { prisma } from "~/lib/db.server";
import { updateProjectSettings } from "~/projects/lib/project-settings.server";
import { updatePartnerApplication } from "../lib/partner-application-update.server";
import { setMaintenancePlan, setTermPi } from "../lib/partner-renewals.server";
import { isMaintenancePlan } from "../lib/partner-renewals";
import { setApplicationSpots, setTermSpots } from "../lib/planning-spots.server";
import { PLANNING_NOTE_MAX, setPlanningNote } from "../lib/planning-notes.server";
import { startProjectReturn } from "../lib/partner-returns.server";
import { PageRowControls, type PageRowControl } from "~/components/os-page";
import { PlanningTable } from "../components/PlanningTable";
import { PlanningProjectModal, PlanningProjectPanel } from "../components/planning/PlanningProjectModal";
import { PlanningApplicationPanel } from "../components/planning/PlanningApplicationPanel";
import { StartReturnModal } from "../components/planning/StartReturnModal";
import { PartnerApplicationModal } from "../components/PartnerApplicationModal";
import { FolderKanban, Inbox, Layers, RefreshCcw } from "lucide-react";
import { ProjectPlanningTable } from "../components/ProjectPlanningTable";
import { loadPlanningData } from "../lib/planning-gap.server";
import { buildPlanningGap, buildPlanningProjects, findPlanningProject, type IntentSetup } from "../lib/planning-gap";
import { TermFilter } from "~/components/TermFilter";
import { useFeatureFlag } from "~/components/FeatureFlags";
import { slotBoardHref } from "~/projects/lib/term-forms-copy";

export const handle = { ...partnerTabHandle("/core/partners/planning"), areaSubnav: true };

export const meta: Route.MetaFunction = () => [{ title: "Partner planning · DALI OS" }];

// Grouping is client side; only the term scopes the loader.
export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return skipClientOnlySearchChange(args, ["term"]);
}

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isLabMemberSession(auth, request))) return redirect("/portal");
  if (!(await isCore(auth.user.sub))) return redirect("/");
  const termParam = new URL(request.url).searchParams.get("term");
  return loadPlanningData(termParam, request);
}

const DESCRIPTION_MAX = 5000;

const START_RETURN_ERRORS = {
  "not-found": "That project no longer exists.",
  "no-terms": "Pick at least one term for the return.",
  "no-contact": "This project has no partner contact to carry over. Add one in the Directory first.",
  "already-open": "This project already has an open return on the partner board.",
} as const;

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (!(await isCore(auth.user.sub, request))) {
    return Response.json({ error: "Only Core can edit projects from planning." }, { status: 403 });
  }
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");

  if (intent === "start-return") {
    const result = await startProjectReturn({
      projectId: String(form.get("projectId") ?? ""),
      targetTermIds: form.getAll("targetTermId").map(String),
      actorUserId: auth.user.sub,
    });
    if (result.ok) return Response.json({ ok: true, applicationId: result.applicationId });
    return Response.json({ error: START_RETURN_ERRORS[result.error] }, { status: result.error === "not-found" ? 404 : 400 });
  }

  if (intent === "note") {
    const ownerKind = String(form.get("ownerKind") ?? "");
    const ownerId = String(form.get("ownerId") ?? "");
    if (!ownerId || (ownerKind !== "project" && ownerKind !== "application")) {
      return Response.json({ error: "Missing project or application." }, { status: 400 });
    }
    const body = String(form.get("body") ?? "");
    if (body.trim().length > PLANNING_NOTE_MAX) {
      return Response.json({ error: `Keep the note under ${PLANNING_NOTE_MAX} characters.` }, { status: 400 });
    }
    const owner = ownerKind === "project" ? { projectId: ownerId } : { applicationId: ownerId };
    const result = await setPlanningNote(prisma, { owner, body, userId: auth.user.sub });
    if (result === "not-found") {
      return Response.json({ error: `That ${ownerKind} no longer exists.` }, { status: 404 });
    }
    return Response.json({ ok: true });
  }

  if (intent === "application-summary" || intent === "application-pi" || intent === "application-spots") {
    const applicationId = String(form.get("applicationId") ?? "");
    if (!applicationId) return Response.json({ error: "Missing application." }, { status: 400 });
    const gone = Response.json({ error: "That application no longer exists." }, { status: 404 });
    const actor = { actorUserId: auth.user.sub, request };

    if (intent === "application-summary") {
      const summary = String(form.get("summary") ?? "").trim();
      if (summary.length > DESCRIPTION_MAX) {
        return Response.json({ error: `Keep the summary under ${DESCRIPTION_MAX} characters.` }, { status: 400 });
      }
      const found = await updatePartnerApplication(applicationId, { summary: summary || null }, actor);
      return found ? Response.json({ ok: true }) : gone;
    }

    if (intent === "application-pi") {
      const piUserId = String(form.get("piUserId") ?? "") || null;
      if (piUserId && !(await isCore(piUserId, request))) {
        return Response.json({ error: "A PI must be a Core member." }, { status: 400 });
      }
      const found = await updatePartnerApplication(applicationId, { piUserId }, actor);
      return found ? Response.json({ ok: true }) : gone;
    }

    const roles = parseRoles(form.get("roles"));
    if (!roles) return Response.json({ error: "Spots were not readable. Try again." }, { status: 400 });
    const result = await setApplicationSpots(prisma, { applicationId, roles, actorId: auth.user.sub, request });
    if (result === "not-found") return gone;
    if (result === "unknown-domain") {
      return Response.json({ error: "One of those domains is no longer available." }, { status: 400 });
    }
    return Response.json({ ok: true });
  }

  const projectId = String(form.get("projectId") ?? "");
  if (!projectId) return Response.json({ error: "Missing project." }, { status: 400 });

  if (intent === "maintenance-plan") {
    const plan = form.get("plan");
    if (!isMaintenancePlan(plan)) return Response.json({ error: "Pick a maintenance plan." }, { status: 400 });
    const result = await setMaintenancePlan(prisma, { projectId, plan, actorId: auth.user.sub, request });
    if (result === "not-on-plan") {
      return Response.json({ error: "This project is not on a maintenance plan." }, { status: 400 });
    }
    return Response.json({ ok: true });
  }

  if (intent === "description") {
    const description = String(form.get("description") ?? "").trim();
    if (description.length > DESCRIPTION_MAX) {
      return Response.json({ error: `Keep the description under ${DESCRIPTION_MAX} characters.` }, { status: 400 });
    }
    const exists = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true } });
    if (!exists) return Response.json({ error: "That project no longer exists." }, { status: 404 });
    await updateProjectSettings({
      projectId,
      actorId: auth.user.sub,
      isCore: true,
      request,
      patch: { description },
    });
    return Response.json({ ok: true });
  }

  const termId = String(form.get("termId") ?? "");
  if (!termId) return Response.json({ error: "Missing project or term." }, { status: 400 });

  if (intent === "spots") {
    const roles = parseRoles(form.get("roles"));
    if (!roles) return Response.json({ error: "Spots were not readable. Try again." }, { status: 400 });
    const result = await setTermSpots(prisma, { projectId, termId, roles });
    if (result === "unknown-domain") {
      return Response.json({ error: "One of those domains is no longer available." }, { status: 400 });
    }
    if (result === "not-in-term") {
      return Response.json({ error: "That project is not active in that term." }, { status: 400 });
    }
    return Response.json({ ok: true });
  }

  if (intent !== "pi") {
    return Response.json({ error: "Unknown action." }, { status: 400 });
  }
  const piUserId = String(form.get("piUserId") ?? "") || null;
  if (piUserId && !(await isCore(piUserId, request))) {
    return Response.json({ error: "A PI must be a Core member." }, { status: 400 });
  }
  if (!(await setTermPi({ projectId, termId, piUserId, actorId: auth.user.sub, request }))) {
    return Response.json(
      { error: "That project is not active in that term." },
      { status: 400 },
    );
  }
  return Response.json({ ok: true });
}

function parseRoles(raw: FormDataEntryValue | null): { domainId: string; slots: number }[] | null {
  try {
    const parsed: unknown = JSON.parse(String(raw ?? "[]"));
    if (!Array.isArray(parsed)) return null;
    const roles = parsed.map((r) => ({
      domainId: typeof r?.domainId === "string" ? r.domainId : "",
      slots: Number(r?.slots),
    }));
    return roles.every((r) => r.domainId && Number.isFinite(r.slots) && r.slots >= 0 && r.slots <= 50)
      ? roles
      : null;
  } catch {
    return null;
  }
}

const GROUP_BY = ["project", "domain"] as const;

export default function PartnersPlanning() {
  const data = useLoaderData<typeof loader>();
  const [view, setView] = useSearchParamChoice("group", GROUP_BY, "project");
  const navigate = useNavigate();
  const [includePotential, setIncludePotential] = useState(false);
  const [includeBacklog, setIncludeBacklog] = useState(false);
  const [openRow, setOpenRow] = useState<{ kind: "project" | "application"; id: string } | null>(null);
  const openRowClick = (kind: "project" | "application", id: string) => setOpenRow({ kind, id });
  const openProjectId = openRow?.kind === "project" ? openRow.id : null;
  const openApplicationId = openRow?.kind === "application" ? openRow.id : null;
  const openApplication = openApplicationId ? data.applicationInfo[openApplicationId] ?? null : null;
  const [startingReturn, setStartingReturn] = useState(false);
  const revalidator = useRevalidator();
  const pickedTermIndex = data.terms.findIndex((t) => t.id === data.termId);
  const returnTerms = pickedTermIndex < 0 ? [] : data.terms.slice(0, pickedTermIndex + 1).reverse();
  const onReturnCreated = useCallback((applicationId: string) => {
    setStartingReturn(false);
    setOpenRow({ kind: "application", id: applicationId });
  }, []);
  const openProject = useMemo(() => {
    if (!openProjectId) return null;
    const match = findPlanningProject(openProjectId, [...data.items, ...data.listOnlyItems], data.maintaining);
    const info = data.projectInfo[openProjectId];
    if (!match || !info) return null;
    return { project: match, info };
  }, [openProjectId, data.items, data.listOnlyItems, data.maintaining, data.projectInfo]);
  const fullWindowApplicationId = openApplicationId ?? openProject?.info.applicationId ?? null;
  const model = useMemo(
    () =>
      buildPlanningGap({
        domains: data.domains,
        items: data.items,
        returning: data.returning,
        includePotential,
        includeBacklog,
      }),
    [data, includePotential, includeBacklog],
  );
  const projectModel = useMemo(
    () =>
      buildPlanningProjects({
        domains: data.domains,
        items: data.items,
        listOnlyItems: data.listOnlyItems,
        includePotential,
        includeBacklog,
      }),
    [data, includePotential, includeBacklog],
  );
  const projectCount = projectModel.renewing.length + projectModel.fresh.length + data.maintaining.length;
  const termCode = data.terms.find((t) => t.id === data.termId)?.code ?? "this term";
  const termFormsOn = useFeatureFlag("core-term-forms");
  const termHref = slotBoardHref("intent-to-work", termFormsOn, data.termId ? new URLSearchParams({ term: data.termId }) : undefined);

  const rowControls: PageRowControl[] = data.termId
    ? [{ key: "return", label: "Start a return", icon: RefreshCcw, primary: true, onClick: () => setStartingReturn(true) }]
    : [];

  return (
    <div className="flex flex-col gap-4">
      <PageRowControls controls={rowControls} />
      <FilterBar
        lead={data.termId && <TermFilter terms={data.terms} selected={data.termId} includeAll={false} replace />}
        columns={[
          listFilter({
            key: "include",
            label: "Also include",
            icon: Inbox,
            values: [...(includeBacklog ? ["backlog"] : []), ...(includePotential ? ["potential"] : [])],
            options: [
              { value: "backlog", label: "Backlog" },
              { value: "potential", label: "Potential" },
            ],
            onChange: (next) => {
              setIncludeBacklog(next.includes("backlog"));
              setIncludePotential(next.includes("potential"));
            },
          }),
        ]}
        count={
          view === "project" ? (
            data.termId && filterCountText(projectCount, projectCount, ["project", "projects"])
          ) : data.hasIntentData && (
            <Link to={termHref} className="hover:underline">
              {data.replied} of {data.roster} replied
            </Link>
          )
        }
        end={
          <Segmented
            ariaLabel="Group by"
            value={view}
            onChange={setView}
            options={[
              { value: "domain", label: "By domain", icon: Layers },
              { value: "project", label: "By project", icon: FolderKanban },
            ]}
          />
        }
      />

      {!data.termId ? (
        <div className="rounded-os-card bg-card p-5 text-sm text-muted-foreground border border-border">No terms exist yet.</div>
      ) : view === "project" ? (
        <ProjectPlanningTable
          model={projectModel}
          termCode={termCode}
          onRowClick={openRowClick}
          maintaining={data.maintaining}
        />
      ) : data.intentSetup.kind !== "ready" ? (
        <div className="rounded-os-card bg-card p-5 text-sm text-muted-foreground border border-border">
          {intentSetupMessage(data.intentSetup, termCode)}{" "}
          <Link to={termHref} className="text-foreground underline">
            Open intent to work
          </Link>
        </div>
      ) : (
        <PlanningTable model={model} onRowClick={openRowClick} />
      )}

      {openProject && !openProject.info.applicationId && (
        <PlanningProjectModal
          project={openProject.project}
          info={openProject.info}
          coreMembers={data.coreMembers}
          domains={data.spotDomains}
          currentTermId={data.termId}
          canEdit
          onClose={() => setOpenRow(null)}
        />
      )}
      {startingReturn && data.termId && (
        <StartReturnModal
          projects={data.returnableProjects}
          terms={returnTerms}
          defaultTermId={data.termId}
          onCreated={onReturnCreated}
          onClose={() => setStartingReturn(false)}
        />
      )}
      {fullWindowApplicationId && (
        <PartnerApplicationModal
          key={fullWindowApplicationId}
          card={{ id: fullWindowApplicationId }}
          canEdit
          domainOptions={data.spotDomains}
          termOptions={data.terms}
          projectId={openProject?.project.id ?? null}
          planningTab={
            openProject ? (
              <PlanningProjectPanel
                project={openProject.project}
                info={openProject.info}
                coreMembers={data.coreMembers}
                domains={data.spotDomains}
                currentTermId={data.termId}
                canEdit
              />
            ) : openApplication ? (
              <PlanningApplicationPanel
                applicationId={fullWindowApplicationId}
                info={openApplication}
                coreMembers={data.coreMembers}
                domains={data.spotDomains}
                canEdit
              />
            ) : undefined
          }
          onClose={() => setOpenRow(null)}
          onChanged={() => {
            if (revalidator.state === "idle") void revalidator.revalidate();
          }}
        />
      )}
    </div>
  );
}

function intentSetupMessage(setup: Exclude<IntentSetup, { kind: "ready" }>, termCode: string): string {
  const responses = (n: number) => `${n} ${n === 1 ? "response" : "responses"}`;
  switch (setup.kind) {
    case "no-form":
      return `No intent to work form is bound for ${termCode}. Bind one in its settings.`;
    case "unmapped":
      return setup.submissions > 0
        ? `${responses(setup.submissions)} for ${termCode}, but the form's status question isn't mapped. Map it in settings and save.`
        : `The ${termCode} intent to work form's status question isn't mapped. Map it in settings and save.`;
    case "no-statuses":
      return `${responses(setup.submissions)} for ${termCode}, but none answered the mapped status question.`;
    case "no-responses":
      return `No intent to work responses for ${termCode} yet.`;
  }
}
