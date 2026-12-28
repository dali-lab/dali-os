import { redirect, useLoaderData } from "react-router";
import type { Route } from "./+types/hiring.settings";
import { requireAuth, unauthorized, forbidden } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { memberActor } from "~/lib/events/emit.server";
import { isCore } from "~/lib/roles";
import { HIRING_PROCESS_ID } from "~/lib/process-ids";
import { ensureHiringFolder } from "~/drive/lib/drive-roots.server";
import { setFormPublished } from "~/forms/lib/form-publish.server";
import { listSelectableForms } from "~/projects/lib/form-slots";
import {
  clearOnboardingFormBinding,
  getOnboardingFormBinding,
  setOnboardingFormBinding,
} from "~/members/lib/onboarding-form.server";
import { DriveReceivers } from "~/components/drive/DriveReceivers";
import { FormBindingRow } from "~/forms/components/FormBindingRow";
import { PageTitle } from "~/components/PageTitle";
import { SectionHeading } from "~/components/SectionHeading";
import { SettingsLinkSection } from "~/components/SettingsLinkSection";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";

export const meta: Route.MetaFunction = () => [{ title: "Hiring settings · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub, request))) return redirect("/");
  const [profileForm, selectableForms, hiringFolderId] = await Promise.all([
    getOnboardingFormBinding(),
    listSelectableForms(),
    ensureHiringFolder(auth.user.sub),
  ]);
  return { profileForm, selectableForms, hiringFolderId };
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return unauthorized(request);
  if (!(await isCore(auth.user.sub, request))) return forbidden(request);

  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");

  if (intent === "bind-profile-form") {
    const formId = String(form.get("formId") ?? "");
    if (!formId) return Response.json({ error: "Choose a form to use." }, { status: 400 });
    const result = await setOnboardingFormBinding(formId, auth.user.sub, request, undefined, {
      allowMove: form.get("allowMove") === "1",
    });
    if (!result.ok) {
      return Response.json({ error: result.error, needsMove: result.needsMove ?? false }, { status: result.needsMove ? 409 : 400 });
    }
    return Response.json({ ok: true });
  }

  if (intent === "clear-profile-form") {
    await clearOnboardingFormBinding(auth.user.sub, request);
    return Response.json({ ok: true });
  }

  if (intent === "set-form-published") {
    const binding = await getOnboardingFormBinding();
    if (!binding) return Response.json({ error: "Choose a form first." }, { status: 400 });
    const result = await setFormPublished(binding.formId, form.get("published") === "1", {
      clearWindow: true,
      actor: memberActor(auth.user.sub),
      request,
    });
    if ("error" in result) return Response.json({ error: result.error }, { status: 400 });
    return Response.json({ ok: true });
  }

  return Response.json({ error: "Unknown intent" }, { status: 400 });
}

export default function HiringSettingsPage() {
  const { profileForm, selectableForms, hiringFolderId } = useLoaderData<typeof loader>();
  const os = useOsChrome();
  return (
    <div className="flex max-w-reading flex-col gap-4">
      <PageTitle hidden>Hiring settings</PageTitle>
      <section className={cn(os.panel, os.panelPad, "flex flex-col gap-4")}>
        <SectionHeading title="New members" />
        <FormBindingRow
          title="Profile form"
          description="New members fill this in to finish onboarding. Their answers fill in their profile."
          binding={profileForm}
          forms={selectableForms}
          action="/hiring/settings"
          bindIntent="bind-profile-form"
          clearIntent="clear-profile-form"
          publishSlot="onboarding-profile"
          removeDescription="New members won't have a profile form to fill in until another is chosen. Submitted responses are kept."
          openNote="New members can fill this form now."
          unpublishedNote="New members won't be asked to fill it in."
        />
      </section>
      <DriveReceivers
        processType="HiringCycle"
        processId={HIRING_PROCESS_ID}
        within={hiringFolderId}
        title="Folders"
        description="Where new hiring forms and application templates are saved. Pick any folder inside the Hiring folder in Core."
      />
      <SettingsLinkSection
        title="Email templates"
        description="The words in every hiring email, from interview invites to decisions."
        link={{ label: "Open", to: "/core/communications/email" }}
      />
    </div>
  );
}
