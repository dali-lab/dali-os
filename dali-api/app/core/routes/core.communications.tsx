import { Outlet, useLocation } from "react-router";
import type { Route } from "./+types/core.communications";
import { coreClusterByKey, coreHandle } from "~/core/coreNav";
import { requireCommsViewer } from "~/core/lib/communications.server";
import { useFeatureFlags } from "~/components/FeatureFlags";
import { SegmentedTabButtons } from "~/components/ui/SegmentedTabs";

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
  const { pathname } = useLocation();
  const tabs = cluster.sections
    .filter((s) => !s.flag || flags[s.flag])
    .map((s) => ({ label: s.label, href: s.to, active: pathname === s.to || pathname.startsWith(`${s.to}/`) }));
  return (
    <div className="flex flex-col gap-6">
      <h1 className="sr-only">{cluster.label}</h1>
      <SegmentedTabButtons items={tabs} label="Communications tools" />
      <Outlet />
    </div>
  );
}
