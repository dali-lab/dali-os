// A project's infra config fields: Fly and Neon each pick an org (one already
// in use, or a new one) and the apps / databases in it that belong to the
// project. Field names match infraConfigFromForm(); the caller owns the <form>
// (the project hub's Infrastructure section, the Admin console).

import { useState } from "react";
import { Checkbox } from "~/components/ui/Checkbox";
import { Combobox, MultiSelect, Select } from "~/components/ui/floating";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { keepLinkedInOrg, orgResourceOptions, type KnownOrg } from "~/lib/infra/infra-scope";
import { FormField } from "~/components/ui/FormField";
import { NEW_VAULT_GROUP, pickableVaultGroups, type VaultGroupOption } from "~/lib/infra/vault-scope";

export type InfraConfigValues = {
  flyOrgSlug: string | null;
  flyAppNames: string[];
  flyWholeOrg: boolean;
  neonOrgId: string | null;
  neonProjectIds: string[];
  vaultwardenGroupId: string | null;
  infraEnabled: boolean;
  hasFlyReadToken: boolean;
  hasFlyWriteToken: boolean;
  hasFlyOrgToken: boolean;
};

const ORG_ID = /^[a-z0-9-]{1,63}$/;

/** Known orgs plus the project's own org, which may not be swept yet. */
export function withOwnOrg(
  known: KnownOrg[],
  orgId: string | null,
  resources: { id: string; name: string }[],
): KnownOrg[] {
  if (!orgId || known.some((o) => o.orgId === orgId)) return known;
  return [...known, { orgId, resources }];
}

export function InfraConfigFields({
  config,
  knownOrgs,
}: {
  config: InfraConfigValues;
  knownOrgs: { fly: KnownOrg[]; neon: KnownOrg[]; vaultGroups?: VaultGroupOption[] | null };
}) {
  const { fieldLabel } = useOsChrome();
  const [flyOrg, setFlyOrg] = useState(config.flyOrgSlug ?? "");
  const [wholeOrg, setWholeOrg] = useState(config.flyWholeOrg);
  const orgToken = config.hasFlyOrgToken && flyOrg === config.flyOrgSlug;
  const tokenHint = (has: boolean) => (has ? "Set. Leave blank to keep" : "FlyV1 …");

  return (
    <div className="flex flex-col gap-4">
      <OrgPicker
        provider="Fly"
        orgLabel="Fly org"
        orgField="flyOrgSlug"
        resourceLabel="Fly apps"
        resourceField="flyAppNames"
        placeholder="dali-os"
        known={knownOrgs.fly}
        initialOrg={config.flyOrgSlug ?? ""}
        initialLinked={config.flyAppNames}
        onOrgChange={setFlyOrg}
        resourcesDisabled={wholeOrg}
      />
      {flyOrg && (
        <Checkbox
          name="flyWholeOrg"
          checked={wholeOrg}
          onChange={(e) => setWholeOrg(e.target.checked)}
          label="Every app in this org belongs to the project"
        />
      )}
      {flyOrg && orgToken && <p className="text-xs text-muted-foreground">Uses the org token for {flyOrg}.</p>}
      {flyOrg && !orgToken && (
        <div className="flex flex-wrap gap-3">
          <FormField label="Fly read token" name="flyReadToken" type="password" placeholder={tokenHint(config.hasFlyReadToken)} className="w-56" />
          <FormField label="Fly write token" name="flyWriteToken" type="password" placeholder={tokenHint(config.hasFlyWriteToken)} className="w-56" />
        </div>
      )}
      <OrgPicker
        provider="Neon"
        orgLabel="Neon org"
        orgField="neonOrgId"
        resourceLabel="Neon databases"
        resourceField="neonProjectIds"
        placeholder="org-acme-1234"
        known={knownOrgs.neon}
        initialOrg={config.neonOrgId ?? ""}
        initialLinked={config.neonProjectIds}
      />
      {knownOrgs.vaultGroups && (
        <div className={cn(fieldLabel, "w-72")}>
          <span>Vaultwarden group</span>
          <Select
            name="vaultwardenGroupId"
            defaultValue={config.vaultwardenGroupId ?? ""}
            options={[
              { value: "", label: "None" },
              ...(config.vaultwardenGroupId ? [] : [{ value: NEW_VAULT_GROUP, label: "Create a group for this project" }]),
              ...pickableVaultGroups(knownOrgs.vaultGroups, config.vaultwardenGroupId).map((g) => ({ value: g.id, label: g.name })),
            ]}
          />
        </div>
      )}
      <Checkbox name="infraEnabled" defaultChecked={config.infraEnabled} label="Sweep enabled" />
    </div>
  );
}

function OrgPicker(props: {
  provider: string;
  orgLabel: string;
  orgField: string;
  resourceLabel: string;
  resourceField: string;
  placeholder: string;
  known: KnownOrg[];
  initialOrg: string;
  initialLinked: string[];
  onOrgChange?: (org: string) => void;
  resourcesDisabled?: boolean;
}) {
  const { fieldLabel } = useOsChrome();
  const [org, setOrg] = useState(props.initialOrg);
  const [linked, setLinked] = useState(props.initialLinked);
  const [orgOptions, setOrgOptions] = useState(() => props.known.map((o) => ({ value: o.orgId, label: o.orgId })));
  const isNewOrg = org !== "" && !props.known.some((o) => o.orgId === org);

  function chooseOrg(next: string) {
    if (next && !orgOptions.some((o) => o.value === next)) {
      setOrgOptions((opts) => [...opts, { value: next, label: next }]);
    }
    setOrg(next);
    setLinked((ids) => keepLinkedInOrg(next, props.known, ids));
    props.onOrgChange?.(next);
  }

  return (
    <div className="flex flex-wrap items-start gap-3">
      <div className={cn(fieldLabel, "w-56")}>
        <span>{props.orgLabel}</span>
        <Combobox
          ariaLabel={props.orgLabel}
          value={org}
          options={[{ value: "", label: "None" }, ...orgOptions]}
          onChange={chooseOrg}
          placeholder={props.placeholder}
          allowCustom={(q) => (ORG_ID.test(q) ? { value: q, label: `Add ${q}` } : null)}
          emptyLabel="Type an org to add it"
        />
        <input type="hidden" name={props.orgField} value={org} />
      </div>
      <div className={cn(fieldLabel, "min-w-[16rem] flex-1")}>
        <span>{props.resourceLabel}</span>
        <MultiSelect
          ariaLabel={props.resourceLabel}
          values={linked}
          options={orgResourceOptions(org, props.known, linked)}
          onChange={setLinked}
          placeholder="None linked"
          disabled={org === "" || props.resourcesDisabled}
          emptyLabel={
            isNewOrg
              ? `Save to load this ${props.provider} org, then edit again to pick.`
              : `Nothing in this ${props.provider} org yet.`
          }
        />
        {linked.map((id) => (
          <input key={id} type="hidden" name={props.resourceField} value={id} />
        ))}
      </div>
    </div>
  );
}
