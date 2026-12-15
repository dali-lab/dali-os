import { redirect, useLoaderData } from "react-router";
import type { Route } from "./+types/alumni.onboarding";
import { requireAuth } from "~/lib/auth";
import { pickSafeLoginNext, redirectToLogin } from "~/lib/login-next";
import { getUserRoles } from "~/lib/roles";
import { prisma } from "~/lib/db.server";
import { readOnlyRoles } from "~/lib/read-only-roles.server";
import { BadRequestError } from "~/lib/http-error";
import {
  advanceOnboardingStep,
  backToStart,
  choosePath,
  finishOnboarding,
  loadOnboardingProgress,
  loadOnboarding,
  saveAbout,
  saveBasedIn,
  saveHometown,
  saveStudy,
  confirmDetails,
  removeJob,
  saveJob,
} from "~/alumni/lib/alumni-onboarding.server";
import { reportHistoryCorrection } from "~/members/lib/alumni-history.server";
import { saveOverallRoles, setLegacyRole, unsetLegacyRole } from "~/members/lib/legacy-roles.server";
import { confirmQuestFields } from "~/alumni/lib/alumni-game.server";
import { importExperiences } from "~/members/lib/profile-page.server";
import { isStudentAddress, withoutStudentAddresses } from "~/alumni/lib/alumni-onboarding";
import { listContactEmailOptions, runContactEmailIntent } from "~/members/lib/contact-email.server";
import { parseJsonList } from "~/members/lib/open-to";
import { ProfileConflictError, ProfileValidationError } from "~/members/lib/profile-update.server";
import { AlumniOnboarding } from "~/components/alumni-onboarding/AlumniOnboarding";

export const meta: Route.MetaFunction = () => [{ title: "Welcome back · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const userId = auth.user.sub;
  const roles = await readOnlyRoles(userId, request);
  if (!roles.hasAlumniView) return redirect("/");

  const [data, contactEmail, progress, avatar] = await Promise.all([
    loadOnboarding(userId),
    listContactEmailOptions(userId),
    loadOnboardingProgress(userId),
    prisma.pixelAvatar.findUnique({ where: { userId }, select: { userId: true } }),
  ]);
  const next = pickSafeLoginNext(new URL(request.url).searchParams.get("next"));
  return { ...data, contactEmail: withoutStudentAddresses(contactEmail), ...progress, hasAvatar: Boolean(avatar), next };
}

const text = (form: FormData, key: string) => String(form.get(key) ?? "");
const on = (form: FormData, key: string) => form.get(key) === "on";

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return Response.json({ error: "Sign in again to continue." }, { status: 401 });
  const userId = auth.user.sub;
  const roles = await getUserRoles(userId, request);
  if (!roles.hasAlumniView) {
    return Response.json({ error: "Not available." }, { status: 403 });
  }

  const form = await request.formData();
  if (text(form, "intent") === "choose-contact-email" && isStudentAddress(text(form, "address"))) {
    return Response.json({ error: "A student @dartmouth.edu address can't be used. Pick another address." }, { status: 400 });
  }
  const contact = await runContactEmailIntent(text(form, "intent"), form, userId, request);
  if (contact) {
    if ("ok" in contact && contact.status !== "code_sent") {
      await confirmQuestFields(userId, ["email"]);
      await advanceOnboardingStep(userId, "details");
    }
    return Response.json(contact, { status: "error" in contact ? 400 : 200 });
  }
  try {
    switch (text(form, "intent")) {
      case "choose-path": {
        const path = text(form, "path");
        if (path !== "form" && path !== "lab") throw new BadRequestError("Unknown path.");
        await choosePath(userId, path);
        break;
      }
      case "back-to-start":
        await backToStart(userId);
        break;
      case "advance":
        await confirmDetails(userId);
        await advanceOnboardingStep(userId, "about");
        break;
      case "save-class":
        await saveStudy(userId, {
          classYear: text(form, "classYear"),
          majors: parseJsonList(text(form, "majors")),
          minors: parseJsonList(text(form, "minors")),
        });
        break;
      case "save-based-in":
        await saveBasedIn(userId, {
          currentLocation: text(form, "currentLocation"),
          currentLocationGeonameId: text(form, "currentLocationGeonameId"),
        });
        break;
      case "report-history":
        if (text(form, "note").trim() === "") throw new BadRequestError("The note is empty.");
        await reportHistoryCorrection(userId, text(form, "note"));
        break;
      case "set-role": {
        const domainId = text(form, "domainId");
        if (domainId === "") await unsetLegacyRole(userId, text(form, "projectId"));
        else await setLegacyRole(userId, text(form, "projectId"), domainId);
        break;
      }
      case "save-roles":
        await saveOverallRoles(userId, parseJsonList(text(form, "domainIds")));
        break;
      case "import-experiences": {
        const result = await importExperiences(form, userId, userId);
        return Response.json(result ?? { ok: true }, { status: result && "error" in result ? 400 : 200 });
      }
      case "remove-work":
        await removeJob(userId, text(form, "id"));
        break;
      case "save-hometown":
        await saveHometown(userId, text(form, "hometown"));
        break;
      case "save-work":
        await saveJob(userId, {
          id: text(form, "id") || undefined,
          position: text(form, "position"),
          company: text(form, "company"),
          location: text(form, "location"),
          current: on(form, "current"),
          startYear: text(form, "startYear"),
          endYear: text(form, "endYear"),
        });
        break;
      case "save-about":
        await saveAbout(userId, {
          funFact: text(form, "funFact"),
          outsideOfWork: text(form, "outsideOfWork"),
          askMeAbout: parseJsonList(text(form, "askMeAbout")),
          linkedinUrl: text(form, "linkedinUrl"),
          personalSite: text(form, "personalSite"),
          birthday: text(form, "birthday"),
          dietaryRestrictions: text(form, "dietaryRestrictions"),
          dietaryNone: on(form, "dietaryNone"),
        });
        await advanceOnboardingStep(userId, "openTo");
        break;
      case "finish":
        await finishOnboarding(userId, {
          coffeeChats: on(form, "coffeeChats"),
          resumeReviews: on(form, "resumeReviews"),
          mentoring: on(form, "mentoring"),
          speaking: on(form, "speaking"),
        });
        break;
      default:
        return Response.json({ error: "Unknown action." }, { status: 400 });
    }
  } catch (e) {
    if (e instanceof BadRequestError || e instanceof ProfileValidationError || e instanceof ProfileConflictError) {
      return Response.json({ error: e.message }, { status: 400 });
    }
    throw e;
  }
  return Response.json({ ok: true });
}

export default function AlumniOnboardingRoute() {
  const data = useLoaderData<typeof loader>();
  return <AlumniOnboarding data={data} />;
}
