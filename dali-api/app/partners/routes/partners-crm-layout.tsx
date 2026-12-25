import { Settings } from "lucide-react";
import { Navigate, Outlet, useLocation, useSearchParams } from "react-router";
import { PageTitle } from "~/components/PageTitle";
import { PageRowControlsScope, PageTabRow } from "~/components/os-page";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { PARTNER_SETTINGS_PATH, partnerCrmTabs } from "../components/PartnerCrmNav";

export default function PartnersCrmLayout() {
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();

  // Links saved from when settings opened over the page.
  if (searchParams.get("settings") === "1") return <Navigate to={PARTNER_SETTINGS_PATH} replace />;

  return (
    <PageRowControlsScope>
      <PageBarMenuItems
        items={[
          { group: "contents", key: "settings", label: "Settings", icon: Settings, to: PARTNER_SETTINGS_PATH },
        ]}
      />
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <header className="flex flex-col gap-1">
          <PageTitle hidden>Partners</PageTitle>
        </header>
        <PageTabRow
          label="Partners"
          tabs={partnerCrmTabs(pathname)}
          settings={{ href: PARTNER_SETTINGS_PATH, active: pathname.startsWith(PARTNER_SETTINGS_PATH) }}
        />
        <Outlet />
      </div>
    </PageRowControlsScope>
  );
}
