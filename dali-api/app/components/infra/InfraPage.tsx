import { useEffect, useRef, useState } from "react";
import { ExternalLink, Settings } from "lucide-react";
import { useFetcher, useRevalidator } from "react-router";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { useOsChrome } from "~/components/os-chrome";
import { Button, buttonClasses } from "~/components/ui/Button";
import { useToast } from "~/components/ui/toast";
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

const CONFIG_TITLE = "infra-config-title";

function ConfigDialog({ data, open, onClose }: { data: InfraPageData; open: boolean; onClose: () => void }) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const toast = useToast();
  const formRef = useRef<HTMLFormElement | null>(null);
  const busy = fetcher.state !== "idle";
  const handled = useRef<unknown>(null);

  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data || handled.current === fetcher.data) return;
    handled.current = fetcher.data;
    if (fetcher.data.ok) {
      toast.success("Saved the infrastructure settings");
      onClose();
    } else {
      toast.error(fetcher.data.error ?? "The settings couldn't be saved. Try again.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.state, fetcher.data]);

  if (!data.config || !data.knownOrgs) return null;
  const { config, knownOrgs } = data;
  return (
    <Modal open={open} onClose={onClose} labelledBy={CONFIG_TITLE} disableEscape={busy} containerClassName="os-modal-card w-full my-auto max-h-[85vh] overflow-y-auto max-w-2xl">
      <ModalHeader titleId={CONFIG_TITLE} title="Infrastructure settings" subtitle={data.project.name} onClose={onClose} />
      <fetcher.Form
        method="post"
        action="/api/infra/config"
        ref={formRef}
        className="os-form flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          fetcher.submit(new FormData(e.currentTarget), { method: "post", action: "/api/infra/config" });
        }}
      >
        <input type="hidden" name="projectId" value={data.project.id} />
        <InfraConfigFields
          config={config}
          knownOrgs={{
            fly: withOwnOrg(knownOrgs.fly, config.flyOrgSlug, []),
            neon: withOwnOrg(knownOrgs.neon, config.neonOrgId, []),
            vaultGroups: knownOrgs.vaultGroups,
          }}
        />
        <ModalFooter onCancel={onClose} cancelDisabled={busy}>
          <Button type="submit" disabled={busy}>
            Save
          </Button>
        </ModalFooter>
      </fetcher.Form>
    </Modal>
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
  const chrome = useOsChrome();
  const [dialog, setDialog] = useState<"config" | "manage" | "raise" | "token" | "setup-app" | null>(null);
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
  const { view, core, canLink } = data;
  const flyUrl = data.flyOrgSlug ? `https://fly.io/dashboard/${encodeURIComponent(data.flyOrgSlug)}` : null;
  const neonUrl = data.neonOrgId ? `https://console.neon.tech/app/${encodeURIComponent(data.neonOrgId)}` : null;
  const stopped = view?.status.stopped[0] ?? null;

  const ext = (href: string, label: string) => (
    <a key={label} href={href} target="_blank" rel="noreferrer" className={buttonClasses("secondary", "md", "gap-1.5")}>
      {label} <ExternalLink className="h-3.5 w-3.5" aria-hidden />
    </a>
  );

  return (
    <div className="flex max-w-6xl flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className={chrome.pageTitle}>Infrastructure</h1>
        <div className="flex flex-wrap items-center gap-2">
          {setup && canLink && view && !view.hasFly && view.hasNeon && !showProgress && (
            <Button onClick={() => setDialog("setup-app")}>Set up a Fly app</Button>
          )}
          {flyUrl && ext(flyUrl, "Open in Fly")}
          {neonUrl && ext(neonUrl, "Open in Neon")}
          {canLink && (
            <button type="button" aria-label="Infrastructure settings" className={chrome.iconBtn} onClick={() => setDialog("config")}>
              <Settings className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {core && !canLink && <p className="text-sm text-os-grey">Only an Admin can link or set up infrastructure.</p>}

      {showProgress && run && (
        <SetupProgress
          projectId={data.project.id}
          initialRun={run}
          canManage={canLink}
          onChange={changed}
          onViewInfrastructure={() => {
            setStartedHere(false);
            revalidator.revalidate();
          }}
        />
      )}

      {!view && showProgress ? null : !view && setup ? (
        <SetupEmptyState
          projectId={data.project.id}
          projectName={data.project.name}
          canSetUp={canLink}
          onLinkExisting={() => setDialog("config")}
          onStarted={started}
        />
      ) : !view ? (
        <div className="rounded-os-card bg-os-card p-6 text-sm text-os-grey">
          <p>No cloud infrastructure is linked to this project yet.</p>
          {canLink && <p className="mt-1">Use the gear to link a Fly org or a Neon database.</p>}
        </div>
      ) : (
        <>
          <InfraStatusBanners
            view={view}
            core={core}
            now={now}
            flyOrg={data.flyOrgSlug}
            onRaiseLimit={() => setDialog("raise")}
            onPasteToken={canLink ? () => setDialog("token") : undefined}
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
            <section aria-label="Your access" className="rounded-os-card bg-os-card px-5 py-4 text-sm">
              <h2 className="font-medium text-foreground">Your access</h2>
              <p className="mt-1 text-os-grey">{data.ownLine}</p>
            </section>
          )}
          {(view.fly?.rows.length ?? 0) > 0 || view.databases.length > 0 ? (
            <InfraInventory fly={view.fly} databases={view.databases} flyStale={view.flyStaleSince !== null} />
          ) : (
            <div className="rounded-os-card bg-os-card p-6 text-sm text-os-grey">
              {view.checkedAt ? "Nothing is linked yet. Use the gear to pick apps and databases." : "The first check hasn't run yet. It runs about once an hour."}
            </div>
          )}
          <InfraUsage view={view} chart={data.chart} flyOrg={data.flyOrgSlug} neonOrgId={data.neonOrgId} showBilling={core} today={today} />
        </>
      )}

      {canLink && <ConfigDialog data={data} open={dialog === "config"} onClose={close} />}
      {setup && canLink && (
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
      {canLink && data.setupFlyOrg && (
        <LinkFlyOrgDialog
          open={dialog === "token"}
          onClose={close}
          projects={[{ projectId: data.project.id, name: data.project.name, flyOrgSlug: data.flyOrgSlug }]}
          initialOrg={data.setupFlyOrg}
          initialProjectId={data.project.id}
        />
      )}
    </div>
  );
}
