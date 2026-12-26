import { PageTitle } from "~/components/PageTitle";
import { Outlet, useLoaderData, useLocation } from "react-router";
import type { Route } from "./+types/core.communications";
import { coreClusterByKey, coreHandle } from "~/core/coreNav";
import { requireCommsViewer } from "~/core/lib/communications.server";
import { useFeatureFlags } from "~/components/FeatureFlags";
import { LISTSERV_PATH, LISTSERV_SETTINGS_PATH } from "~/core/lib/listserv";
import { PageRowControlsScope, PageTabRow } from "~/components/os-page";

export const handle = coreHandle("communications");

export const meta: Route.MetaFunction = () => [
  { title: "Communications · Core · DALI OS" },
];

export async function loader({ request }: Route.LoaderArgs) {
  const viewer = await requireCommsViewer(request);
  return { isAdmin: viewer.roles.isAdmin };
}

export default function CoreCommunicationsLayout() {
  const cluster = coreClusterByKey("communications")!;
  const flags = useFeatureFlags();
  const { isAdmin } = useLoaderData<typeof loader>();
  const { pathname, search } = useLocation();
  const onListserv = isAdmin && pathname === LISTSERV_PATH;
  const settingsOpen = onListserv && new URLSearchParams(search).get("tab") === "settings";
  const tabs = cluster.sections
    .filter((s) => !s.flag || flags[s.flag])
    .map((s) => ({ label: s.label, icon: s.icon, href: s.to, active: !settingsOpen && (pathname === s.to || pathname.startsWith(`${s.to}/`)) }));
  return (
    <PageRowControlsScope>
      <div className="flex flex-col gap-6">
        <PageTitle hidden>{cluster.label}</PageTitle>
        <PageTabRow
          tabs={tabs}
          label="Communications tools"
          settings={onListserv && { label: "Listserv settings", href: LISTSERV_SETTINGS_PATH, active: settingsOpen }}
        />
        <Outlet />
      </div>
    </PageRowControlsScope>
  );
}
