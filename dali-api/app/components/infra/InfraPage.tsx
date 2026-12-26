import { useTabHref } from "~/hooks/useTabHref";
import { PageTitle } from "~/components/PageTitle";
import { useEffect, useRef, useState } from "react";
import { ExternalLink, Plus, Server, Settings } from "lucide-react";
import { useFetcher, useRevalidator, useSearchParams } from "react-router";
import { useOsChrome } from "~/components/os-chrome";
import { PageTabRow, type PageRowControl } from "~/components/os-page";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { Button, buttonClasses } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { SaveBar } from "~/components/ui/SaveBar";
import { useToast } from "~/components/ui/toast";
import { useFormDirty } from "~/hooks/useFormDirty";
import { cn } from "~/lib/cn";
import type { InfraPageData } from "~/lib/infra/infra-page-types";
import type { PageSetup } from "~/lib/infra/setup/page.server";
import type { SetupRunView } from "~/lib/infra/setup/types";
import { InfraConfigFields, withOwnOrg } from "./InfraConfigFields";
import { InfraInventory } from "./InfraInventory";
import { InfraStatusBanners } from "./InfraStatusBanner";
import { InfraUsage } from "./InfraUsage";
import { LinkFlyOrgDialog } from "./LinkFlyOrgDialog";
import { RaiseLimitDialog } from "./RaiseLimitDialog";
import { TeamAccessStrip } from "./TeamAccessStrip";
import { VaultManageDialog } from "./VaultManageDialog";
import { SetupDialog } from "./setup/SetupDialog";
import { SetupEmptyState } from "./setup/SetupEmptyState";
import { SetupProgress } from "./setup/SetupProgress";

function InfraSettings({ data }: { data: InfraPageData }) {
  const os = useOsChrome();
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const toast = useToast();
  const saving = fetcher.state !== "idle";
  const error = fetcher.data && !fetcher.data.ok ? (fetcher.data.error ?? "The settings couldn't be saved. Try again.") : null;
  const form = useFormDirty({ saving, error });
  const handled = useRef<unknown>(null);

  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data || handled.current === fetcher.data) return;
    handled.current = fetcher.data;
    if (!fetcher.data.ok) return;
    toast.success("Saved the infrastructure settings");
    form.discard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.state, fetcher.data]);

  if (!data.config || !data.knownOrgs) return null;
  const { config, knownOrgs } = data;
  return (
    <fetcher.Form
      key={form.formKey}
      ref={form.formRef}
      method="post"
      action="/api/infra/config"
      aria-label="Infrastructure settings"
      className="os-form flex max-w-reading flex-col gap-4"
    >
      <div className={cn("rounded-os-card border border-border bg-card", os.panelPad, "flex flex-col gap-6")}>
      <input type="hidden" name="projectId" value={data.project.id} />
      <InfraConfigFields
        config={config}
        knownOrgs={{
          fly: withOwnOrg(knownOrgs.fly, config.flyOrgSlug, []),
          neon: withOwnOrg(knownOrgs.neon, config.neonOrgId, []),
          vaultGroups: knownOrgs.vaultGroups,
        }}
      />
      </div>
      <SaveBar
        dirty={form.dirty}
        changed={form.changed}
        saving={saving}
        error={form.error}
        onDiscard={form.discard}
      />
    </fetcher.Form>
  );
}

export function InfraPage({
  data,
  setup = null,
  now = new Date(),
  today,
}: {
  data: InfraPageData;
  setup?: PageSetup | null;
  now?: Date;
  today?: string;
}) {
  const [searchParams] = useSearchParams();
  const settingsOpen = data.core && searchParams.get("tab") === "settings";
  const { tabHref, openTab } = useTabHref();
  const [dialog, setDialog] = useState<"manage" | "raise" | "token" | "setup-app" | null>(null);
  const revalidator = useRevalidator();
  const [run, setRun] = useState<SetupRunView | null>(setup?.run ?? null);
  const [startedHere, setStartedHere] = useState(false);
  const showProgress = !!setup && !!run && (run.status !== "finished" || startedHere);
  const started = (next: SetupRunView) => {
    setRun(next);
    setStartedHere(true);
    setDialog(null);
  };
  const changed = (next: SetupRunView | null) => {
    if (next?.status === "finished" && run?.status !== "finished") revalidator.revalidate();
    setRun(next);
  };
  const close = () => setDialog(null);
  const { view, core } = data;
  const flyUrl = data.flyOrgSlug ? `https://fly.io/dashboard/${encodeURIComponent(data.flyOrgSlug)}` : null;
  const neonUrl = data.neonOrgId ? `https://console.neon.tech/app/${encodeURIComponent(data.neonOrgId)}` : null;
  const stopped = view?.status.stopped[0] ?? null;

  const openIn = (href: string, label: string): PageRowControl => ({
    kind: "custom",
    key: label,
    label,
    icon: ExternalLink,
    render: () => (
      <a href={href} target="_blank" rel="noreferrer" className={buttonClasses("secondary", "md")}>
        {label} <ExternalLink className="size-icon-sm" aria-hidden />
      </a>
    ),
  });
  const controls: PageRowControl[] = [];
  if (flyUrl) controls.push(openIn(flyUrl, "Open in Fly"));
  if (neonUrl) controls.push(openIn(neonUrl, "Open in Neon"));
  if (setup && view && !view.hasFly && view.hasNeon && !showProgress)
    controls.push({ key: "setup-app", label: "Set up a Fly app", icon: Plus, primary: true, onClick: () => setDialog("setup-app") });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>{data.project.name}</PageTitle>
        {!core && <PageTabRow label="Infrastructure" tabs={[]} controls={controls} className="flex-1" />}
      </header>

      <PageBarMenuItems
        items={[core && { group: "contents", key: "settings", label: "Settings", icon: Settings, onSelect: () => openTab("settings") }]}
      />
      {core && (
        <PageTabRow
          label="Infrastructure"
          tabs={[{ label: "Infrastructure", icon: Server, active: !settingsOpen, href: tabHref(null) }]}
          controls={controls}
          settings={{ active: settingsOpen, href: tabHref("settings") }}
        />
      )}

      {settingsOpen && <InfraSettings data={data} />}

      {!settingsOpen && showProgress && run && (
        <SetupProgress
          projectId={data.project.id}
          initialRun={run}
          canManage={core}
          onChange={changed}
          onViewInfrastructure={() => {
            setStartedHere(false);
            revalidator.revalidate();
          }}
        />
      )}

      {settingsOpen || (!view && showProgress) ? null : !view && setup ? (
        <SetupEmptyState
          projectId={data.project.id}
          projectName={data.project.name}
          canSetUp
          onLinkExisting={() => openTab("settings")}
          onStarted={started}
        />
      ) : !view ? (
        <EmptyState
          art="toggles"
          title="No infrastructure linked"
          actions={
            core && (
              <Button variant="secondary" onClick={() => openTab("settings")}>
                Open settings
              </Button>
            )
          }
        >
          Apps, databases and their usage show up here once a Fly org or a Neon database is linked.
        </EmptyState>
      ) : (
        <>
          <InfraStatusBanners
            view={view}
            core={core}
            now={now}
            flyOrg={data.flyOrgSlug}
            onRaiseLimit={() => setDialog("raise")}
            onPasteToken={() => setDialog("token")}
          />
          {core && data.access && (
            <TeamAccessStrip
              access={data.access}
              projectId={data.project.id}
              groupUrl={data.vaultGroupUrl}
              hasFly={view.hasFly}
              onManage={() => setDialog("manage")}
            />
          )}
          {!core && data.ownLine && (
            <section aria-label="Your access" className="rounded-os-card bg-card px-5 py-4 text-sm border border-border">
              <h2 className="font-medium text-foreground">Your access</h2>
              <p className="mt-1 text-muted-foreground">{data.ownLine}</p>
            </section>
          )}
          {(view.fly?.rows.length ?? 0) > 0 || view.databases.length > 0 ? (
            <InfraInventory fly={view.fly} databases={view.databases} flyStale={view.flyStaleSince !== null} />
          ) : (
            <div className="rounded-os-card bg-card p-6 text-sm text-muted-foreground border border-border">
              {view.checkedAt ? "Nothing is linked yet. Use the gear to pick apps and databases." : "The first check hasn't run yet. It runs about once an hour."}
            </div>
          )}
          <InfraUsage view={view} chart={data.chart} flyOrg={data.flyOrgSlug} neonOrgId={data.neonOrgId} showBilling={core} today={today} />
        </>
      )}

      {setup && (
        <SetupDialog
          open={dialog === "setup-app"}
          onClose={close}
          projectId={data.project.id}
          projectName={data.project.name}
          only="app"
          onStarted={started}
        />
      )}
      {core && data.vaultManage && (
        <VaultManageDialog open={dialog === "manage"} onClose={close} projectId={data.project.id} projectName={data.project.name} data={data.vaultManage} />
      )}
      {core && (
        <RaiseLimitDialog
          open={dialog === "raise"}
          onClose={close}
          projectId={data.project.id}
          database={stopped ? { id: stopped.project, name: stopped.name, limitHours: stopped.limit } : null}
        />
      )}
      {core && (
        <LinkFlyOrgDialog
          open={dialog === "token"}
          onClose={close}
          projects={[{ projectId: data.project.id, name: data.project.name, flyOrgSlug: data.flyOrgSlug }]}
          initialOrg={data.setupFlyOrg ?? data.flyOrgSlug ?? ""}
          initialProjectId={data.project.id}
        />
      )}
    </div>
  );
}
