import { useEffect, useMemo, useState } from "react";
import { useFetcher } from "react-router";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { Checkbox } from "~/components/ui/Checkbox";
import { FormField } from "~/components/ui/FormField";
import { Combobox, Select } from "~/components/ui/floating";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import {
  BADGE_LABELS,
  DEFAULT_SIZE,
  EMPTY_TEMPLATE,
  FLY_APP_NAME,
  FLY_ORG_SLUG,
  REPO_NAME,
  SIZE_PRESETS,
  type SetupFormOptions,
  type SetupOptions,
  type SetupRunView,
  type SetupTemplate,
  type SizeKey,
} from "~/lib/infra/setup/types";

const TITLE_ID = "infra-setup-title";
const ENDPOINT = "/api/infra/setup";
const NEW_ORG = "__new__";
const DEBOUNCE_MS = 350;

type CheckReply = { token?: { ok: boolean; error?: string; orgSlug: string }; name?: { ok: boolean; error?: string; appName: string } };
type StartReply = { ok?: boolean; error?: string; run?: SetupRunView | null };

function useDebounced<T>(value: T, ms = DEBOUNCE_MS): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export function SetupDialog({
  open,
  onClose,
  projectId,
  projectName,
  only,
  onStarted,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
  projectName: string;
  only?: "app";
  onStarted?: (run: SetupRunView) => void;
}) {
  const optionsFetcher = useFetcher<{ options?: SetupFormOptions }>();
  const templatesFetcher = useFetcher<{ templates?: SetupTemplate[] }>();
  const tokenFetcher = useFetcher<CheckReply>();
  const nameFetcher = useFetcher<CheckReply>();
  const startFetcher = useFetcher<StartReply>();
  const { actionBtnPrimary } = useOsChrome();
  const form = optionsFetcher.data?.options ?? null;

  const [wantDb, setWantDb] = useState(true);
  const [wantApp, setWantApp] = useState(true);
  const [wantRepo, setWantRepo] = useState(true);
  const [staging, setStaging] = useState(true);
  const [connect, setConnect] = useState(true);
  const [teamAccess, setTeamAccess] = useState(true);
  const [neonOrg, setNeonOrg] = useState("");
  const [dbName, setDbName] = useState("");
  const [flyOrg, setFlyOrg] = useState("");
  const [newOrgSlug, setNewOrgSlug] = useState("");
  const [token, setToken] = useState("");
  const [appName, setAppName] = useState("");
  const [size, setSize] = useState<SizeKey>(DEFAULT_SIZE);
  const [changingSize, setChangingSize] = useState(false);
  const [template, setTemplate] = useState<string>("");
  const [repoName, setRepoName] = useState("");
  const [seeded, setSeeded] = useState(false);
  const [sentToken, setSentToken] = useState<{ orgSlug: string; token: string } | null>(null);
  const [sentName, setSentName] = useState<{ orgSlug: string; appName: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setSeeded(false);
    optionsFetcher.load(`${ENDPOINT}?view=options&projectId=${encodeURIComponent(projectId)}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, projectId]);

  useEffect(() => {
    if (!open || !form || seeded) return;
    setSeeded(true);
    const only_app = only === "app";
    setWantDb(!only_app && !form.existing.database);
    setWantApp(!form.existing.app);
    setWantRepo(!only_app && !form.existing.repo);
    setNeonOrg(form.neonOrgs[0] ?? "");
    setDbName(form.suggestedName);
    setFlyOrg(form.flyOrgs[0] ?? NEW_ORG);
    setAppName(form.suggestedName);
    setRepoName(form.suggestedName);
    setNewOrgSlug(form.suggestedName);
    setToken("");
    setTemplate("");
    setTeamAccess(true);
    setConnect(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, form, seeded]);

  useEffect(() => {
    if (open && wantRepo && !templatesFetcher.data && templatesFetcher.state === "idle") {
      templatesFetcher.load(`${ENDPOINT}?view=templates`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, wantRepo]);

  const templates = templatesFetcher.data?.templates ?? [];
  const newOrg = flyOrg === NEW_ORG;
  const orgSlug = newOrg ? newOrgSlug.trim().toLowerCase() : flyOrg;
  const dToken = useDebounced(token.trim());
  const dApp = useDebounced(appName.trim());
  const dOrg = useDebounced(orgSlug);

  useEffect(() => {
    if (!open || !wantApp || !newOrg || !FLY_ORG_SLUG.test(dOrg) || dToken.length < 8) return;
    setSentToken({ orgSlug: dOrg, token: dToken });
    tokenFetcher.submit({ intent: "check", projectId, orgSlug: dOrg, token: dToken }, { method: "POST", action: ENDPOINT, encType: "application/json" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, wantApp, newOrg, dOrg, dToken]);

  const tokenState = (() => {
    if (!newOrg) return "ok" as const;
    if (token.trim().length < 8) return "empty" as const;
    const current = sentToken?.orgSlug === orgSlug && sentToken?.token === token.trim();
    if (!current || tokenFetcher.state !== "idle" || tokenFetcher.data?.token?.orgSlug !== orgSlug) return "checking" as const;
    return tokenFetcher.data?.token?.ok ? ("ok" as const) : ("bad" as const);
  })();

  useEffect(() => {
    if (!open || !wantApp || !FLY_APP_NAME.test(dApp) || tokenState !== "ok") return;
    setSentName({ orgSlug: dOrg, appName: dApp });
    nameFetcher.submit(
      { intent: "check", projectId, orgSlug: dOrg, appName: dApp, ...(newOrg ? { token: dToken } : {}) },
      { method: "POST", action: ENDPOINT, encType: "application/json" },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, wantApp, dApp, dOrg, tokenState === "ok"]);

  const nameState = (() => {
    if (!FLY_APP_NAME.test(appName.trim())) return "invalid" as const;
    if (tokenState !== "ok") return "waiting" as const;
    if (sentName?.appName !== appName.trim() || sentName?.orgSlug !== orgSlug || nameFetcher.state !== "idle" || nameFetcher.data?.name?.appName !== appName.trim()) return "checking" as const;
    return nameFetcher.data?.name?.ok ? ("ok" as const) : ("taken" as const);
  })();

  const repoValid = REPO_NAME.test(repoName.trim());
  const dbValid = dbName.trim().length > 0 && !!neonOrg;
  const anyPart = wantDb || wantApp || wantRepo;
  const ready =
    anyPart &&
    (!wantDb || dbValid) &&
    (!wantRepo || repoValid) &&
    (!wantApp || (nameState === "ok" && (!newOrg || (FLY_ORG_SLUG.test(orgSlug) && tokenState === "ok"))));

  const busy = startFetcher.state !== "idle";

  useEffect(() => {
    if (startFetcher.state !== "idle" || !startFetcher.data?.ok || !startFetcher.data.run) return;
    onStarted?.(startFetcher.data.run);
    onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startFetcher.state, startFetcher.data]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    const options: SetupOptions = {
      connect: connect && (wantApp || wantDb || wantRepo),
      ...(wantDb ? { database: { orgId: neonOrg, name: dbName.trim(), stagingBranch: staging } } : {}),
      ...(wantApp ? { app: { orgSlug, name: appName.trim(), size } } : {}),
      ...(wantRepo ? { repo: { template, name: repoName.trim(), teamAccess } } : {}),
    };
    startFetcher.submit(
      { intent: "start", projectId, options, ...(wantApp && newOrg ? { flyToken: token.trim() } : {}) },
      { method: "POST", action: ENDPOINT, encType: "application/json" },
    );
  }

  const preset = SIZE_PRESETS.find((p) => p.key === size) ?? SIZE_PRESETS[1];
  const templateOptions = useMemo(
    () => [
      ...templates.map((t) => ({
        value: t.name,
        label: t.name,
        description: [t.description, BADGE_LABELS[t.badge]].filter(Boolean).join(" · "),
      })),
      { value: EMPTY_TEMPLATE, label: "Empty repo", description: `A README plus the Fly config and deploy workflow · ${BADGE_LABELS["needs-dockerfile"]}` },
    ],
    [templates],
  );
  const flyOrgOptions = [
    ...(form?.flyOrgs ?? []).map((o) => ({ value: o, label: o })),
    { value: NEW_ORG, label: "New org for this project" },
  ];
  const partsOnly = only === "app";
  const error = !busy && startFetcher.data && !startFetcher.data.ok ? startFetcher.data.error : null;
  const appError =
    nameState === "taken" ? (nameFetcher.data?.name?.error ?? "Another Fly app already uses this name.") : null;
  const tokenError = tokenState === "bad" ? (tokenFetcher.data?.token?.error ?? "Fly rejected this token.") : null;

  const section = "flex flex-col gap-3 border-b border-os-container py-5 last:border-b-0";

  return (
    <Modal open={open} onClose={onClose} labelledBy={TITLE_ID} disableEscape={busy}>
      <ModalHeader titleId={TITLE_ID} title={partsOnly ? "Set up a Fly app" : "Set up infrastructure"} subtitle={`For ${projectName}`} onClose={onClose} />
      {!form ? (
        <p className="py-6 text-sm text-os-grey">Loading…</p>
      ) : (
        <form onSubmit={submit} className="os-form flex flex-col">
          {!partsOnly && (
            <div className={section}>
              <Checkbox
                size="lg"
                tone="os"
                checked={wantDb}
                disabled={form.existing.database}
                onChange={(e) => setWantDb(e.target.checked)}
                label={
                  <span>
                    <strong>Database</strong> on Neon
                  </span>
                }
                description={form.existing.database ? "This project already has a database." : undefined}
              />
              {wantDb && (
                <div className="grid gap-3 pl-8 sm:grid-cols-2">
                  <div className="os-field-group">
                    <span className="os-field-label">Organization</span>
                    <Select ariaLabel="Neon organization" value={neonOrg} options={form.neonOrgs.map((o) => ({ value: o, label: o }))} onChange={setNeonOrg} />
                  </div>
                  <FormField label="Name" value={dbName} onChange={setDbName} mono />
                  <div className="sm:col-span-2">
                    <Checkbox checked={staging} onChange={(e) => setStaging(e.target.checked)} label="Staging branch" description="Sleeps when idle" />
                  </div>
                </div>
              )}
            </div>
          )}

          <div className={section}>
            <Checkbox
              size="lg"
              tone="os"
              checked={wantApp}
              disabled={form.existing.app}
              onChange={(e) => setWantApp(e.target.checked)}
              label={
                <span>
                  <strong>App</strong> on Fly
                </span>
              }
              description={form.existing.app ? "This project already has an app." : wantApp ? `${appName || "app-name"}.fly.dev` : undefined}
            />
            {wantApp && (
              <div className="flex flex-col gap-3 pl-8">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="os-field-group">
                    <span className="os-field-label">Organization</span>
                    <Select ariaLabel="Fly organization" value={flyOrg} options={flyOrgOptions} onChange={setFlyOrg} />
                  </div>
                  <div className="flex flex-col gap-1">
                    <FormField label="App name" value={appName} onChange={setAppName} mono invalid={nameState === "taken"} />
                    {appError && <p role="alert" className="text-xs text-destructive">{appError}</p>}
                  </div>
                </div>
                {newOrg && (
                  <div className="flex flex-col gap-3 rounded-os-card bg-os-hover p-4">
                    <div className="flex flex-wrap items-center gap-3 text-sm text-os-grey">
                      <span>Create the org linked to the DALI Lab billing org, then create an org token for it.</span>
                      <a href="https://fly.io/organizations/new" target="_blank" rel="noreferrer" className="font-medium text-os-accent">
                        New org in Fly ↗
                      </a>
                      {FLY_ORG_SLUG.test(orgSlug) && (
                        <a href={`https://fly.io/dashboard/${orgSlug}/tokens`} target="_blank" rel="noreferrer" className="font-medium text-os-accent">
                          Create token ↗
                        </a>
                      )}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <FormField label="Org name in Fly" value={newOrgSlug} onChange={setNewOrgSlug} mono />
                      <div className="flex flex-col gap-1">
                        <FormField label="Org token" type="password" value={token} onChange={setToken} placeholder="FlyV1 …" mono invalid={tokenState === "bad"} />
                        {tokenState === "ok" && <p className="text-xs text-os-green">Token works for {orgSlug}</p>}
                        {tokenState === "checking" && <p className="text-xs text-os-grey">Checking the token…</p>}
                        {tokenError && <p role="alert" className="text-xs text-destructive">{tokenError}</p>}
                      </div>
                    </div>
                  </div>
                )}
                <p className="text-sm text-os-grey">
                  Size: {preset.label} in Virginia · sleeps when idle ·{" "}
                  <button type="button" className="font-medium text-os-accent" onClick={() => setChangingSize((v) => !v)}>
                    Change
                  </button>
                </p>
                {changingSize && (
                  <div className="max-w-xs">
                    <Select ariaLabel="Machine size" value={size} options={SIZE_PRESETS.map((p) => ({ value: p.key, label: p.label }))} onChange={(v) => setSize(v)} />
                  </div>
                )}
              </div>
            )}
          </div>

          {!partsOnly && (
            <div className={section}>
              <Checkbox
                size="lg"
                tone="os"
                checked={wantRepo}
                disabled={form.existing.repo}
                onChange={(e) => setWantRepo(e.target.checked)}
                label={
                  <span>
                    <strong>Code</strong> on GitHub
                  </span>
                }
                description={form.existing.repo ? "This project already has a repo." : undefined}
              />
              {wantRepo && (
                <div className="flex flex-col gap-3 pl-8">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="os-field-group">
                      <span className="os-field-label">Start from</span>
                      <Combobox ariaLabel="Template" value={template} options={templateOptions} onChange={setTemplate} placeholder="Empty repo" />
                    </div>
                    <FormField label="Repository" value={repoName} onChange={setRepoName} mono invalid={!repoValid} />
                  </div>
                  <Checkbox
                    checked={teamAccess}
                    onChange={(e) => setTeamAccess(e.target.checked)}
                    label="Project team write access"
                    description={form.githubTeamSlug ? `GitHub team ${form.githubTeamSlug}, ${form.rosterCount} members` : `GitHub team ${repoName || "repo-name"}, ${form.rosterCount} members`}
                  />
                </div>
              )}
            </div>
          )}

          <div className={section}>
            <Checkbox
              size="lg"
              tone="os"
              checked={connect}
              onChange={(e) => setConnect(e.target.checked)}
              label={<strong>Connect them</strong>}
              description="DATABASE_URL on the app · deploy token on the repo · team access"
            />
          </div>

          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <ModalFooter onCancel={onClose} cancelDisabled={busy}>
            <button type="submit" disabled={!ready || busy} className={cn(actionBtnPrimary, "disabled:opacity-50")}>
              {busy ? "Setting up…" : "Set up"}
            </button>
          </ModalFooter>
        </form>
      )}
    </Modal>
  );
}
