import { useFormDirty } from "~/hooks/useFormDirty";
import { SaveBar } from "~/components/ui/SaveBar";
import { Notice } from "~/components/ui/Notice";
import { PageTitle } from "~/components/PageTitle";
import { useEffect } from "react";
import { Form, useLoaderData, useNavigation } from "react-router";
import type { Route } from "./+types/portal.settings";
import { prisma } from "~/lib/db.server";
import { splitList } from "~/members/lib/list-input";
import {
  ProfileConflictError,
  ProfileValidationError,
  updateProfileFields,
} from "~/members/lib/profile-update.server";
import { PROFILE_ERRORS } from "~/members/lib/profile-page.server";
import { requireAuth, forbidden } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isValidTimezone } from "~/lib/timezone";
import { resolvePhotoUrl } from "~/lib/photo";
import { useToast } from "~/components/ui/toast";
import { PhotoUploadField } from "~/components/PhotoUploadField";
import { AppearanceSettingsBlock } from "~/components/settings/AppearanceSettingsBlock";
import { PasskeysSettingsBlock } from "~/components/settings/PasskeysSettingsBlock";
import { TimeZoneField } from "~/components/settings/TimeZoneField";
import { InfoTip } from "~/components/ui/floating";
import { NotificationsSettingsBlock } from "~/components/settings/NotificationsSettingsBlock";
import {
  loadOutsideNotificationSettings,
  notificationAudience,
  saveNotificationSettings,
} from "~/lib/notification-settings.server";
import { TextInput } from "~/components/ui/TextInput";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";

export const meta: Route.MetaFunction = () => [{ title: "Settings · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const me = await prisma.user.findUnique({
    where: { id: auth.user.sub },
    select: {
      firstName: true,
      lastName: true,
      pronouns: true,
      phoneNumber: true,
      classYear: true,
      majors: true,
      timeZone: true,
      photoUrl: true,
    },
  });
  if (!me) return redirectToLogin(request);
  const audience = await notificationAudience(auth, request);
  return {
    me,
    userId: auth.user.sub,
    photoPreviewUrl: await resolvePhotoUrl(me.photoUrl),
    notifications:
      audience === "portal"
        ? await loadOutsideNotificationSettings(auth.user.sub, audience, "/portal/settings")
        : null,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);

  const form = await request.formData();
  if (form.get("intent") === "notifications") {
    if ((await notificationAudience(auth, request)) !== "portal") return forbidden(request);
    return saveNotificationSettings(auth.user.sub, form, {
      audience: "portal",
      isAdmin: false,
      isCore: false,
    });
  }
  const firstName = (form.get("firstName") as string | null)?.trim() ?? "";
  const lastName = (form.get("lastName") as string | null)?.trim() ?? "";
  if (!firstName || !lastName) {
    return { error: PROFILE_ERRORS.name, field: "name" as const };
  }
  const classYearRaw = (form.get("classYear") as string | null)?.trim();
  const classYear = classYearRaw ? Number.parseInt(classYearRaw, 10) : null;
  if (classYearRaw && (Number.isNaN(classYear!) || classYear! < 2000 || classYear! > 2100)) {
    return { error: "Enter a valid class year (e.g. 2027).", field: "classYear" as const };
  }
  const timeZone = (form.get("timeZone") as string | null)?.trim() ?? "";
  if (timeZone && !isValidTimezone(timeZone)) {
    return { error: PROFILE_ERRORS.timeZone, field: "timeZone" as const };
  }
  const majors = splitList((form.get("major") as string | null) ?? "");
  try {
    await updateProfileFields(
      auth.user.sub,
      {
        firstName,
        lastName,
        pronouns: (form.get("pronouns") as string | null) ?? "",
        phoneNumber: (form.get("phoneNumber") as string | null) ?? "",
        classYear,
        majors,
        timeZone,
        photoUrl: (form.get("photoUrl") as string | null) ?? "",
      },
      { allowNetId: false, request },
    );
  } catch (e) {
    if (e instanceof ProfileValidationError || e instanceof ProfileConflictError) {
      return { error: PROFILE_ERRORS[e.field], field: e.field };
    }
    throw e;
  }
  return { ok: true as const };
}

const INLINE_ERROR_FIELDS: string[] = ["name", "phoneNumber", "classYear", "classYearLocked", "study", "timeZone"];

export default function PortalSettings({ actionData }: Route.ComponentProps) {
  const chrome = useOsChrome();
  const { me, userId, photoPreviewUrl, notifications } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const savingProfile =
    navigation.state !== "idle" &&
    navigation.formMethod?.toLowerCase() === "post" &&
    navigation.formData?.get("intent") !== "notifications";
  const error = actionData && "error" in actionData ? actionData.error : null;
  const profileForm = useFormDirty({ saving: savingProfile, failed: error !== null });
  const errorField = actionData && "field" in actionData ? actionData.field : null;
  const saved = actionData && "ok" in actionData ? actionData : null;
  const toast = useToast();

  useEffect(() => {
    if (saved) toast.success("Profile saved");
  }, [saved, toast]);

  const labelClass = "os-field-label mb-1.5 block";
  const fieldError = (...fields: string[]) =>
    error && errorField && fields.includes(errorField) ? (
      <p role="alert" className="mt-1.5 text-sm text-destructive">
        {error}
      </p>
    ) : null;

  return (
    <div className="max-w-3xl px-6 py-10 flex flex-col gap-8">
      <PageTitle hidden>Settings</PageTitle>

      {error && !(errorField && INLINE_ERROR_FIELDS.includes(errorField)) && (
        <Notice tone="danger">{error}</Notice>
      )}

      <section className="rounded-os-card bg-card p-5 border border-border">
        <h2 className={cn(chrome.sectionTitle, "mb-4")}>Profile</h2>
        <Form method="post" key={profileForm.formKey} ref={profileForm.formRef} className="os-form flex flex-col gap-4">
          <PhotoUploadField
            userId={userId}
            name={`${me.firstName ?? ""} ${me.lastName ?? ""}`.trim()}
            initialKey={me.photoUrl}
            initialPreviewUrl={photoPreviewUrl}
            readOnly={false}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="firstName" className={labelClass}>
                First name
              </label>
              <TextInput
                id="firstName"
                name="firstName"
                required
                defaultValue={me.firstName ?? ""}
              />
            </div>
            <div>
              <label htmlFor="lastName" className={labelClass}>
                Last name
              </label>
              <TextInput
                id="lastName"
                name="lastName"
                required
                defaultValue={me.lastName ?? ""}
              />
            </div>
          </div>
          {fieldError("name")}
          <div>
            <label htmlFor="pronouns" className={labelClass}>
              Pronouns
            </label>
            <TextInput
              id="pronouns"
              name="pronouns"
              placeholder="e.g. they/them"
              defaultValue={me.pronouns ?? ""}
            />
          </div>
          <div>
            <label htmlFor="phoneNumber" className={labelClass}>
              Phone number
            </label>
            <TextInput
              id="phoneNumber"
              name="phoneNumber"
              type="tel"
              placeholder="For interview scheduling"
              defaultValue={me.phoneNumber ?? ""}
            />
            {fieldError("phoneNumber")}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="classYear" className={labelClass}>
                Class year
              </label>
              <TextInput
                id="classYear"
                name="classYear"
                type="number"
                min={2000}
                max={2100}
                placeholder="e.g. 2027"
                defaultValue={me.classYear ?? ""}
              />
              {fieldError("classYear", "classYearLocked")}
            </div>
            <div>
              <label htmlFor="major" className={labelClass}>
                Major
              </label>
              <TextInput
                id="major"
                name="major"
                placeholder="e.g. Computer Science"
                defaultValue={me.majors.join(", ")}
              />
              {fieldError("study")}
            </div>
          </div>
          <div>
            <span className={`${labelClass} flex items-center gap-1.5`}>
              Time zone
              <InfoTip content="Session times across the portal show in this zone." />
            </span>
            <TimeZoneField defaultValue={me.timeZone} />
            {fieldError("timeZone")}
          </div>
          <SaveBar
            className="-mx-5 -mb-5 rounded-b-os-card"
            dirty={profileForm.dirty}
            saving={savingProfile}
            onDiscard={profileForm.discard}
          />
        </Form>
      </section>

      <section className="rounded-os-card bg-card p-5 border border-border">
        <h2 className={cn(chrome.sectionTitle, "mb-4")}>Appearance</h2>
        <AppearanceSettingsBlock />
      </section>

      {notifications && (
        <section id="notifications" className="flex scroll-mt-6 flex-col gap-4">
          <h2 className={chrome.sectionTitle}>Notifications</h2>
          <NotificationsSettingsBlock {...notifications} />
        </section>
      )}

      <section className="rounded-os-card bg-card p-5 border border-border">
        <h2 className={cn(chrome.sectionTitle, "mb-4")}>Passkeys</h2>
        <PasskeysSettingsBlock />
      </section>
    </div>
  );
}
