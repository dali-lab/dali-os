import { redirect } from "react-router";
import type { Route } from "./+types/core.settings";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore } from "~/lib/roles";
import { CORE_SETTINGS_CLUSTER, coreHandle } from "~/core/coreNav";
import { ClusterHub } from "~/components/ClusterHub";

export const handle = coreHandle("settings");

export const meta: Route.MetaFunction = () => [{ title: "Core settings · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub, request))) return redirect("/");
  return { ok: true };
}

export default function CoreSettingsPage() {
  return <ClusterHub cluster={CORE_SETTINGS_CLUSTER} />;
}
