import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useFetcher } from "react-router";
import { X } from "lucide-react";
import { AuthShellV2 } from "~/components/auth/v2";
import { Avatar } from "~/components/ui/Avatar";
import { Button, buttonClasses } from "~/components/ui/Button";
import { BirthdayField } from "~/components/ui/BirthdayField";
import { FormField } from "~/components/ui/FormField";
import { Toggle } from "~/components/ui/Toggle";
import { Checkbox } from "~/components/ui/Checkbox";
import { ImportWorkHistoryModal } from "~/members/components/ImportWorkHistoryModal";
import { RolesSection, ReportCorrection } from "~/components/alumni-onboarding/RolesSection";
import { ToggleChip } from "~/components/ui/ToggleChip";
import { Select } from "~/components/ui/floating";
import { useOsChrome } from "~/components/os-chrome";
import { BasedInField, structuredPlace } from "~/members/components/BasedInField";
import { cn } from "~/lib/cn";
import { BlockTile, BlockWall } from "~/components/alumni-onboarding/Wall";
import { usePixelNavigate } from "~/components/pixel-transition/PixelTransition";
import { ContactEmailPicker } from "~/components/contact-email/ContactEmailPicker";
import {
  ASK_ME_ABOUT_SUGGESTIONS,
  BIRTHDAY_INVALID_HINT,
  DIETARY_OPTIONS,
  LINKEDIN_SHAPE_HINT,
  PIXEL_LAB_ITEM,
  WALL_SIZE,
  tileById,
  worthALookItems,
  joinDietary,
  normalizeLinkedinUrl,
  parseDietary,
  workYearsLabel,
  onboardingExitPath,
  pluralize,
  projectsLine,
  screenForStep,
  wallFilledForScreen,
  withNext,
  type OnboardingScreen,
  type OnboardingStep,
} from "~/alumni/lib/alumni-onboarding";
import { OPEN_TO_CHOICES, type OpenToChoices } from "~/members/lib/open-to";
import {
  MAX_ASK_ME_ABOUT,
  MAX_ASK_ME_ABOUT_LENGTH,
  MAX_STUDY_ITEMS,
  MAX_STUDY_LENGTH,
} from "~/members/lib/profile-limits";
import type { OnboardingData, WorkJob } from "~/alumni/lib/alumni-onboarding.server";
import type { ContactEmailOptions } from "~/members/lib/contact-email.server";
import { TextInput } from "~/components/ui/TextInput";

export type OnboardingView = OnboardingData & {
  contactEmail: ContactEmailOptions;
  step: OnboardingStep | null;
  labAnswered: number;
  labTotal: number;
  next: string | null;
  hasAvatar: boolean;
};

type ActionData = { ok?: boolean; error?: string };

const BRAND: Record<1 | 2 | 3 | 4, { sub: string }> = {
  1: { sub: "Your alumni profile starts from what DALI already has on record." },
  2: { sub: "This is what students see when they look you up." },
  3: { sub: "Any mix works, and each choice can change later on your profile." },
  4: { sub: "Everything entered here is saved, and each answer can change later on your profile." },
};

function brandLines(step: 1 | 2 | 3 | 4, firstName: string): [string, string] {
  if (step === 1) return ["Your alumni", "profile"];
  if (step === 2) return ["Give students", "a way in"];
  if (step === 3) return ["How you'd", "like to help"];
  return ["You're all set,", firstName];
}

function StepHeader({ eyebrow, title, sub }: { eyebrow: string; title: string; sub: string }) {
  return (
    <div className="mb-6 flex flex-col gap-2">
      <div className="text-sm font-bold text-os-muted">{eyebrow}</div>
      <h1 className="font-os text-[28px] font-extrabold leading-[34px] tracking-tight text-foreground">{title}</h1>
      <p className="text-[15px] leading-normal text-os-grey">{sub}</p>
    </div>
  );
}

function RowTile({ id, size = 28 }: { id: string; size?: number }) {
  return (
    <div className="shrink-0" style={{ width: size, height: size }} aria-hidden>
      <BlockTile tile={tileById(id)} />
    </div>
  );
}

function useRowSave(onSaved: () => void) {
  const fetcher = useFetcher<ActionData>();
  const saved = fetcher.state === "idle" && fetcher.data?.ok === true;
  useEffect(() => {
    if (saved) onSaved();
  }, [saved]);
  return fetcher;
}

function EditorActions({ saving, onCancel, label = "Save" }: { saving: boolean; onCancel: () => void; label?: string }) {
  return (
    <div className="flex items-center gap-2">
      <Button type="submit" size="sm" disabled={saving}>
        {label}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}

function EditorError({ error }: { error?: string }) {
  return error ? (
    <p role="alert" className="text-sm text-[var(--os-danger-ink)]">
      {error}
    </p>
  ) : null;
}

function AddChip({
  label,
  maxLength,
  disabled,
  onAdd,
}: {
  label: string;
  maxLength: number;
  disabled?: boolean;
  onAdd: (value: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [value, setValue] = useState("");
  const commit = () => {
    const v = value.trim().replace(/\s+/g, " ");
    if (v) onAdd(v);
    setValue("");
    setAdding(false);
  };
  if (!adding) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setAdding(true)}
        className="inline-flex items-center rounded-lg border border-dashed border-os-container-hi px-3 py-1.5 text-sm text-os-muted transition-colors hover:text-foreground disabled:opacity-50"
      >
        + {label}
      </button>
    );
  }
  return (
    <span className="flex items-center gap-2">
      <TextInput
        size="sm"
        autoFocus
        aria-label={label}
        value={value}
        maxLength={maxLength}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
          if (e.key === "Escape") setAdding(false);
        }}
        className="h-8 w-44"
      />
      <Button type="button" size="sm" onClick={commit}>
        Add
      </Button>
    </span>
  );
}

function ListField({ label, name, initial, addLabel }: { label: string; name: string; initial: string[]; addLabel: string }) {
  const [items, setItems] = useState(initial);
  const add = (v: string) =>
    setItems((cur) => (cur.some((c) => c.toLowerCase() === v.toLowerCase()) ? cur : [...cur, v]));
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold text-foreground">{label}</span>
      <input type="hidden" name={name} value={JSON.stringify(items)} />
      <div className="flex flex-wrap items-center gap-2">
        {items.map((item) => (
          <ToggleChip key={item} on onToggle={() => setItems((cur) => cur.filter((c) => c !== item))}>
            <span className="inline-flex items-center gap-1.5">
              {item}
              <X className="size-3" aria-label={`Remove ${item}`} />
            </span>
          </ToggleChip>
        ))}
        <AddChip label={addLabel} maxLength={MAX_STUDY_LENGTH} disabled={items.length >= MAX_STUDY_ITEMS} onAdd={add} />
      </div>
    </div>
  );
}

function ClassEditor({ data, close }: { data: OnboardingView; close: () => void }) {
  const fetcher = useRowSave(close);
  const { formClass } = useOsChrome();
  return (
    <fetcher.Form method="post" className={cn(formClass, "flex flex-col gap-3")}>
      <input type="hidden" name="intent" value="save-class" />
      <FormField label="Class year" name="classYear" defaultValue={data.classYear?.toString() ?? ""} />
      <ListField label="Majors" name="majors" initial={data.majors} addLabel="Add a major" />
      <ListField label="Minors" name="minors" initial={data.minors} addLabel="Add a minor" />
      <EditorError error={fetcher.data?.error} />
      <EditorActions saving={fetcher.state !== "idle"} onCancel={close} />
    </fetcher.Form>
  );
}

function HometownEditor({ data, close }: { data: OnboardingView; close: () => void }) {
  const fetcher = useRowSave(close);
  const { formClass } = useOsChrome();
  return (
    <fetcher.Form method="post" className={cn(formClass, "flex flex-col gap-2")}>
      <input type="hidden" name="intent" value="save-hometown" />
      <BasedInField variant="hometown" value={{ ...data.basedIn, currentLocation: data.hometown, currentLocationGeonameId: null }} />
      <EditorError error={fetcher.data?.error} />
      <EditorActions saving={fetcher.state !== "idle"} onCancel={close} />
    </fetcher.Form>
  );
}

function BasedInEditor({ data, close }: { data: OnboardingView; close: () => void }) {
  const fetcher = useRowSave(close);
  const { formClass } = useOsChrome();
  return (
    <fetcher.Form method="post" className={cn(formClass, "flex flex-col gap-2")}>
      <input type="hidden" name="intent" value="save-based-in" />
      <BasedInField value={data.basedIn} />
      <EditorError error={fetcher.data?.error} />
      <EditorActions saving={fetcher.state !== "idle"} onCancel={close} />
    </fetcher.Form>
  );
}

function JobEditor({ job, close }: { job: WorkJob | null; close: () => void }) {
  const fetcher = useRowSave(close);
  const { formClass } = useOsChrome();
  const [current, setCurrent] = useState(job?.current ?? false);
  return (
    <fetcher.Form method="post" className={cn(formClass, "flex flex-col gap-2")}>
      <input type="hidden" name="intent" value="save-work" />
      <input type="hidden" name="id" value={job?.id ?? ""} />
      <FormField label="Role" name="position" defaultValue={job?.position ?? ""} autoComplete="organization-title" />
      <FormField label="Company" name="company" defaultValue={job?.company ?? ""} autoComplete="organization" />
      <FormField label="Place" name="location" defaultValue={job?.location ?? ""} autoComplete="off" />
      <Checkbox
        tone="os"
        name="current"
        label="Still working here"
        checked={current}
        onChange={(e) => setCurrent(e.target.checked)}
      />
      <div className="flex gap-2.5">
        <FormField
          label="Year started (optional)"
          name="startYear"
          defaultValue={job?.startYear?.toString() ?? ""}
          inputMode="numeric"
          autoComplete="off"
        />
        {current ? null : (
          <FormField
            label="Year you left"
            name="endYear"
            defaultValue={job?.endYear?.toString() ?? ""}
            inputMode="numeric"
            autoComplete="off"
          />
        )}
      </div>
      <EditorError error={fetcher.data?.error} />
      <EditorActions saving={fetcher.state !== "idle"} onCancel={close} />
    </fetcher.Form>
  );
}

function JobRow({ job, last }: { job: WorkJob; last?: boolean }) {
  const remove = useFetcher<ActionData>();
  return (
    <DetailRow
      tileId={job.current ? "t12" : "t15"}
      label={workYearsLabel(job)}
      value={`${job.position} at ${job.company}`}
      detail={job.location}
      editor={(close) => (
        <div className="flex flex-col gap-2">
          <JobEditor job={job} close={close} />
          <remove.Form method="post">
            <input type="hidden" name="intent" value="remove-work" />
            <input type="hidden" name="id" value={job.id} />
            <Button type="submit" size="sm" variant="ghost" disabled={remove.state !== "idle"}>
              Remove this job
            </Button>
          </remove.Form>
        </div>
      )}
      last={last}
    />
  );
}

function WorkHistory({ data }: { data: OnboardingView }) {
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  return (
    <div className="flex flex-col pt-3">
      <div className="flex items-center justify-between pb-1">
        <span className="text-sm font-bold text-os-muted">Work history</span>
        <span className="flex items-center gap-3">
          <button
            type="button"
            className="text-sm font-bold text-os-accent hover:text-os-accent-hover"
            onClick={() => setImporting(true)}
          >
            Import from resume
          </button>
          {adding ? null : (
            <button
              type="button"
              className="text-sm font-bold text-os-accent hover:text-os-accent-hover"
              onClick={() => setAdding(true)}
            >
              Add a job
            </button>
          )}
        </span>
      </div>
      {data.jobs.length === 0 && !adding ? <p className="py-2 text-sm text-os-grey">No jobs added yet.</p> : null}
      {adding ? (
        <div className="py-2 pl-[28px] sm:pl-[42px]">
          <JobEditor job={null} close={() => setAdding(false)} />
        </div>
      ) : null}
      {data.jobs.map((job, i) => (
        <JobRow key={job.id} job={job} last={i === data.jobs.length - 1} />
      ))}
      {importing ? (
        <ImportWorkHistoryModal
          memberId={data.userId}
          existing={data.jobs.map((j) => ({
            id: j.id,
            company: j.company,
            position: j.position,
            description: null,
            location: j.location,
            workMode: null,
            startMonth: j.startMonth,
            endMonth: j.endMonth,
          }))}
          onClose={() => setImporting(false)}
        />
      ) : null}
    </div>
  );
}

function DetailRow({
  tileId,
  label,
  value,
  detail,
  editor,
  editLabel = "Edit",
  last,
  labelWidth = "w-[110px]",
}: {
  tileId: string;
  label: string;
  value: string;
  detail?: string | null;
  editor?: (close: () => void) => ReactNode;
  editLabel?: string;
  last?: boolean;
  labelWidth?: string;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <div className={cn("flex flex-col py-[11px]", !last && "border-b border-os-well")}>
      <div className="flex items-center gap-3.5">
        <RowTile id={tileId} />
        <div className={cn(labelWidth, "shrink-0 text-sm text-os-muted")}>{label}</div>
        <div className="flex min-w-0 grow flex-col gap-px">
          <div className="text-[15px] font-semibold leading-[18px] text-foreground">{value}</div>
          {detail ? <div className="text-sm text-os-grey">{detail}</div> : null}
        </div>
        {editor && !editing ? (
          <button
            type="button"
            className="text-sm font-bold text-os-accent hover:text-os-accent-hover"
            onClick={() => setEditing(true)}
            aria-expanded={false}
          >
            {editLabel}
          </button>
        ) : null}
      </div>
      {editing && editor ? <div className="mt-3 pl-[28px] sm:pl-[42px]">{editor(() => setEditing(false))}</div> : null}
    </div>
  );
}

function ContactStep({
  data,
  next,
  saving,
  onBack,
}: {
  data: OnboardingView;
  next: () => void;
  saving: boolean;
  onBack: () => void;
}) {
  return (
    <>
      <StepHeader
        eyebrow="Account"
        title="Your email"
        sub="Sign-in codes and DALI OS updates go to this address. It can be changed later in settings."
      />
      <div className="pb-8">
        <ContactEmailPicker
          data={data.contactEmail}
          solid
          onDone={next}
          secondary={
            <Button variant="ghost" disabled={saving} onClick={onBack}>
              Back
            </Button>
          }
        />
      </div>
    </>
  );
}

function studyLine(data: OnboardingView): string | null {
  const majors = data.majors.join(" and ");
  const minors = data.minors.length > 0 ? `${data.minors.join(" and ")} ${data.minors.length === 1 ? "minor" : "minors"}` : "";
  return [majors || "Majors not added yet", minors].filter(Boolean).join(", ");
}

function DaliRecord({ data }: { data: OnboardingView }) {
  const { dali } = data;
  return (
    <div className="mt-4 flex flex-col gap-3 rounded-os-card bg-os-card px-4 pb-3 pt-3.5 border border-os-container">
      <div className="flex items-center justify-between pb-1">
        <span className="text-sm font-bold text-os-muted">On record at DALI</span>
      </div>
      <ReportCorrection />
      <DetailRow
        tileId="t8"
        label="At DALI"
        labelWidth="w-[94px]"
        value={
          dali.projectCount > 0
            ? `${pluralize(dali.projectCount, "project")}, ${pluralize(dali.termCount, "term")}`
            : "No projects on record"
        }
        detail={projectsLine(dali.projectNames) || null}
        last
      />
      <RolesSection roles={data.roles} />
    </div>
  );
}

function DetailsStep({ data, next, saving }: { data: OnboardingView; next: () => void; saving: boolean }) {
  const place = structuredPlace(data.basedIn);
  return (
    <>
      <StepHeader
        eyebrow="Step 1 of 3"
        title="Check your details"
        sub="These come from your time at DALI, and anything out of date can be changed here."
      />
      <div className="flex flex-col pb-7">
        <DetailRow
          tileId="t4"
          label="Class"
          value={data.classYear ? `Class of ${data.classYear}` : "Not added yet"}
          detail={studyLine(data)}
          editor={(close) => <ClassEditor data={data} close={close} />}
        />
        <DetailRow
          tileId="t5"
          label="Hometown"
          value={data.hometown || "Not added yet"}
          editor={(close) => <HometownEditor data={data} close={close} />}
        />
        <DetailRow
          tileId="t14"
          label="Based in"
          value={place || "Not added yet"}
          editLabel={place ? "Edit" : "Add"}
          editor={(close) => <BasedInEditor data={data} close={close} />}
          last
        />
        <WorkHistory data={data} />
        <DaliRecord data={data} />
      </div>
      <div className="flex items-center gap-2.5">
        <Button solid disabled={saving} onClick={next}>
          Continue
        </Button>
      </div>
    </>
  );
}

function FieldLabel({ tileId, children }: { tileId: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <RowTile id={tileId} size={16} />
      <span className="text-base font-bold text-foreground">{children}</span>
    </div>
  );
}

export type AboutDraft = {
  funFact: string;
  outsideOfWork: string;
  askMeAbout: string[];
  linkedinUrl: string;
  personalSite: string;
  birthday: string;
  dietaryRestrictions: string;
  dietaryNone: boolean;
};

function AboutStep({
  data,
  saving,
  error,
  onNext,
  onBack,
}: {
  data: OnboardingView;
  saving: boolean;
  error?: string;
  onNext: (draft: AboutDraft) => void;
  onBack: () => void;
}) {
  const { formClass } = useOsChrome();
  const [funFact, setFunFact] = useState(data.funFact);
  const [outside, setOutside] = useState(data.outsideOfWork);
  const [topics, setTopics] = useState<string[]>(data.askMeAbout);
  const [linkedinUrl, setLinkedinUrl] = useState(data.linkedinUrl);
  const [personalSite, setPersonalSite] = useState(data.personalSite);
  const [birthday, setBirthday] = useState(data.birthday);
  const [birthdayInvalid, setBirthdayInvalid] = useState(false);
  const [birthdayError, setBirthdayError] = useState<string | null>(null);
  const initialDietary = parseDietary(data.dietaryRestrictions);
  const [dietChips, setDietChips] = useState<string[]>(
    data.dietaryRestrictions === "" && data.dietaryConfirmed ? ["None"] : initialDietary.chips,
  );
  const [dietOther, setDietOther] = useState(initialDietary.other);
  const [linkedinError, setLinkedinError] = useState<string | null>(null);
  const toggleDiet = (option: string) =>
    setDietChips((cur) => {
      if (option === "None") return cur.includes("None") ? [] : ["None"];
      const rest = cur.filter((c) => c !== "None");
      return rest.includes(option) ? rest.filter((c) => c !== option) : [...rest, option];
    });

  const suggestions: string[] = [...ASK_ME_ABOUT_SUGGESTIONS];
  const chips = [...suggestions, ...topics.filter((t) => !suggestions.includes(t))];
  const toggle = (topic: string) =>
    setTopics((cur) => (cur.includes(topic) ? cur.filter((t) => t !== topic) : [...cur, topic]));
  const addCustom = (topic: string) => {
    if (!topics.some((t) => t.toLowerCase() === topic.toLowerCase())) setTopics((cur) => [...cur, topic]);
  };
  const full = topics.length >= MAX_ASK_ME_ABOUT;

  return (
    <>
      <StepHeader eyebrow="Step 2 of 3" title="A bit more about you" sub="Every field here is optional." />
      <div className={cn(formClass, "flex flex-col gap-[22px] pb-8")}>
        <div className="flex flex-col gap-2">
          <FieldLabel tileId="t5">A fun fact</FieldLabel>
          <FormField label="A fun fact" labelHidden value={funFact} onChange={setFunFact} placeholder="Biked every road in Hanover" />
        </div>
        <div className="flex flex-col gap-2">
          <FieldLabel tileId="t15">Ask me about</FieldLabel>
          <div className="flex flex-wrap gap-2">
            {chips.map((topic) => {
              const on = topics.includes(topic);
              return (
                <ToggleChip key={topic} on={on} onToggle={() => toggle(topic)} disabled={!on && full}>
                  {topic}
                </ToggleChip>
              );
            })}
            <AddChip label="Add your own" maxLength={MAX_ASK_ME_ABOUT_LENGTH} disabled={full} onAdd={addCustom} />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <FieldLabel tileId="t12">Outside of work</FieldLabel>
          <FormField label="Outside of work" labelHidden value={outside} onChange={setOutside} placeholder="Climbing, film photography, bad puns" />
        </div>
        <div className="flex flex-col gap-2">
          <FieldLabel tileId="t9">Links</FieldLabel>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <FormField
              label="LinkedIn"
              labelHidden
              value={linkedinUrl}
              onChange={(v) => {
                setLinkedinUrl(v);
                setLinkedinError(null);
              }}
              placeholder="linkedin.com/in/your-name"
              autoComplete="off"
              invalid={linkedinError !== null}
              hint={linkedinError ?? undefined}
              className="sm:min-w-[320px] sm:flex-[2]"
            />
            <FormField label="Personal site" labelHidden type="url" value={personalSite} onChange={setPersonalSite} placeholder="Personal site" autoComplete="off" />
          </div>
        </div>
        <div className="flex flex-col gap-2 border-t border-os-well pt-[18px]">
          <FieldLabel tileId="t8">For DALI events</FieldLabel>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="alumni-birthday" className="text-sm font-semibold text-os-grey">
                Birthday
              </label>
              <BirthdayField
                id="alumni-birthday"
                value={birthday}
                onChange={(iso) => {
                  setBirthday(iso);
                  setBirthdayError(null);
                }}
                onInvalidChange={setBirthdayInvalid}
                error={birthdayError ?? undefined}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Dietary restrictions">
            {DIETARY_OPTIONS.map((option) => (
              <ToggleChip key={option} on={dietChips.includes(option)} onToggle={() => toggleDiet(option)}>
                {option}
              </ToggleChip>
            ))}
          </div>
          <FormField
            label="Something else"
            labelHidden
            value={dietOther}
            onChange={setDietOther}
            placeholder="Something else, like a nut allergy"
            autoComplete="off"
            disabled={dietChips.includes("None")}
          />
        </div>
      </div>
      {error ? (
        <p role="alert" className="mb-3 text-sm text-[var(--os-danger-ink)]">
          {error}
        </p>
      ) : null}
      <div className="flex items-center gap-2.5">
        <Button
          solid
          disabled={saving}
          onClick={() => {
            if (birthdayInvalid) {
              setBirthdayError(BIRTHDAY_INVALID_HINT);
              return;
            }
            if (normalizeLinkedinUrl(linkedinUrl) === null) {
              setLinkedinError(LINKEDIN_SHAPE_HINT);
              return;
            }
            onNext({
              funFact,
              outsideOfWork: outside,
              askMeAbout: topics,
              linkedinUrl,
              personalSite,
              birthday,
              dietaryRestrictions: dietChips.includes("None") ? "" : joinDietary(dietChips, dietOther),
              dietaryNone: dietChips.includes("None"),
            });
          }}
        >
          Next
        </Button>
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
      </div>
    </>
  );
}

function OpenToStep({
  data,
  saving,
  error,
  onFinish,
  onBack,
}: {
  data: OnboardingView;
  saving: boolean;
  error?: string;
  onFinish: (choices: OpenToChoices) => void;
  onBack: () => void;
}) {
  const [choices, setChoices] = useState<OpenToChoices>(data.openTo);
  return (
    <>
      <StepHeader
        eyebrow="Step 3 of 3"
        title="What are you open to?"
        sub="Students and DALI staff only ask for what's turned on here, and your profile can change it later."
      />
      <div className="flex flex-col gap-2.5 pb-8">
        {OPEN_TO_CHOICES.map((c) => {
          const on = choices[c.key];
          return (
            <div
              key={c.key}
              className={cn(
                "flex items-center gap-3.5 rounded-os-card p-3",
                on ? "bg-os-card" : "border border-os-well",
              )}
            >
              <div className="size-11 shrink-0">
                {on ? (
                  <BlockTile tile={{ bg: c.bg, fg: c.fg, motif: c.motif }} />
                ) : (
                  <div className="h-full w-full p-[3px]">
                    <div className="h-full w-full rounded-sm border-[1.5px] border-dashed border-os-container-hi" />
                  </div>
                )}
              </div>
              <div className="flex min-w-0 grow flex-col gap-0.5">
                <div className={cn("text-[15px] font-bold leading-[18px]", on ? "text-foreground" : "text-os-grey")}>
                  {c.title}
                </div>
                <div className={cn("text-sm", on ? "text-os-grey" : "text-os-muted")}>{c.subtitle}</div>
              </div>
              <Toggle
                tone="os"
                aria-label={c.title}
                checked={on}
                onChange={(e) => setChoices((cur) => ({ ...cur, [c.key]: e.target.checked }))}
              />
            </div>
          );
        })}
      </div>
      {error ? (
        <p role="alert" className="mb-3 text-sm text-[var(--os-danger-ink)]">
          {error}
        </p>
      ) : null}
      <div className="flex items-center gap-2.5">
        <Button solid disabled={saving} onClick={() => onFinish(choices)}>
          Finish
        </Button>
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
      </div>
    </>
  );
}

const fadeIn = "motion-safe:animate-auth-card-rise motion-reduce:animate-auth-fade motion-safe:[animation-delay:var(--d)]";

function DoneStep({ data }: { data: OnboardingView }) {
  const pixelNavigate = usePixelNavigate();
  const rows = [...worthALookItems(data.worthALook), PIXEL_LAB_ITEM];
  return (
    <>
      <StepHeader eyebrow="Done" title="Worth a look" sub="These are based on your answers." />
      <div className="flex flex-col pb-8">
        {rows.map((row, i) => (
          <div
            key={row.title}
            data-done-row
            className={cn("flex items-center gap-4 py-4", fadeIn, i < rows.length - 1 && "border-b border-os-well")}
            style={{ "--d": `${FINISH_ROWS_AT_MS + i * 60}ms` } as CSSProperties}
          >
            <RowTile id={row.tileId} size={44} />
            <div className="flex min-w-0 grow flex-col gap-0.5">
              <div className="text-md font-bold text-foreground">{row.title}</div>
              <div className="text-sm leading-[19px] text-os-grey">{row.detail}</div>
            </div>
            <Link
              to={row.to}
              className="text-sm font-bold text-os-accent hover:text-os-accent-hover"
              onClick={
                row === PIXEL_LAB_ITEM
                  ? (e) => {
                      e.preventDefault();
                      pixelNavigate("enter", row.to, e.currentTarget);
                    }
                  : undefined
              }
            >
              Open
            </Link>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2.5">
        <Link to="/" className={buttonClasses("primary", "md", undefined, true)}>
          Go to DALI OS
        </Link>
        <Link to="/profile" className={buttonClasses("ghost", "md")}>
          Edit profile
        </Link>
      </div>
    </>
  );
}

const FINISH_ROWS_AT_MS = 700;

function ProfileCard({ data }: { data: OnboardingView }) {
  const city = data.basedIn.currentLocationCity;
  return (
    <div
      data-testid="profile-card"
      className={cn(
        "absolute inset-x-3 bottom-3 flex items-center gap-3 rounded-os-item border border-os-container bg-os-raised p-3 shadow-lg",
        fadeIn,
      )}
      style={{ "--d": `${FINISH_ROWS_AT_MS}ms` } as CSSProperties}
    >
      <Avatar photoUrl={data.photoUrl} name={data.fullName} size="lg" />
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-base font-bold text-foreground">{data.nameTag.name}</span>
        {data.nameTag.subtitle ? <span className="truncate text-sm text-os-grey">{data.nameTag.subtitle}</span> : null}
        {city ? <span className="truncate text-sm text-os-muted">{city}</span> : null}
      </div>
    </div>
  );
}

function FinishLater({ next }: { next: string | null }) {
  return (
    <Link to={onboardingExitPath(next)} className={buttonClasses("ghost", "md")}>
      Finish later
      <X className="size-4" aria-hidden />
    </Link>
  );
}

function PathCard({
  title,
  description,
  time,
  tiles,
  active,
  disabled,
  onClick,
}: {
  title: string;
  description: string;
  time: string;
  tiles: [string, string, string];
  active?: boolean;
  disabled: boolean;
  onClick: (el: HTMLElement) => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => onClick(e.currentTarget)}
      className={cn(
        "flex flex-1 flex-col items-start gap-3 rounded-xl border-[1.5px] bg-os-card p-5 text-left transition-colors hover:border-os-accent disabled:opacity-60",
        active ? "border-os-accent" : "border-os-container",
      )}
    >
      <div className="flex gap-1.5">
        {tiles.map((id) => (
          <RowTile key={id} id={id} size={20} />
        ))}
      </div>
      <div className="text-base font-bold text-foreground">{title}</div>
      <div className="text-sm leading-[19px] text-os-grey">{description}</div>
      <div className={cn("mt-auto pt-1 text-sm", active ? "text-os-accent" : "text-os-muted")}>{time}</div>
    </button>
  );
}

function StartStep({
  data,
  saving,
  error,
  onForm,
  onLab,
}: {
  data: OnboardingView;
  saving: boolean;
  error?: string;
  onForm: () => void;
  onLab: (el: HTMLElement) => void;
}) {
  const labStarted = data.labAnswered > 0 || data.hasAvatar;
  const formStarted = data.step !== null && data.step !== "lab";
  return (
    <>
      <StepHeader
        eyebrow="Alumni profile"
        title="Two ways to finish your profile"
        sub="Both ask the same few questions, and either one finishes the profile."
      />
      <div className="flex flex-col gap-3 pb-8 sm:flex-row">
        <PathCard
          title="Form"
          description="Your details, a few things about you and what you are open to."
          time={formStarted ? "In progress, pick up where you left off" : "About 3 minutes"}
          tiles={["t4", "t5", "t8"]}
          disabled={saving}
          onClick={onForm}
        />
        <PathCard
          title="Pixel lab"
          description="A pixel avatar, a walk around the lab and Tim's questions."
          time={labStarted ? `${data.labAnswered} of ${data.labTotal} questions answered` : "About 10 minutes"}
          tiles={["t9", "t15", "t16"]}
          active={labStarted}
          disabled={saving}
          onClick={onLab}
        />
      </div>
      {error ? (
        <p role="alert" className="text-sm text-[var(--os-danger-ink)]">
          {error}
        </p>
      ) : null}
    </>
  );
}

function scrollParents(from: HTMLElement | null): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (let el = from; el; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) out.push(el);
  }
  return out;
}

export function useStableScroll(ref: { current: HTMLElement | null }) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let userScrolled = false;
    const timers = new Set<number>();
    const mark = () => {
      userScrolled = true;
    };
    const freeze = () => {
      userScrolled = false;
      const targets = [...scrollParents(root).map((el) => ({ el, top: el.scrollTop })), { el: null, top: window.scrollY }];
      const restore = () => {
        if (userScrolled) return;
        for (const t of targets) {
          if (t.el) {
            if (t.el.scrollTop !== t.top) t.el.scrollTop = t.top;
          } else if (window.scrollY !== t.top) window.scrollTo({ top: t.top });
        }
      };
      for (const delay of [0, 60, 200, 500]) {
        const id = window.setTimeout(() => {
          timers.delete(id);
          restore();
        }, delay);
        timers.add(id);
      }
    };
    root.addEventListener("click", freeze, true);
    root.addEventListener("submit", freeze, true);
    window.addEventListener("wheel", mark, { passive: true });
    window.addEventListener("touchmove", mark, { passive: true });
    return () => {
      root.removeEventListener("click", freeze, true);
      root.removeEventListener("submit", freeze, true);
      window.removeEventListener("wheel", mark);
      window.removeEventListener("touchmove", mark);
      for (const id of timers) window.clearTimeout(id);
    };
  }, [ref]);
}

export function AlumniOnboarding({ data }: { data: OnboardingView }) {
  const stepRef = useRef<HTMLDivElement>(null);
  useStableScroll(stepRef);
  const [screen, setScreen] = useState<OnboardingScreen>(() => screenForStep(data.step));
  const fetcher = useFetcher<ActionData>();
  const pixelNavigate = usePixelNavigate();
  const onOk = useRef<(() => void) | null>(null);
  const handled = useRef<unknown>(null);
  const saving = fetcher.state !== "idle";

  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data || fetcher.data === handled.current) return;
    handled.current = fetcher.data;
    const done = onOk.current;
    onOk.current = null;
    if (fetcher.data.ok) done?.();
  }, [fetcher.state, fetcher.data]);

  const send = (fields: Record<string, string>, then: () => void) => {
    onOk.current = then;
    handled.current = fetcher.data;
    fetcher.submit(fields, { method: "post" });
  };

  const error = fetcher.data?.error;
  const brandStep = (screen === "done" ? 4 : screen === "about" ? 2 : screen === "openTo" ? 3 : 1) as 1 | 2 | 3 | 4;
  const brand = {
    lines: brandLines(brandStep, data.firstName),
    sub: BRAND[brandStep].sub,
    visual:
      screen === "done" ? (
        <div className="relative">
          <BlockWall filled={WALL_SIZE} wave />
          <ProfileCard data={data} />
        </div>
      ) : (
        <BlockWall filled={wallFilledForScreen(screen)} />
      ),
  };

  return (
    <AuthShellV2
      title="Welcome back"
      stepKey={`step-${screen}`}
      brand={brand}
      header={<></>}
      exit={screen !== "done" ? <FinishLater next={data.next} /> : undefined}
      wide
      hideLegal
    >
      <div ref={stepRef}>
      {screen === "start" && (
        <StartStep
          data={data}
          saving={saving}
          error={error}
          onForm={() =>
            send({ intent: "choose-path", path: "form" }, () =>
              setScreen(data.step && data.step !== "lab" ? screenForStep(data.step) : "email"),
            )
          }
          onLab={(el) =>
            send({ intent: "choose-path", path: "lab" }, () =>
              pixelNavigate("enter", withNext(data.hasAvatar ? "/alumni/lab" : "/alumni/welcome", data.next), el),
            )
          }
        />
      )}
      {screen === "email" && (
        <ContactStep
          data={data}
          saving={saving}
          next={() => setScreen("details")}
          onBack={() => send({ intent: "back-to-start" }, () => setScreen("start"))}
        />
      )}
      {screen === "details" && (
        <DetailsStep data={data} saving={saving} next={() => send({ intent: "advance" }, () => setScreen("about"))} />
      )}
      {screen === "about" && (
        <AboutStep
          data={data}
          saving={saving}
          error={error}
          onBack={() => setScreen("details")}
          onNext={(draft) =>
            send(
              {
                intent: "save-about",
                funFact: draft.funFact,
                outsideOfWork: draft.outsideOfWork,
                askMeAbout: JSON.stringify(draft.askMeAbout),
                linkedinUrl: draft.linkedinUrl,
                personalSite: draft.personalSite,
                birthday: draft.birthday,
                dietaryRestrictions: draft.dietaryRestrictions,
                ...(draft.dietaryNone ? { dietaryNone: "on" } : {}),
              },
              () => setScreen("openTo"),
            )
          }
        />
      )}
      {screen === "openTo" && (
        <OpenToStep
          data={data}
          saving={saving}
          error={error}
          onBack={() => setScreen("about")}
          onFinish={(c) =>
            send(
              {
                intent: "finish",
                ...Object.fromEntries(Object.entries(c).filter(([, v]) => v).map(([k]) => [k, "on"])),
              },
              () => setScreen("done"),
            )
          }
        />
      )}
      {screen === "done" && <DoneStep data={data} />}
      </div>
    </AuthShellV2>
  );
}
