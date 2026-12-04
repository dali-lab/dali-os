import { useRef } from "react";
import { Form, useSubmit } from "react-router";
import type { KnownOrgs, ProjectFleet } from "~/lib/infra/dashboard.server";
import { InfraConfigFields, withOwnOrg, type InfraConfigValues } from "~/components/infra/InfraConfigFields";
import { ProjectInfraView } from "~/components/infra/ProjectInfraView";
import { EditableSection } from "~/components/EditableSection";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";

export function ProjectInfraSection({
  canEdit,
  config,
  view,
  knownOrgs,
  setupErrors = [],
}: {
  canEdit: boolean;
  config: InfraConfigValues;
  view: ProjectFleet | null;
  knownOrgs: KnownOrgs;
  /** Starting-infra steps that failed at project creation. */
  setupErrors?: string[];
}) {
  const submit = useSubmit();
  const { panel } = useOsChrome();
  const formRef = useRef<HTMLFormElement | null>(null);
  const configured = Boolean(config.flyOrgSlug || config.neonOrgId || config.vaultwardenGroupId);

  return (
    <EditableSection
      title="Infrastructure"
      canEdit={canEdit}
      onSave={() => {
        if (formRef.current) submit(formRef.current);
      }}
    >
      {({ editing, resetKey }) =>
        editing ? (
          <Form method="post" ref={formRef} key={resetKey} className={cn(panel, "os-form p-5")}>
            <input type="hidden" name="intent" value="infra-config" />
            <InfraConfigFields
              config={config}
              knownOrgs={{
                fly: withOwnOrg(knownOrgs.fly, config.flyOrgSlug, view?.flyOrgApps ?? []),
                neon: withOwnOrg(knownOrgs.neon, config.neonOrgId, view?.neonOrgProjects ?? []),
                vaultGroups: knownOrgs.vaultGroups,
              }}
            />
          </Form>
        ) : (
          <div className="flex flex-col gap-3">
            {setupErrors.length > 0 && <SetupErrors errors={setupErrors} />}
            {view ? (
              <ProjectInfraView project={view} />
            ) : configured ? (
              <p className="text-sm text-muted-foreground">
                Configured. Check back after the next infrastructure sweep.
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                No cloud infrastructure linked to this project yet.
                {canEdit ? " Use Edit to add its Fly.io / Neon details." : ""}
              </p>
            )}
          </div>
        )
      }
    </EditableSection>
  );
}

function SetupErrors({ errors }: { errors: string[] }) {
  return (
    <div className="rounded-md bg-os-amber/10 px-3 py-2 text-xs text-os-amber">
      <p className="font-medium">Some starting infrastructure wasn't created:</p>
      <ul className="mt-1 list-disc pl-4">
        {errors.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ul>
    </div>
  );
}
