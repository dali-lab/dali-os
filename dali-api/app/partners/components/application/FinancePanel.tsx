// Deal terms for one application — funding type, fee, legal entity, payment
// schedule. These feed the contract's merge variables (see
// resolvePartnerContractVariables). Posts the EXISTING intent "deal-terms" to
// the application detail route's action (unchanged by this feature) — this
// panel is just a reusable, consistently-styled editor for those same fields.

import { EMPTY_VALUE } from "~/components/ui/EmptyValue";
import { useState } from "react";
import { Select } from "~/components/ui/floating";
import { Button } from "~/components/ui/Button";
import { PROJECT_FUNDING_TYPES, PROJECT_FUNDING_TYPE_LABELS, type ProjectFundingType } from "~/lib/chart-string";
import { formatUsd } from "~/lib/money";
import { postPartnerApplicationIntent } from "../../lib/partner-detail-fetch";
import { RAIL_CONTROL, RailFact, RailField } from "./rail";
import { TextInput } from "~/components/ui/TextInput";

export function FinancePanel({
  applicationId,
  fundingType,
  feeCents,
  legalEntityName,
  legalEntityAddress,
  paymentSchedule,
  canEdit,
  onChanged,
}: {
  applicationId: string;
  fundingType: ProjectFundingType | null;
  feeCents: number | null;
  legalEntityName: string | null;
  legalEntityAddress: string | null;
  paymentSchedule: string | null;
  canEdit: boolean;
  onChanged: () => void;
}) {
  const [funding, setFunding] = useState<ProjectFundingType | "">(fundingType ?? "");
  const [feeDollars, setFeeDollars] = useState(feeCents != null ? String(feeCents / 100) : "");
  const [entityName, setEntityName] = useState(legalEntityName ?? "");
  const [entityAddress, setEntityAddress] = useState(legalEntityAddress ?? "");
  const [schedule, setSchedule] = useState(paymentSchedule ?? "");
  const [saving, setSaving] = useState(false);
  // Remounts the saved fields, so the dialog stops counting their text as unsaved.
  const [saves, setSaves] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    const dollars = feeDollars.trim();
    const feeCentsValue = dollars ? Math.round(Number(dollars) * 100) : null;
    if (dollars && (feeCentsValue === null || isNaN(feeCentsValue))) {
      setSaving(false);
      setError("Invalid fee.");
      return;
    }
    const res = await postPartnerApplicationIntent(applicationId, "deal-terms", {
      fundingType: funding || undefined,
      feeCents: feeCentsValue != null ? String(feeCentsValue) : "",
      legalEntityName: entityName.trim(),
      legalEntityAddress: entityAddress.trim(),
      paymentSchedule: schedule.trim(),
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.error ?? "Couldn't save deal terms.");
      return;
    }
    setSaves((n) => n + 1);
    onChanged();
  }

  return (
    <div className="flex flex-col gap-3">
      {canEdit ? (
        <>
          <RailField label="Funding type">
            <Select
              value={funding}
              onChange={(v) => setFunding(v as ProjectFundingType)}
              options={PROJECT_FUNDING_TYPES.map((t) => ({ value: t, label: PROJECT_FUNDING_TYPE_LABELS[t] }))}
              placeholder="Choose"
              ariaLabel="Funding type"
              buttonClassName={RAIL_CONTROL} bare
            />
          </RailField>
          <RailField label="Fee (USD)">
            <TextInput
              key={saves}
              size="sm"
              variant="quiet"
              type="number"
              min="0"
              step="0.01"
              value={feeDollars}
              onChange={(e) => setFeeDollars(e.target.value)}
              aria-label="Fee (USD)"
            />
          </RailField>
          <RailField label="Legal entity">
            <TextInput
              key={saves}
              size="sm"
              variant="quiet"
              type="text"
              value={entityName}
              onChange={(e) => setEntityName(e.target.value)}
              aria-label="Legal entity name"
            />
          </RailField>
          <RailField label="Entity address">
            <TextInput
              key={saves}
              size="sm"
              variant="quiet"
              type="text"
              value={entityAddress}
              onChange={(e) => setEntityAddress(e.target.value)}
              aria-label="Legal entity address"
            />
          </RailField>
          <RailField label="Payment schedule">
            <TextInput
              key={saves}
              size="sm"
              variant="quiet"
              type="text"
              value={schedule}
              onChange={(e) => setSchedule(e.target.value)}
              placeholder="e.g. Net 30 on invoice"
              aria-label="Payment schedule"
            />
          </RailField>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => void save()} pending={saving}>
              Save deal terms
            </Button>
            {error && <p className="text-xs text-destructive">{error}</p>}
          </div>
        </>
      ) : (
        <>
          <RailFact label="Funding type">{fundingType ? PROJECT_FUNDING_TYPE_LABELS[fundingType] : EMPTY_VALUE}</RailFact>
          <RailFact label="Fee">{feeCents != null ? formatUsd(feeCents / 100) : EMPTY_VALUE}</RailFact>
        </>
      )}
    </div>
  );
}
