import { redirect } from "react-router";
import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { saveInfraConfig } from "~/lib/infra/config-save.server";
import {
  recordProjectChartString,
  ChartStringValidationError,
  PROJECT_FUNDING_TYPES,
} from "~/lib/chart-string.server";
import {
  linkProjectPartner,
  unlinkProjectPartner,
  updateProjectPartnerDates,
} from "~/partners/lib/partner-access";
import { setTermPi } from "~/partners/lib/partner-renewals.server";
import { replaceProjectTerms } from "./project-terms.server";
import { replaceProjectDomains, setProjectDomainScopes } from "./project-domains.server";
import { PROJECT_STATUSES, type ProjectStatus } from "./project-lifecycle";
import { isPatternCover } from "~/components/cover/CoverPattern";
import { removeProjectLink, renameOwnLink, saveProjectLink } from "./project-links.server";
import { linesToList, updateProjectSettings } from "./project-settings.server";
import { BadRequestError } from "~/lib/http-error";

export type ProjectActionResult =
  | Response
  | { error: string }
  | { ok: true; chartStringWarnings?: string[] };

export type ProjectActionContext = {
  request: Request;
  projectId: string;
  userId: string;
  core: boolean;
  form: FormData;
};

type ProjectActionHandler = (ctx: ProjectActionContext) => Promise<ProjectActionResult>;

function back(request: Request, projectId: string) {
  const params = new URL(request.url).searchParams;
  params.delete("infraErrors");
  const search = params.toString();
  return redirect(`/projects/${projectId}${search && `?${search}`}`);
}

const pi: ProjectActionHandler = async ({ request, projectId, userId, core, form }) => {
  if (!core) return { error: "Only Core can set the project PI." };
  const termId = String(form.get("termId") ?? "");
  const piUserId = String(form.get("piUserId") ?? "") || null;
  if (!termId) return { error: "Missing term." };
  if (piUserId && !(await isCore(piUserId, request))) {
    return { error: "A PI must be a Core member." };
  }
  if (!(await setTermPi({ projectId, termId, piUserId, actorId: userId, request }))) {
    return { error: "That project is not active in that term." };
  }
  return back(request, projectId);
};

const infraConfig: ProjectActionHandler = async ({ request, projectId, userId, core, form }) => {
  if (!core) return { error: "Only Core or Admin can change infrastructure settings." };
  const result = await saveInfraConfig({ userId, projectId, form, request, canLinkVault: true });
  return result.ok ? { ok: true } : { error: result.error };
};

const PARTNER_INTENTS = ["partner-link", "partner-end", "partner-unlink"];

const partnerIntent: ProjectActionHandler = async ({ request, projectId, userId, core, form }) => {
  if (!core) return { error: "Only Core or Admin can manage partner organizations." };
  const intent = form.get("intent");
  const actor = { actorUserId: userId, request };
  if (intent === "partner-link") {
    const partnerOrgId = (form.get("partnerOrgId") as string | null) ?? "";
    if (!partnerOrgId) return { error: "Select an organization." };
    const result = await linkProjectPartner({ projectId, partnerOrgId }, actor);
    return "error" in result ? result : back(request, projectId);
  }
  const projectPartnerId = (form.get("projectPartnerId") as string | null) ?? "";
  const existing = await prisma.projectPartner.findFirst({
    where: { id: projectPartnerId, projectId },
    select: { id: true, startedAt: true },
  });
  if (!existing) return { error: "Partnership not found." };
  if (intent === "partner-end") {
    const result = await updateProjectPartnerDates(
      { projectPartnerId, startedAt: existing.startedAt, endedAt: new Date() },
      actor,
    );
    return "error" in result ? result : back(request, projectId);
  }
  const result = await unlinkProjectPartner(projectPartnerId, actor);
  return "error" in result ? result : back(request, projectId);
};

const chartString: ProjectActionHandler = async ({ request, projectId, userId, core, form }) => {
  if (!core) return { error: "Only Core can edit payroll chart strings." };

  const chartStringValue = (form.get("chartString") as string | null)?.trim() ?? "";
  const termId = (form.get("termId") as string | null)?.trim() ?? "";
  if (!chartStringValue) return { error: "Chart string is required." };
  if (!termId) return { error: "Pick a term." };

  const typeRaw = (form.get("fundingType") as string | null)?.trim() ?? "";
  const fundingType = PROJECT_FUNDING_TYPES.includes(
    typeRaw as (typeof PROJECT_FUNDING_TYPES)[number],
  )
    ? (typeRaw as (typeof PROJECT_FUNDING_TYPES)[number])
    : null;

  const optional = (name: string) => (form.get(name) as string | null)?.trim() || null;

  try {
    const result = await recordProjectChartString({
      projectId,
      termId,
      chartString: chartStringValue,
      fundingType,
      fpNumber: optional("fpNumber"),
      awardId: optional("awardId"),
      rapportName: optional("rapportName"),
      supersedeReason: optional("supersedeReason"),
      note: optional("note"),
      createdById: userId,
      request,
    });
    return { ok: true, chartStringWarnings: result.warnings.map((w) => w.message) };
  } catch (err) {
    if (err instanceof ChartStringValidationError) return { error: err.message };
    throw err;
  }
};

const header: ProjectActionHandler = async ({ request, projectId, userId, core, form }) => {
  const name = (form.get("name") as string | null)?.trim() ?? "";
  const status = (form.get("status") as string | null) ?? "";
  const iconEmoji = (form.get("iconEmoji") as string | null) ?? "";
  if (!name) return { error: "Project name is required." };
  if (!PROJECT_STATUSES.includes(status as ProjectStatus)) {
    return { error: "Invalid status." };
  }
  await updateProjectSettings({
    projectId,
    actorId: userId,
    request,
    isCore: core,
    patch: { name, iconEmoji, ...(core ? { status } : {}) },
  });
  if (core && form.get("hasTerms") === "1") {
    await replaceProjectTerms(projectId, form.getAll("termId").map(String), userId, request);
  }
  if (core && form.get("hasDomains") === "1") {
    await replaceProjectDomains(projectId, form.getAll("domainId").map(String), userId, request);
  }
  return back(request, projectId);
};

async function orError(ctx: ProjectActionContext, write: () => Promise<void>): Promise<ProjectActionResult> {
  try {
    await write();
  } catch (err) {
    if (err instanceof BadRequestError) return { error: err.message };
    throw err;
  }
  return back(ctx.request, ctx.projectId);
}

const text = (form: FormData, name: string) => (form.get(name) as string | null) ?? "";

const summary: ProjectActionHandler = (ctx) =>
  orError(ctx, () =>
    updateProjectSettings({
      projectId: ctx.projectId,
      actorId: ctx.userId,
      request: ctx.request,
      isCore: ctx.core,
      patch: { summary: text(ctx.form, "summary") },
    }),
  );

const linkIntent: ProjectActionHandler = (ctx) => {
  const { projectId, userId: actorId, request, form } = ctx;
  const actor = { projectId, actorId, request };
  const fields = { url: text(form, "url"), label: text(form, "label") };
  const id = text(form, "linkId");
  return orError(ctx, () => {
    if (form.get("intent") === "link-remove") return removeProjectLink({ ...actor, id });
    if (form.get("intent") === "link-rename") return renameOwnLink({ ...actor, ...fields });
    return saveProjectLink({ ...actor, ...fields, id: id || null });
  });
};

const updateImage: ProjectActionHandler = async ({ request, projectId, userId, core, form }) => {
  const imageUrl = (form.get("imageUrl") as string | null) ?? "";
  if (imageUrl.startsWith("pattern:") && !isPatternCover(imageUrl)) return { error: "That cover style doesn't exist." };
  try {
    await updateProjectSettings({ projectId, actorId: userId, request, isCore: core, patch: { imageUrl } });
  } catch (err) {
    if (err instanceof BadRequestError) return { error: err.message };
    throw err;
  }
  return back(request, projectId);
};

const status: ProjectActionHandler = async ({ request, projectId, userId, core, form }) => {
  const value = (form.get("status") as string | null) ?? "";
  if (!PROJECT_STATUSES.includes(value as ProjectStatus)) {
    return { error: "Invalid status." };
  }
  await updateProjectSettings({ projectId, actorId: userId, request, isCore: core, patch: { status: value } });
  return back(request, projectId);
};

const visibility: ProjectActionHandler = async ({ request, projectId, userId, core, form }) => {
  await updateProjectSettings({
    projectId,
    actorId: userId,
    request,
    isCore: core,
    patch: { isPrivate: form.get("isPrivate") === "on" },
  });
  return back(request, projectId);
};

const recordingPolicy: ProjectActionHandler = async ({ request, projectId, userId, core, form }) => {
  await updateProjectSettings({
    projectId,
    actorId: userId,
    request,
    isCore: core,
    patch: { recordingPolicy: form.get("recordingAllowed") === "on" ? "Allowed" : "Disabled" },
  });
  return back(request, projectId);
};

const scopesBulk: ProjectActionHandler = async ({ request, projectId, userId, form }) => {
  type CellWrite = { domainId: string; termId: string; scope: string };
  const writes: CellWrite[] = [];
  for (const [key, value] of form.entries()) {
    if (!key.startsWith("scope:")) continue;
    const [, domainId, termId] = key.split(":");
    if (!domainId || !termId) continue;
    writes.push({ domainId, termId, scope: String(value).trim() });
  }
  if (writes.length === 0) return back(request, projectId);
  await setProjectDomainScopes(projectId, writes, userId, request);
  return back(request, projectId);
};

const domains: ProjectActionHandler = async ({ request, projectId, userId, form }) => {
  await replaceProjectDomains(projectId, form.getAll("domainId").map(String), userId, request);
  return back(request, projectId);
};

const terms: ProjectActionHandler = async ({ request, projectId, userId, form }) => {
  await replaceProjectTerms(projectId, form.getAll("termId").map(String), userId, request);
  return back(request, projectId);
};

const CORE_ONLY_DETAIL_FIELDS = ["calendarEmail", "repoUrls", "githubTeamSlug", "slackChannelName"];

const details: ProjectActionHandler = async ({ request, projectId, userId, core, form }) => {
  const text = (name: string) => (form.get(name) as string | null) ?? "";
  if (!core && CORE_ONLY_DETAIL_FIELDS.some((f) => form.has(f))) {
    return { error: "Only Core or Admin can change the calendar address, GitHub repos, GitHub team or Slack channel." };
  }
  try {
    await updateProjectSettings({
      projectId,
      actorId: userId,
      request,
      isCore: core,
      patch: {
        figmaUrls: linesToList(text("figmaUrls")),
        deploymentUrl: text("deploymentUrl"),
        deploymentUrlPartnerVisible: form.get("deploymentUrlPartnerVisible") === "on",
        termCount: Number(text("termCount")),
        ...(core
          ? {
              calendarEmail: text("calendarEmail"),
              repoUrls: linesToList(text("repoUrls")),
              githubTeamSlug: text("githubTeamSlug"),
              slackChannelName: text("slackChannelName"),
            }
          : {}),
      },
    });
  } catch (err) {
    if (err instanceof BadRequestError) return { error: err.message };
    throw err;
  }
  return back(request, projectId);
};

export const PROJECT_DETAIL_ACTIONS: Record<string, ProjectActionHandler> = {
  pi,
  "infra-config": infraConfig,
  "partner-link": partnerIntent,
  "partner-end": partnerIntent,
  "partner-unlink": partnerIntent,
  "chart-string": chartString,
  header,
  summary,
  "link-save": linkIntent,
  "link-rename": linkIntent,
  "link-remove": linkIntent,
  "update-image": updateImage,
  status,
  visibility,
  recordingPolicy,
  scopesBulk,
  domains,
  terms,
  details,
};

const CORE_ONLY_INTENTS = [
  "scopesBulk",
  "domains",
  "terms",
  "visibility",
  "status",
  "chart-string",
  "recordingPolicy",
];

export async function runProjectDetailAction(ctx: ProjectActionContext): Promise<ProjectActionResult> {
  const intent = (ctx.form.get("intent") as string | null) ?? "details";
  if (CORE_ONLY_INTENTS.includes(intent) && !ctx.core) {
    return { error: "Only Core or Admin can change project settings." };
  }
  const handler = Object.hasOwn(PROJECT_DETAIL_ACTIONS, intent)
    ? PROJECT_DETAIL_ACTIONS[intent]
    : details;
  return handler(ctx);
}
