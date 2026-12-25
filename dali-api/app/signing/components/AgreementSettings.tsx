import { useSubmit } from "react-router";
import { useOsChrome } from "~/components/os-chrome";
import { useDialog } from "~/components/ui/dialog";
import { Select } from "~/components/ui/floating";
import { Toggle } from "~/components/ui/Toggle";
import { cn } from "~/lib/cn";
import { AUDIENCE_OPTIONS, CADENCE_OPTIONS, SCOPE_OPTIONS } from "~/signing/lib/document-config";

const KIND_OPTIONS = [
  { value: "General", label: "General" },
  { value: "PartnerContract", label: "Partner contract template" },
];

export type AgreementSettingsProps = {
  agreement: {
    slug: string;
    kind: string;
    gateScope: string;
    audience: string;
    cadence: string;
    requiresMenteeCountersign: boolean;
  };
  /** How many places it is in force now. Changing who it applies to asks first. */
  inForceCount: number;
};

function Setting({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <section className="flex flex-col gap-2 py-5 first:pt-0 last:pb-0">
      <div>
        <h3 className="text-sm font-medium text-foreground">{label}</h3>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      <Select ariaLabel={label} value={value} options={options} onChange={onChange} buttonClassName="w-full" />
    </section>
  );
}

export function AgreementSettings({ agreement, inForceCount }: AgreementSettingsProps) {
  const os = useOsChrome();
  const submit = useSubmit();
  const { confirm } = useDialog();
  const kind = agreement.kind === "PartnerContract" ? "PartnerContract" : "General";
  const places = `${inForceCount} ${inForceCount === 1 ? "place" : "places"}`;
  const save = (fields: Record<string, string>) => void submit({ intent: "update", ...fields }, { method: "post" });

  async function changeScope(field: "gateScope" | "audience" | "cadence", value: string) {
    if (value === agreement[field]) return;
    if (inForceCount > 0) {
      const ok = await confirm({
        title: "Change who this applies to?",
        description: `This agreement is in force in ${places}. The change takes effect right away for everyone in the new audience.`,
        confirmLabel: "Change",
      });
      if (!ok) return;
    }
    save({ [field]: value });
  }

  async function changeCountersign(next: boolean) {
    if (inForceCount > 0) {
      const ok = await confirm({
        title: next ? "Require mentee countersignatures?" : "Stop requiring countersignatures?",
        description: next
          ? `This agreement is in force in ${places}. Mentees of anyone who has signed will be asked to countersign right away.`
          : "Mentees will no longer be asked to countersign. Existing countersignatures are kept.",
        confirmLabel: next ? "Require" : "Turn off",
      });
      if (!ok) return;
    }
    save({ requiresMenteeCountersign: String(next) });
  }

  return (
    <section aria-label="Agreement settings" className={cn("max-w-reading rounded-os-card border border-border bg-card", os.panelPad)}>
      <div className="os-form flex flex-col divide-y divide-border">
        <Setting
          label="Enforcement"
          hint="What people can't use until they sign."
          value={agreement.gateScope}
          options={SCOPE_OPTIONS}
          onChange={(v) => void changeScope("gateScope", v)}
        />
        <Setting
          label="Audience"
          hint="Who has to sign."
          value={agreement.audience}
          options={AUDIENCE_OPTIONS}
          onChange={(v) => void changeScope("audience", v)}
        />
        {agreement.audience === "Mentors" && (
          <section className="py-5">
            <Toggle
              tone="os"
              checked={agreement.requiresMenteeCountersign}
              onChange={(e) => void changeCountersign(e.currentTarget.checked)}
              label="Mentee countersign"
              description="A mentee signs after their mentor does. Add a mentee signature field to the document."
            />
          </section>
        )}
        <Setting
          label="Cadence"
          hint="How often people sign it again."
          value={agreement.cadence}
          options={CADENCE_OPTIONS}
          onChange={(v) => void changeScope("cadence", v)}
        />
        <Setting
          label="Type"
          hint="Partner contract templates can be picked when you send a contract from a partner application."
          value={kind}
          options={KIND_OPTIONS}
          onChange={(v) => {
            if (v !== kind) save({ kind: v });
          }}
        />
        <section className="flex flex-col gap-1 pt-5">
          <h3 className="text-sm font-medium text-foreground">Slug</h3>
          <p className="font-mono text-sm text-muted-foreground">{agreement.slug}</p>
        </section>
      </div>
    </section>
  );
}
