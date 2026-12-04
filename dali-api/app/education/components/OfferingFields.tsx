// Shared field set for the create + edit offering forms. Values are posted as
// plain form fields and parsed server-side in runOfferingAction.
import { useState } from "react";
import { Checkbox } from "~/components/ui/Checkbox";
import { DateField } from "~/components/ui/DateField";
import { ProjectIconPicker } from "~/projects/components/ProjectIconPicker";

import { Select, type SelectOption, Tooltip, InfoTip } from "~/components/ui/floating";
import { APPLICATION_TZ, getZonedParts } from "~/lib/timezone";
import {
  OFFERING_TYPES,
  OFFERING_TYPE_DESCRIPTIONS,
  isMultiSession,
  type OfferingType,
} from "~/education/lib/offering-type";
import type { CompletionMode } from "~/education/lib/completion-rule";
import { TextInput } from "~/components/ui/TextInput";

const COMPLETION_MODE_OPTIONS: SelectOption<CompletionMode>[] = [
  { value: "percent", label: "% of sessions" },
  { value: "sessions", label: "sessions attended" },
];

type Values = {
  type?: OfferingType;
  title?: string;
  iconEmoji?: string | null;
  capacity?: number;
  registrationOpensAt?: string | Date;
  registrationClosesAt?: string | Date;
  requiresReview?: boolean;
  calendarEmail?: string | null;
  completionThreshold?: number | null;
  completionMinSessions?: number | null;
};

/**
 * Instant → the `datetime-local` input string (YYYY-MM-DDTHH:mm), rendered in
 * the lab zone (APPLICATION_TZ/ET). The inverse of zonedDateTimeLocalToUtc, so
 * an edit form round-trips to the same wall clock the value was saved with.
 * Zone-explicit (not the host's getHours()) so SSR and client agree — no
 * hydration flip, and re-saving an untouched field doesn't drift the time.
 */
export function toDatetimeLocal(value: string | Date | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const { year, month, day, hour, minute } = getZonedParts(d, APPLICATION_TZ);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}`;
}

// Both callers (the create page and the Details tab) wrap this set in
// `os-form`, which dresses the controls themselves — so a field only has to
// say how wide it is and where it sits under its caption. The caption names
// `.os-field-label` rather than leaning on `os-form`'s `label > span` rule,
// because the Icon caption sits in a <div> that rule can't reach.
const LABEL = "os-field-label";
const INPUT = "mt-1.5 w-full";

export function OfferingFields({
  values = {},
  typeLocked = false,
}: {
  values?: Values;
  typeLocked?: boolean;
}) {
  // Track type locally so the threshold field can show/hide reactively when
  // the type selector changes on the create form (edit locks the type).
  const [selectedType, setSelectedType] = useState<OfferingType>(
    values.type ?? "Workshop",
  );
  const multiSession = isMultiSession(selectedType);
  // The catalog-card icon. Held in state and posted as a hidden field, since
  // ProjectIconPicker is a controlled popover (no native input of its own).
  const [iconEmoji, setIconEmoji] = useState<string | null>(values.iconEmoji ?? null);
  const [completionMode, setCompletionMode] = useState<CompletionMode>(
    values.completionMinSessions != null ? "sessions" : "percent",
  );

  return (
    <>
      {/* One grid for the whole set. The fields used to arrive in three
          differently-shaped clusters (a pair, an icon-plus-title flex row,
          another pair) with loose paragraphs between them, so nothing lined up
          down the column. Title leads because it's the field you came to fill;
          everything else is a pair, and full-width items span both. */}
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className={LABEL}>Title</span>
          {/* The icon sits with the title rather than under a caption of its
              own: it's the same thing being named, and a lone picker in a
              column of text fields read as an orphaned field. */}
          <span className="mt-1.5 flex items-center gap-3">
            <ProjectIconPicker iconEmoji={iconEmoji} editing onChange={setIconEmoji} />
            <TextInput
              name="title"
              required
              defaultValue={values.title ?? ""}
              placeholder="e.g. Full-Stack Miniseries 26F"
            />
          </span>
          <input type="hidden" name="iconEmoji" value={iconEmoji ?? ""} />
        </label>

        <label className="block">
          <span className={LABEL}>
            <span className="inline-flex items-center gap-1">
              Type
              <InfoTip
                content={
                  // One block per type, rather than the three run together in
                  // a paragraph nobody could pick a type out of.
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
          </span>
          <Tooltip
            content={typeLocked ? "Type can't be changed after an offering is created. It sets how sessions, attendance and applications work." : null}
            variant="rich"
            placement="top"
          >
            <span className="block">
              <Select
                name="type"
                defaultValue={values.type ?? "Workshop"}
                disabled={typeLocked}
                onChange={(v) => setSelectedType(v as OfferingType)}
                options={[
                  { value: "Workshop", label: "Workshop (single session, RSVP)" },
                  { value: "Miniseries", label: "Miniseries (multi-session, reviewed)" },
                  { value: "Fellowship", label: "Fellowship (multi-term, reviewed)" },
                ]}
                buttonClassName={INPUT}
              />
            </span>
          </Tooltip>
        </label>

        <label className="block">
          <span className={LABEL}>Capacity</span>
          <TextInput
            type="number"
            name="capacity"
            min={1}
            required
            defaultValue={values.capacity ?? 20}
            className="mt-1.5"
          />
        </label>

        <label className="block">
          <span className={LABEL}>Registration opens</span>
          <DateField
            mode="datetime-local"
            name="registrationOpensAt"
            required
            defaultValue={toDatetimeLocal(values.registrationOpensAt)}
            className="mt-1.5 w-full"
            ariaLabel="Registration opens"
          />
        </label>

        <label className="block">
          <span className={LABEL}>Registration closes</span>
          <DateField
            mode="datetime-local"
            name="registrationClosesAt"
            required
            defaultValue={toDatetimeLocal(values.registrationClosesAt)}
            className="mt-1.5 w-full"
            ariaLabel="Registration closes"
          />
          <span className="os-field-hint block">
            Course dates follow the sessions you add.
          </span>
        </label>

        {multiSession && (
          <div className="block">
            <span className={LABEL}>
              <span className="inline-flex items-center gap-1">
                Certificate requirement
                <InfoTip content="How much a student must attend to earn a certificate. Excused absences count as attended." />
              </span>
            </span>
            <span className="mt-1.5 flex items-center gap-2">
              <span className="w-24 shrink-0">
                <TextInput
                  key={completionMode}
                  type="number"
                  name="completionAmount"
                  required
                  aria-label={completionMode === "sessions" ? "Sessions required" : "Percent of sessions required"}
                  min={1}
                  max={completionMode === "percent" ? 100 : undefined}
                  step={1}
                  defaultValue={
                    completionMode === "sessions"
                      ? (values.completionMinSessions ?? "")
                      : Math.round((values.completionThreshold ?? 0.8) * 100)
                  }
                />
              </span>
              <span className="flex-1">
                <Select<CompletionMode>
                  name="completionMode"
                  value={completionMode}
                  onChange={setCompletionMode}
                  options={COMPLETION_MODE_OPTIONS}
                  ariaLabel="Requirement type"
                  buttonClassName="w-full"
                />
              </span>
            </span>
          </div>
        )}

        <div className="sm:col-span-2">
          {/* Keyed on type so a new offering's default follows the chosen type:
              multi-session offerings are reviewed, workshops auto-approve. */}
          <Checkbox
            key={selectedType}
            name="requiresReview"
            value="true"
            defaultChecked={values.requiresReview ?? multiSession}
            label="Applications need instructor review"
            className="text-sm text-foreground"
          />
          <span className="os-field-hint mt-1 block">
            Off means RSVP: applicants are approved automatically up to capacity.
          </span>
        </div>
      </div>
    </>
  );
}
