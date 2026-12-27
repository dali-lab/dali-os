import { useState } from "react";
import { Checkbox } from "~/components/ui/Checkbox";
import { DateField } from "~/components/ui/DateField";
import { OfferingCoverField } from "~/education/components/OfferingCover";
import { Select, type SelectOption, InfoTip } from "~/components/ui/floating";
import { toDatetimeLocal } from "~/education/lib/datetime-local";
import {
  OFFERING_TYPES,
  OFFERING_TYPE_DESCRIPTIONS,
  isMultiSession,
  type OfferingType,
} from "~/education/lib/offering-type";
import type { CompletionMode } from "~/education/lib/completion-rule";
import { TextInput } from "~/components/ui/TextInput";

export { toDatetimeLocal };

const COMPLETION_MODE_OPTIONS: SelectOption<CompletionMode>[] = [
  { value: "percent", label: "% of sessions" },
  { value: "sessions", label: "sessions attended" },
];

export type OfferingFieldValues = {
  type?: OfferingType;
  title?: string;
  coverUrl?: string | null;
  coverSrc?: string | null;
  capacity?: number;
  registrationOpensAt?: string | Date;
  registrationClosesAt?: string | Date;
  requiresReview?: boolean;
  completionThreshold?: number | null;
  completionMinSessions?: number | null;
};

const LABEL = "os-field-label";
const GRID = "grid gap-4 sm:grid-cols-2";

const TYPE_OPTIONS: SelectOption<OfferingType>[] = [
  { value: "Workshop", label: "Workshop" },
  { value: "Miniseries", label: "Miniseries" },
  { value: "Fellowship", label: "Fellowship" },
];

export function DetailsFields({
  values = {},
  typeLocked = false,
  onType,
}: {
  values?: OfferingFieldValues;
  typeLocked?: boolean;
  onType?: (type: OfferingType) => void;
}) {
  return (
    <div className={GRID}>
      <label className="block">
        <span className={LABEL}>Title</span>
        <TextInput name="title" required defaultValue={values.title ?? ""} placeholder="Intro to React" className="mt-1.5 w-full" />
      </label>
      <div>
        <span className="flex items-center gap-1">
          <span className={LABEL}>Type</span>
          <InfoTip
            content={
              <dl className="flex flex-col gap-2">
                {OFFERING_TYPES.map((t) => (
                  <div key={t}>
                    <dt className="font-semibold">{t}</dt>
                    <dd>{OFFERING_TYPE_DESCRIPTIONS[t]}</dd>
                  </div>
                ))}
              </dl>
            }
          />
        </span>
        <span className="mt-1.5 block">
          <Select
            name="type"
            ariaLabel="Type"
            defaultValue={values.type ?? "Workshop"}
            disabled={typeLocked}
            onChange={(v) => onType?.(v as OfferingType)}
            options={TYPE_OPTIONS}
            buttonClassName="w-full"
          />
        </span>
        {typeLocked && <span className="os-field-hint block">This can't change once a course is made.</span>}
      </div>
      <label className="block">
        <span className={LABEL}>Seats</span>
        <TextInput type="number" name="capacity" min={1} required defaultValue={values.capacity ?? 20} className="mt-1.5 w-full" />
        <span className="os-field-hint block">A waitlist opens when these are full.</span>
      </label>
      <div className="sm:col-span-2">
        <OfferingCoverField initialCover={values.coverUrl ?? null} initialSrc={values.coverSrc ?? null} />
      </div>
    </div>
  );
}

export function SignUpFields({ values = {}, reviewed }: { values?: OfferingFieldValues; reviewed: boolean }) {
  const date = (name: "registrationOpensAt" | "registrationClosesAt", label: string) => (
    <div>
      <span className={LABEL}>{label}</span>
      <DateField
        mode="datetime-local"
        name={name}
        required
        defaultValue={toDatetimeLocal(values[name])}
        className="mt-1.5 w-full"
        ariaLabel={`Sign-up ${label.toLowerCase()}`}
      />
      <span className="os-field-hint block">Eastern time.</span>
    </div>
  );
  return (
    <div className={GRID}>
      {date("registrationOpensAt", "Opens")}
      {date("registrationClosesAt", "Closes")}
      <div className="sm:col-span-2">
        <Checkbox
          key={String(reviewed)}
          name="requiresReview"
          value="true"
          defaultChecked={values.requiresReview ?? reviewed}
          label="An instructor reviews each application"
          description="Without this, people get a seat as they sign up until the course is full."
        />
      </div>
    </div>
  );
}

export function CertificateFields({ values = {} }: { values?: OfferingFieldValues }) {
  const [mode, setMode] = useState<CompletionMode>(values.completionMinSessions != null ? "sessions" : "percent");
  return (
    <div>
      <span className={LABEL}>Attendance needed</span>
      <span className="mt-1.5 flex items-center gap-2">
        <TextInput
          key={mode}
          type="number"
          name="completionAmount"
          required
          aria-label={mode === "sessions" ? "Sessions required" : "Percent of sessions required"}
          min={1}
          max={mode === "percent" ? 100 : undefined}
          step={1}
          defaultValue={mode === "sessions" ? (values.completionMinSessions ?? "") : Math.round((values.completionThreshold ?? 0.8) * 100)}
          className="w-20 shrink-0"
        />
        <span className="min-w-0 flex-1">
          <Select<CompletionMode>
            name="completionMode"
            value={mode}
            onChange={setMode}
            options={COMPLETION_MODE_OPTIONS}
            ariaLabel="Attendance counted as"
            buttonClassName="w-full"
          />
        </span>
      </span>
      <span className="os-field-hint block">An excused absence counts as attended.</span>
    </div>
  );
}

/** Every field a new course starts with. */
export function OfferingFields() {
  const [type, setType] = useState<OfferingType>("Workshop");
  const multiSession = isMultiSession(type);
  return (
    <div className="flex flex-col gap-6">
      <DetailsFields onType={setType} />
      <SignUpFields reviewed={multiSession} />
      {multiSession && <CertificateFields />}
    </div>
  );
}
