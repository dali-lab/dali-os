import { redirect } from "react-router";
import type { Route } from "./+types/forms.edit.$formId";
import { requireAuth, forbidden, redirectToPortalUnlessLabMember } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { canBuildForm, canCreateForm, canSeeForm } from "~/forms/lib/form-access.server";
import type { DriveNoticeKey } from "~/drive/lib/drive-notices";
import { prisma } from "~/lib/db.server";
import { updateFormFields } from "~/forms/lib/form-page.server";
import {
  loadFormForEdit,
  runFormsAction,
} from "~/forms/lib/forms-data";
import { driveFolderCrumbs } from "~/drive/lib/drive-crumbs.server";
import { PageIcon } from "~/components/PageIcon";
import { formUsages, managingUsage } from "~/forms/lib/form-usages.server";
import { mappedQuestionFeatures } from "~/forms/lib/mapped-questions.server";
import { formFillers } from "~/forms/lib/prefill.server";
import {
  loadFormHiringLinks,
  unlinkHiringForm,
} from "~/forms/lib/form-links.server";
import { FormDetail } from "~/forms/components/FormDetail";
import { currentTabSearch, formViewOf } from "~/forms/components/ResultsControls";
import { parsePageParam } from "~/lib/pagination";
import { loadVersionResponses } from "~/forms/lib/version-responses.server";
import {
  applyResultColumnOp,
  parseResultColumns,
} from "~/forms/lib/response-columns";
import { parseColumnOp } from "~/forms/lib/column-ops";
import { unionResponseColumns } from "~/forms/lib/answer-rows.server";
import type { Question } from "~/types";
import { parseFormDataJson } from "~/lib/safe-json";
import { loadVersionSummary } from "~/forms/lib/version-summary.server";
import { parseAnswerFilters } from "~/forms/lib/answer-filters";
import { driveRootCrumbs } from "~/drive/lib/drive-crumbs";
import { getCollabToken } from "~/lib/collab-token.server";
import { deleteFormResponse } from "~/forms/lib/form-response.server";
import {
  loadTrackerCounts,
  loadTrackerList,
  sendFormReminder,
} from "~/forms/lib/form-tracker.server";

export const meta: Route.MetaFunction = ({ data }) => [
  { title: `${(data as any)?.form?.name ?? "Form"} · Forms · DALI OS` },
];

// Drive is the canonical home for forms — declare the full trail rooted there.
// The old Forms-folder ancestry is dropped since Forms no longer has a
// standalone area; Drive > <form name> is sufficient.
// The literal "edit" URL segment carries no location and is dropped by
// Breadcrumbs' DROPPED_SEGMENTS.
export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const d = data as {
      form?: { name: string; iconEmoji: string | null };
      driveCrumbs?: { scope: string; folders: { id: string; title: string; iconEmoji: string | null }[] } | null;
    } | undefined;
    if (!d?.form) return null;
    const scope = d.driveCrumbs?.scope ?? "lab";
    return [
      ...driveRootCrumbs(scope),
      ...(d.driveCrumbs?.folders ?? []).map((f) => ({
        label: f.title || "Untitled folder",
        to: `/drive?scope=${scope}&folder=${f.id}`,
        icon: <PageIcon iconEmoji={f.iconEmoji} />,
      })),
      {
        label: d.form.name,
        emoji: d.form.iconEmoji,
        icon: d.form.iconEmoji ? <PageIcon iconEmoji={d.form.iconEmoji} /> : undefined,
      },
    ];
  },
};

// Where a caller who may not build this form lands. Drive lists every form the
// viewer can see but links each one here, so a viewer without edit (a scoped
// folder's member, a View share) used to bounce to the home page. A published
// form opens for filling; otherwise Drive, with a one-shot notice.
async function viewerRedirect(userId: string, formId: string, request: Request) {
  const toDrive = (notice: DriveNoticeKey, scope = "lab", folderPageId: string | null = null) =>
    redirect(`/drive?scope=${scope}${folderPageId ? `&folder=${folderPageId}` : ""}&notice=${notice}`);
  if (!(await canSeeForm(userId, formId, request))) return toDrive("form-no-access");
  const form = await prisma.form.findUnique({
    where: { id: formId },
    select: { published: true, publicToken: true, folderPageId: true },
  });
  if (!form) return toDrive("form-no-access");
  if (form.published && form.publicToken) return redirect(`/forms/fill/${form.publicToken}`);
  const crumbs = await driveFolderCrumbs(form.folderPageId, userId, request);
  return toDrive("form-view-only", crumbs?.scope ?? "lab", form.folderPageId);
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const portalRedirect = await redirectToPortalUnlessLabMember(auth, request);
  if (portalRedirect) return portalRedirect;
  if (!(await canBuildForm(auth.user.sub, params.formId, request))) {
    return viewerRedirect(auth.user.sub, params.formId, request);
  }

  const url = new URL(request.url);
  if (url.searchParams.get("tracker") === "list") {
    return Response.json({ list: await loadTrackerList(params.formId) });
  }

  const currentTab = currentTabSearch(url.searchParams);
  if (currentTab) return redirect(`${url.pathname.replace(/\.data$/, "")}${currentTab}`);

  const form = await loadFormForEdit(params.formId);
  if (!form) return redirect("/drive?notice=form-gone");
  // Terms for term-scoped reference questions (e.g. projects active in a
  // chosen term). Newest first so the most likely choices are at the top.
  const [terms, projects, usages, hiringLinks, driveCrumbs] =
    await Promise.all([
      prisma.term.findMany({
        orderBy: { sortKey: "desc" },
        select: { id: true, code: true },
      }),
      prisma.project.findMany({
        where: { isPrivate: false, status: { not: "Archived" } },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      formUsages(params.formId),
      loadFormHiringLinks(params.formId),
      driveFolderCrumbs(form.folderPageId, auth.user.sub, request),
    ]);
  // When a feature owns this form's distribution (hiring cycle, education
  // offering, staffing, partner), the generic publish/audience settings are
  // hidden — access is governed by that feature, not the Form.
  const managing = managingUsage(usages);

  // Results are per version: `?tab=summary&version=N`, the latest when N is omitted.
  const tab = formViewOf(url.searchParams);
  const resultsVersion =
    tab === "summary" || tab === "responses"
      ? (form.versions.find(
          (v) => String(v.versionNumber) === url.searchParams.get("version"),
        ) ?? form.versions[form.versions.length - 1])
      : undefined;
  const summaryActive = resultsVersion != null && tab === "summary";
  const answers = resultsVersion
    ? parseAnswerFilters(url.searchParams, resultsVersion.questions)
    : [];
  const summary =
    summaryActive && resultsVersion
      ? await loadVersionSummary(form.id, resultsVersion, {
          slot: url.searchParams.get("slot") ?? "",
          answers,
        })
      : null;
  const results = resultsVersion && !summaryActive
    ? await loadVersionResponses(form.id, resultsVersion.id, {
        page: parsePageParam(url.searchParams.get("page")),
        q: url.searchParams.get("q") ?? "",
        slot: url.searchParams.get("slot") ?? "",
        answers,
        questions: resultsVersion.questions,
        columns: form.responseColumns,
      })
    : null;
  const tracker = resultsVersion ? await loadTrackerCounts(params.formId) : null;

  return {
    results,
    summary,
    tracker,
    form,
    terms,
    projects,
    mappedQuestions: Object.fromEntries(await mappedQuestionFeatures(params.formId)),
    fillers: await formFillers(params.formId),
    usages,
    managing,
    hiringLinks,
    driveCrumbs,
    page: { workspaceType: form.workspaceType, workspaceId: form.workspaceId },
    // Session cookie forwarded to the client so FormBuilderTab can authenticate
    // its Hocuspocus connection for the form's structured collab room.
    collabToken: await getCollabToken(request),
  };
}

function isEmptyQuestionList(raw: FormDataEntryValue | null): boolean {
  const parsed = parseFormDataJson(raw);
  return Array.isArray(parsed) && parsed.length === 0;
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (!(await canBuildForm(auth.user.sub, params.formId, request)))
    return forbidden(request);

  // Read formData once so we can branch on intent without consuming the stream.
  const formData = await request.formData();
  const intent = formData.get("intent") as string | null;

  // The gate above is for this route's form; a builder of one form must not
  // reach another through a crafted id. Check EVERY id value — the action
  // parser keeps the last one, get() would only vet the first.
  if (
    formData
      .getAll("id")
      .some((v) => typeof v !== "string" || (v !== "" && v !== params.formId))
  )
    return forbidden(request);

  // Creating lands in a folder, not in this form — gate on the destination
  // like /api/forms does (the id guard above can't cover an id-less intent).
  if (intent === "create-form") {
    const folder = (formData.get("folderPageId") as string | null) || null;
    if (!(await canCreateForm(auth.user.sub, folder, request)))
      return forbidden(request);
  }

  if (intent === "unlink-hiring-form") {
    const linkType = formData.get("linkType") as "application" | "challenge";
    const cycleId = (formData.get("cycleId") as string) || undefined;
    const cycleDomainFormId =
      (formData.get("cycleDomainFormId") as string) || undefined;
    const result = await unlinkHiringForm(
      { formId: params.formId, linkType, cycleId, cycleDomainFormId },
      auth.user.sub,
    );
    return Response.json(result, { status: "error" in result ? 400 : 200 });
  }

  if (intent === "delete-form-response") {
    const submissionId = formData.get("submissionId");
    if (typeof submissionId !== "string" || !submissionId) {
      return Response.json({ error: "Invalid input" }, { status: 400 });
    }
    const deleted = await deleteFormResponse({
      formId: params.formId,
      submissionId,
      actorId: auth.user.sub,
      request,
    });
    if ("error" in deleted)
      return Response.json({ error: deleted.error }, { status: deleted.status });
    return deleted;
  }

  if (intent === "response-column") {
    const op = parseColumnOp(parseFormDataJson(formData.get("op")));
    if (!op) return Response.json({ error: "Invalid input" }, { status: 400 });
    const [form, versions] = await Promise.all([
      prisma.form.findUnique({ where: { id: params.formId }, select: { responseColumns: true } }),
      prisma.formVersion.findMany({
        where: { formId: params.formId },
        select: { versionNumber: true, questions: true },
      }),
    ]);
    if (!form) return Response.json({ error: "Not found" }, { status: 404 });
    const next = applyResultColumnOp(
      parseResultColumns(form.responseColumns),
      op,
      unionResponseColumns(
        versions.map((v) => ({
          versionNumber: v.versionNumber,
          questions: (v.questions as unknown as Question[]) ?? [],
        })),
      ),
    );
    if (!next) return Response.json({ error: "Unknown column" }, { status: 400 });
    await updateFormFields(params.formId, { responseColumns: next }, auth.user.sub, { request });
    return { ok: true };
  }

  if (intent === "send-form-reminder") {
    const message = formData.get("message");
    if (typeof message !== "string") {
      return Response.json({ error: "Invalid input" }, { status: 400 });
    }
    const sent = await sendFormReminder({
      formId: params.formId,
      actorId: auth.user.sub,
      message,
      request,
    });
    if ("error" in sent) return Response.json({ error: sent.error }, { status: sent.status });
    return sent;
  }

  if (intent === "save-draft" && isEmptyQuestionList(formData.get("questions"))) {
    const form = await prisma.form.findUnique({
      where: { id: params.formId },
      select: { draftQuestions: true, _count: { select: { versions: true } } },
    });
    // An open builder reports no questions when someone else discards the draft.
    if (form && form.draftQuestions === null && form._count.versions > 0) return { ok: true };
  }

  const result = await runFormsAction(formData, auth.user.sub, request);
  if ("error" in result)
    return Response.json({ error: result.error }, { status: result.status });
  return result;
}

export default FormDetail;
