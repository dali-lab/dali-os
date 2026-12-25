import { useEffect, useRef, useState } from "react";
import { Link, useFetcher } from "react-router";
import { personOption } from "~/components/ui/PersonPicker";
import { MultiSelect } from "~/components/ui/floating";
import { SaveBar } from "~/components/ui/SaveBar";
import { TextInput } from "~/components/ui/TextInput";
import { useOsChrome } from "~/components/os-chrome";
import { FormBindingRow } from "~/forms/components/FormBindingRow";
import { useFormDirty } from "~/hooks/useFormDirty";
import { cn } from "~/lib/cn";
import type { loader } from "../routes/core.partners.settings";
import { centsToDollars, MAINTENANCE_PLANS, maintenanceLabel } from "../lib/partner-renewals";

const SETTINGS_PATH = "/core/partners/settings";

export type PartnerSettingsData = Exclude<Awaited<ReturnType<typeof loader>>, Response>;
type ActionResult = { ok?: boolean; error?: string };

/** The Settings tab: how the lab runs its partner pipeline, for everyone on Core. */
export function PartnerSettingsView({ data }: { data: PartnerSettingsData }) {
  const os = useOsChrome();
  return (
    <div className="flex max-w-reading flex-col gap-6">
      <PipelineSettingsForm data={data} />
      <section className={cn("rounded-os-card border border-border bg-card", os.panelPad, "flex flex-col gap-5")}>
        <h2 className="text-base font-semibold text-foreground">Partner forms</h2>
        <FormBindingRow
          title="Application form"
          description="Extra questions partners answer when they pitch a project."
          binding={data.applicationFormBinding}
          forms={data.selectableForms}
          bindIntent="bind-form"
          clearIntent="clear-form"
          action={SETTINGS_PATH}
          publishSlot="application"
          openNote="Partners can fill this form now."
          removeDescription="New applicants will have no form to fill in until another is chosen. Submitted responses are kept."
          unpublishedNote="Partners only see the built-in pitch fields."
        />
        <FormBindingRow
          title="Post-project survey"
          description="What a partner fills out once their project ends."
          binding={data.surveyFormBinding}
          forms={data.selectableForms}
          bindIntent="bind-survey-form"
          clearIntent="clear-survey-form"
          action={SETTINGS_PATH}
          publishSlot="survey"
          openNote="Partners can fill this form now."
          removeDescription="Partners whose project ends will get no survey until another is chosen. Submitted responses are kept."
          unpublishedNote="Partners won't get a survey until it's open."
        />
        <p className="text-sm text-muted-foreground">
          Partner emails are edited in{" "}
          <Link to="/core/communications/email" className="text-os-accent-ink hover:underline">
            Communications
          </Link>
          .
        </p>
      </section>
    </div>
  );
}

function PipelineSettingsForm({ data }: { data: PartnerSettingsData }) {
  const os = useOsChrome();
  const save = useFetcher<ActionResult>();
  const saving = save.state !== "idle";
  const error = save.data?.error ?? null;
  const form = useFormDirty({ saving, error });
  const { settings } = data;
  const { dirty, discard } = form;
  const shown = useRef<ActionResult | null>(null);

  useEffect(() => {
    if (saving || dirty || !save.data?.ok || shown.current === save.data) return;
    shown.current = save.data;
    discard();
  }, [saving, dirty, save.data, discard]);

  return (
    <save.Form
      key={form.formKey}
      ref={form.formRef}
      method="post"
      action={SETTINGS_PATH}
      className="os-form flex flex-col gap-4"
    >
      <div className={cn("rounded-os-card border border-border bg-card", os.panelPad, "flex flex-col gap-6")}>
      <input type="hidden" name="intent" value="settings-save" />
      <section className="flex flex-col gap-4">
        <h2 className="text-base font-semibold text-foreground">Interviews and follow-up</h2>
        <InterviewPanelField members={data.coreMembers} saved={settings.interviewPanelUserIds} />
        <div className="flex flex-col gap-1.5">
          <span className="text-sm text-muted-foreground">Mark an application stale after</span>
          <span className="flex items-center gap-2 text-sm text-foreground">
            <TextInput
              name="staleDays"
              type="number"
              min={1}
              defaultValue={settings.staleDays}
              aria-label="Days without activity"
              className="w-24"
            />
            days without activity
          </span>
        </div>
      </section>
      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-base font-semibold text-foreground">Maintenance prices</h2>
          <p className="text-sm text-muted-foreground">
            Price per term for each maintenance plan. Choosing a plan on Renewals fills in this price, and you can
            change it per project.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {MAINTENANCE_PLANS.map((plan) => (
            <label key={plan} className="flex flex-col gap-1.5">
              <span className="text-sm text-muted-foreground">{maintenanceLabel(plan)}</span>
              <TextInput
                name={plan}
                inputMode="decimal"
                placeholder="Dollars"
                defaultValue={centsToDollars(settings.maintenancePrices[plan])}
                aria-label={`${maintenanceLabel(plan)} price`}
              />
            </label>
          ))}
        </div>
      </section>
      </div>
      <SaveBar
        dirty={form.dirty}
        changed={form.changed}
        saving={saving}
        error={form.error}
        onDiscard={form.discard}
      />
    </save.Form>
  );
}

function InterviewPanelField({ members, saved }: { members: PartnerSettingsData["coreMembers"]; saved: string[] }) {
  const [ids, setIds] = useState(saved);
  return (
    <div className="flex flex-col gap-1.5">
      {ids.map((id) => (
        <input key={id} type="hidden" name="interviewPanelUserIds" value={id} />
      ))}
      <span className="text-sm text-muted-foreground">Interview panel</span>
      <MultiSelect
        values={ids}
        onChange={setIds}
        options={members.map((m) => personOption({ id: m.userId, name: m.name, photoUrl: m.photoUrl }))}
        placeholder="All of Core"
        ariaLabel="Interview panel"
      />
    </div>
  );
}
