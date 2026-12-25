import { settingsHandle } from "~/components/settings/settings-tabs";
import { requireAuth, unauthorized, forbidden, isPartnerAccount, isLabMemberSession } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { isAdmin, isCore } from "~/lib/roles";
import { NotificationsSettingsBlock } from "~/components/settings/NotificationsSettingsBlock";
import { digestHourOptions, digestHourToStore } from "~/components/settings/digest-hours";
import { loadDigestSchedule } from "~/lib/settings-page.server";
import { saveNotificationSettings } from "~/lib/notification-settings.server";
import { useSettingsData } from "./settings";
import type { Route } from "./+types/settings.notifications";

export const handle = settingsHandle("notifications");
export const meta: Route.MetaFunction = () => [{ title: "Notifications · Settings · DALI OS" }];

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return unauthorized(request);
  if (!(await isLabMemberSession(auth, request))) return forbidden(request);
  if (await isPartnerAccount(auth)) return forbidden(request);

  const form = await request.formData();

  const hour = form.has("hour") ? Number(form.get("hour")) : null;
  const { dailyHour } = hour === null ? { dailyHour: 0 } : await loadDigestSchedule();
  if (hour !== null && !digestHourOptions(dailyHour).includes(hour)) {
    return { ok: false as const, error: "Pick one of the listed times." };
  }

  const saved = await saveNotificationSettings(auth.user.sub, form, {
    audience: "member",
    isAdmin: await isAdmin(auth.user.sub),
    isCore: await isCore(auth.user.sub),
  });
  if (saved.ok && hour !== null) {
    await prisma.user.update({
      where: { id: auth.user.sub },
      data: { digestHourEt: digestHourToStore(hour, dailyHour) },
    });
  }
  return saved;
}

export default function SettingsNotifications() {
  const data = useSettingsData();
  return <NotificationsSettingsBlock {...data.notifications} />;
}
