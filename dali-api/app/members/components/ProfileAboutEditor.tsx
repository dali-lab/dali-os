import { useId, useState, type ReactNode } from "react";
import { AtSign, Lock } from "lucide-react";
import { TimeZoneField } from "~/components/settings/TimeZoneField";
import { BirthdayField } from "~/components/ui/BirthdayField";
import { Tooltip } from "~/components/ui/floating";
import { Notice } from "~/components/ui/Notice";
import { Radio } from "~/components/ui/Radio";
import { TextArea } from "~/components/ui/TextArea";
import { TextInput } from "~/components/ui/TextInput";
import { birthdayInputValue } from "~/lib/birthday";
import type { ProfileMember } from "~/members/lib/profile-page.server";
import { BasedInField } from "./BasedInField";
import { LINK_ROWS, MAIN_ROWS, MORE_ROWS, ROW_LABEL, RowIcon, type RowField } from "./profile-rows";
import type { CardSave } from "./useCardSave";

export const ABOUT_FORM_ID = "profile-about-form";

/** Pronouns and handle, in the line under the name where they read. */
export function SublineEditor({ member }: { member: ProfileMember }) {
  const fid = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`${fid}-pronouns`} className="sr-only">
        Pronouns
      </label>
      <TextInput id={`${fid}-pronouns`} form={ABOUT_FORM_ID} name="pronouns" defaultValue={member.pronouns ?? ""} placeholder="Pronouns" />
      <label htmlFor={`${fid}-handle`} className="sr-only">
        Handle
      </label>
      <div className="flex items-center gap-1.5">
        <Tooltip content="How people @mention you">
          <span className="shrink-0">
            <AtSign className="size-icon" aria-hidden />
          </span>
        </Tooltip>
        <TextInput id={`${fid}-handle`} form={ABOUT_FORM_ID} name="handle" defaultValue={member.handle ?? ""} placeholder="Handle" className="min-w-0 flex-1" />
      </div>
    </div>
  );
}

function EditRow({ field, htmlFor, children }: { field: RowField; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-9 min-w-0 items-start gap-3">
      <span className="flex h-8 items-center">
        <RowIcon field={field} />
      </span>
      <div className="min-w-0 flex-1">
        {htmlFor && (
          <label htmlFor={htmlFor} className="sr-only">
            {ROW_LABEL[field]}
          </label>
        )}
        {children}
      </div>
    </div>
  );
}

/** Edit profile in place: the ID card's own lines, in the same order, turned into fields. */
export function AboutEditor({ member, save }: { member: ProfileMember; save: Pick<CardSave, "Form" | "formRef" | "error"> }) {
  const fid = useId();
  const { Form, formRef, error } = save;

  const text = (name: RowField, value: string | number | null, extra?: { type?: string; inputMode?: "tel"; placeholder?: string }) => (
    <TextInput
      id={`${fid}-${name}`}
      name={name}
      defaultValue={value ?? ""}
      placeholder={ROW_LABEL[name]}
      className="w-full"
      {...extra}
    />
  );
  const list = (name: "majors" | "minors") => text(name, member[name].join(", "), { placeholder: `${ROW_LABEL[name]}, separated by commas` });

  const fields: Record<RowField, { node: ReactNode; labelled?: true }> = {
    majors: { node: list("majors") },
    minors: { node: list("minors") },
    classYear: { node: text("classYear", member.classYear, { type: "number" }) },
    currentLocation: { node: <BasedInField value={member} />, labelled: true },
    timeZone: { node: <TimeZoneField name="timeZone" defaultValue={member.timeZone ?? ""} className="w-full" />, labelled: true },
    email: {
      node: (
        <EmailListEdit
          daliEmail={member.daliEmail}
          dartmouthEmail={member.dartmouthEmail}
          personalEmail={member.personalEmail}
          preferredEmail={member.preferredEmail}
        />
      ),
      labelled: true,
    },
    netId: { node: text("netId", member.netId) },
    hometown: { node: text("hometown", member.hometown) },
    birthday: {
      node: <BirthdayField name="birthday" defaultValue={birthdayInputValue(member.birthday)} className="w-full" />,
      labelled: true,
    },
    dietaryRestrictions: {
      node: (
        <TextArea
          id={`${fid}-dietaryRestrictions`}
          name="dietaryRestrictions"
          rows={2}
          defaultValue={member.dietaryRestrictions ?? ""}
          placeholder={ROW_LABEL.dietaryRestrictions}
          className="w-full"
        />
      ),
    },
    phoneNumber: { node: text("phoneNumber", member.phoneNumber, { inputMode: "tel" }) },
    githubUsername: { node: text("githubUsername", member.githubUsername) },
    linkedinUrl: { node: text("linkedinUrl", member.linkedinUrl, { type: "url" }) },
    personalSite: { node: text("personalSite", member.personalSite, { type: "url" }) },
  };

  return (
    <Form method="post" id={ABOUT_FORM_ID} ref={formRef} preventScrollReset className="flex shrink-0 flex-col gap-3">
      <input type="hidden" name="intent" value="profile" />
      <input type="hidden" name="firstName" value={member.firstName} />
      <input type="hidden" name="lastName" value={member.lastName} />
      {error && <Notice tone="danger">{error}</Notice>}
      {[...MAIN_ROWS, ...MORE_ROWS, ...LINK_ROWS].map((field) => (
        <EditRow key={field} field={field} htmlFor={fields[field].labelled ? undefined : `${fid}-${field}`}>
          {fields[field].node}
        </EditRow>
      ))}
    </Form>
  );
}

/** The school addresses are fixed and the member keeps one personal address. The marked one shows first on the card. */
export function EmailListEdit({
  daliEmail,
  dartmouthEmail,
  personalEmail,
  preferredEmail,
}: {
  daliEmail: string | null;
  dartmouthEmail: string | null;
  personalEmail: string | null;
  preferredEmail: string | null;
}) {
  const locked = [daliEmail, dartmouthEmail].filter((e): e is string => Boolean(e));
  const [personal, setPersonal] = useState(personalEmail ?? "");
  // "personal" follows the address while it is being typed.
  const [primary, setPrimary] = useState<string | null>(() => {
    const wanted = preferredEmail?.toLowerCase();
    if (!wanted) return null;
    return locked.find((e) => e.toLowerCase() === wanted) ?? (personalEmail?.toLowerCase() === wanted ? "personal" : null);
  });
  const primaryValue = primary === "personal" ? personal.trim() : (primary ?? "");

  const radio = (key: string, email: string) => (
    <Tooltip content="Primary email">
      <Radio aria-label={`Make ${email || "your personal email"} primary`} checked={primary === key} onChange={() => setPrimary(key)} className="shrink-0" />
    </Tooltip>
  );

  return (
    <div className="flex flex-col gap-1.5">
      <input type="hidden" name="preferredEmail" value={primaryValue} />
      {locked.map((email) => (
        <div key={email} className="flex min-h-8 items-center gap-2 text-sm">
          {radio(email, email)}
          <span className="min-w-0 truncate" title={email}>
            {email}
          </span>
          <Lock aria-label="Set by the school, can't be changed" role="img" className="ml-auto size-icon-sm shrink-0" />
        </div>
      ))}
      <div className="flex items-center gap-2">
        {radio("personal", personal)}
        <TextInput
          name="personalEmail"
          type="email"
          aria-label="Personal email"
          placeholder="Personal email"
          value={personal}
          onChange={(e) => setPersonal(e.target.value)}
          className="min-w-0 flex-1"
        />
      </div>
      <p className="text-xs text-os-id-sub">The marked one is your primary email.</p>
    </div>
  );
}
