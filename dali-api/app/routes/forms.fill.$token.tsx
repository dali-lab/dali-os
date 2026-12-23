import { Link, redirect, useLoaderData } from "react-router";
import type { Route } from "./+types/forms.fill.$token";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { findMemberRecord } from "~/lib/roles";
import {
  closedFormMeta,
  formAccessMeta,
  formFillAccess,
  loadPublicForm,
  ordinaryFillBlock,
} from "~/forms/lib/public-form";
import { applicantFillRedirect } from "~/forms/lib/form-usages.server";
import {
  loadEditableResponse,
  loadResponseForEditing,
} from "~/forms/lib/form-response.server";
import { canFillEducationForm, educationFillBlock } from "~/education/lib/feedback.server";
import { canBuildForm } from "~/forms/lib/form-access.server";
import {
  MemberFormFillView,
  MemberFormShell,
} from "~/forms/components/MemberFormFillView";
import { buttonClasses } from "~/components/ui/Button";
import { formPreviewText } from "~/forms/lib/form-preview";
import { linkPreviewTags } from "~/lib/preview-image/link-preview-tags";
import { useOsShellRoot } from "~/lib/os-shell";
import { formatApplicationDateTime } from "~/lib/timezone";

export const meta: Route.MetaFunction = ({ data }) => {
  const form = data as { name?: string; previewText?: string } | undefined;
  const title = form?.name ?? "Form";
  return linkPreviewTags({ title, pageTitle: `${title} · DALI OS`, description: form?.previewText, noindex: true });
};

// Token-addressed fill route. Who may fill is the form's audience setting
// (Members / SignedIn / Groups / Public), gated by formFillAccess — the same
// gate the submit endpoint uses. Public-audience forms render without a
// session; signed-in fills are identified by the session (no name/email
// capture), which is what lets a submission be interpreted into
// StaffingPreference for the member. Reuses loadPublicForm (token-addressed,
// published-only) for the form body.
export async function loader({ request, params }: Route.LoaderArgs) {
  const meta = await formAccessMeta(params.token!);
  const closed = meta ? null : await closedFormMeta(params.token!);
  if (!meta && !closed) throw new Response("Not found", { status: 404 });

  // Optional session: only non-public audiences require one.
  const auth = await requireAuth(request);
  const userId = auth.ok ? auth.user.sub : null;

  if (closed) {
    const elsewhere = await applicantFillRedirect(closed.id);
    if (elsewhere) return redirect(elsewhere);
    const access = await formFillAccess(closed, userId, request);
    if (access === "login") return redirectToLogin(request);
    if (access === "denied") return { accessDenied: true as const, name: closed.name };
    const block = userId ? await ordinaryFillBlock(closed.id, userId) : null;
    return {
      accessDenied: false as const,
      closed: true as const,
      name: closed.name,
      previewText: "This form is closed.",
      closedAt: closed.closedAt ? formatApplicationDateTime(closed.closedAt) : null,
      submittedAt: block ? formatApplicationDateTime(block.at) : null,
      editFormHref:
        userId && (await canBuildForm(userId, closed.id, request)) ? `/forms/edit/${closed.id}` : null,
    };
  }
  if (!meta) throw new Response("Not found", { status: 404 });

  // Education feedback context riding the fill URL (?session= / ?offering=).
  // Validated server-side; carried into the submit body so the submission
  // records its education scope.
  const url = new URL(request.url);
  let educationSessionId = url.searchParams.get("session");
  let educationOfferingId = url.searchParams.get("offering");

  if (educationSessionId || educationOfferingId) {
    // Education-context fills bypass the audience gate: enrollment (or an
    // instructor assignment) is their authorization, and a session is
    // required so the submission is attributable. The context is validated
    // for EVERYONE — a bogus ?session= must not show a member a form the
    // audience gate would deny them.
    if (!userId) return redirectToLogin(request);
    const admitted = await canFillEducationForm({
      token: params.token!,
      userId,
      sessionId: educationSessionId,
      offeringId: educationOfferingId,
    });
    if (!admitted) {
      if (!(await findMemberRecord(userId))) return redirect("/");
      // A member with a stale education link falls back to the ordinary
      // gate below, as a plain fill (submit would 403 the dead context).
      educationSessionId = null;
      educationOfferingId = null;
    }
  }
  if (!educationSessionId && !educationOfferingId) {
    // A hiring/partner application form is filled on its feature's applicant
    // route, which runs its own gate. Send a stray token link there rather
    // than through the audience gate the applicant is bound to fail.
    const elsewhere = await applicantFillRedirect(meta.id);
    if (elsewhere) return redirect(elsewhere);

    const access = await formFillAccess(meta, userId, request);
    if (access === "login") return redirectToLogin(request);
    if (access === "denied") {
      return { accessDenied: true as const, name: meta.name };
    }
  }

  const editFormHref =
    userId && (await canBuildForm(userId, meta.id, request)) ? `/forms/edit/${meta.id}` : null;

  // Pass the user's id (when signed in) so member-scoped reference sources
  // (e.g. a bid's domain dropdown limited to the member's own eligibility)
  // populate; they resolve to [] on anonymous fills.
  // Editing your own response loads the version it was answered against, not
  // the latest. Any refusal falls through to the ordinary panel.
  if (userId && !educationSessionId && !educationOfferingId && url.searchParams.get("edit") === "1") {
    const editing = await loadResponseForEditing({ token: params.token!, userId, request });
    if (!("error" in editing)) {
      return {
        accessDenied: false as const,
        ...editing.form,
        token: params.token!,
        educationSessionId: null,
        educationOfferingId: null,
        next: null,
        alreadySubmitted: null,
        canEdit: false,
        editingAnswers: editing.answers,
        tileSeed: null,
        saveProgress: false,
        userId,
        editFormHref,
      };
    }
  }

  const form = await loadPublicForm(params.token!, userId);
  if (!form) throw new Response("Not found", { status: 404 });

  // Already-submitted gate: education fills are one per session (or offering);
  // anonymous fills have no identity to key on. ordinaryFillBlock returns the
  // prior submission for a bound staffing form (one-and-done) or for an ordinary
  // oneResponsePerMember form, mirroring submitMemberForm's 409 gate.
  const block = !userId
    ? null
    : educationSessionId || educationOfferingId
      ? await educationFillBlock({
          formId: form.formId,
          userId,
          sessionId: educationSessionId,
          offeringId: educationOfferingId,
        })
      : await ordinaryFillBlock(form.formId, userId);

  const canEdit =
    block && userId && !educationSessionId && !educationOfferingId
      ? "ok" in (await loadEditableResponse({ token: params.token!, userId, request }))
      : false;

  // Where to send the member after they submit — carried by the app-lock gate
  // (layout.tsx) as ?next so a gated fill returns them to the page they were
  // headed for. Local paths only (leading single slash), to avoid an open
  // redirect off a hand-crafted link.
  const nextParam = url.searchParams.get("next");
  const next =
    nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//")
      ? nextParam
      : null;

  // loadPublicForm doesn't echo the token back; the submit endpoint is
  // addressed by it, so pass it through explicitly.
  return {
    accessDenied: false as const,
    ...form,
    previewText: formPreviewText(form.description, meta.closesAt),
    token: params.token!,
    educationSessionId,
    educationOfferingId,
    next,
    alreadySubmitted: block ? { at: block.at.toISOString() } : null,
    canEdit,
    editingAnswers: null,
    tileSeed: form.formId,
    saveProgress: true,
    userId,
    editFormHref,
  };
}

export default function MemberFormFill() {
  useOsShellRoot(true);
  const data = useLoaderData<typeof loader>();
  if (data.accessDenied) {
    return (
      <div className="os-shell min-h-screen bg-os-bg text-foreground">
        <MemberFormShell allowExit>
          <div className="text-center py-10">
            <h1 className="font-heading text-xl font-bold text-foreground">
              You don't have access to this form
            </h1>
            <p className="text-sm text-muted-foreground mt-2">
              "{data.name}" is limited to a specific audience. If you think you
              should have access, contact whoever sent you this link.
            </p>
          </div>
        </MemberFormShell>
      </div>
    );
  }
  if ("closed" in data) {
    return (
      <div className="os-shell min-h-screen bg-os-bg text-foreground">
        <MemberFormShell allowExit editFormHref={data.editFormHref}>
          <div className="text-center py-10">
            <h1 className="font-heading text-xl font-bold text-foreground">
              This form is closed
            </h1>
            <p className="text-sm text-muted-foreground mt-2">
              {data.closedAt
                ? `"${data.name}" closed on ${data.closedAt}.`
                : `"${data.name}" isn't taking responses right now.`}
            </p>
            <p className="text-sm text-muted-foreground mt-2">
              {data.submittedAt
                ? `You submitted it on ${data.submittedAt}.`
                : "If you still need to respond, contact whoever sent you this link."}
            </p>
          </div>
        </MemberFormShell>
      </div>
    );
  }
  if (data.alreadySubmitted) {
    return (
      <div className="os-shell min-h-screen bg-os-bg text-foreground">
        <MemberFormShell allowExit editFormHref={data.editFormHref}>
          <div className="text-center py-10">
            <h1 className="font-heading text-xl font-bold text-foreground">
              You've already filled out this form
            </h1>
            <p className="text-sm text-muted-foreground mt-2">
              You submitted "{data.name}" on{" "}
              {new Date(data.alreadySubmitted.at).toLocaleDateString(undefined, {
                month: "long",
                day: "numeric",
                year: "numeric",
              })}
              .
            </p>
            {data.canEdit && (
              <Link
                to="?edit=1"
                className={buttonClasses("secondary", "md", "mt-6 mr-2")}
              >
                Edit your response
              </Link>
            )}
            {data.next && (
              <Link to={data.next} className={buttonClasses("primary", "md", "mt-6")}>
                Continue
              </Link>
            )}
          </div>
        </MemberFormShell>
      </div>
    );
  }
  return (
    <div className="os-shell min-h-screen bg-os-bg text-foreground">
      <MemberFormShell allowExit flush={Boolean(data.tileSeed)} editFormHref={data.editFormHref}>
        <MemberFormFillView
          data={data}
          next={data.next}
          tileSeed={data.tileSeed}
          allowExit
          saveProgress={data.saveProgress}
          progressUserId={data.userId}
          editing={data.editingAnswers ? { answers: data.editingAnswers } : undefined}
          extraBody={
            data.educationSessionId || data.educationOfferingId
              ? {
                  educationSessionId: data.educationSessionId,
                  educationOfferingId: data.educationOfferingId,
                }
              : undefined
          }
        />
      </MemberFormShell>
    </div>
  );
}
