import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { Button } from "~/components/ui/Button";
import { Notice } from "~/components/ui/Notice";
import { TextInput } from "~/components/ui/TextInput";
import { Toggle } from "~/components/ui/Toggle";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { OPEN_TO_CHOICES } from "~/members/lib/open-to";
import { MAX_LAB_GREETING, MAX_LONG_TEXT } from "~/members/lib/profile-limits";
import type { ProfileMember, ProfilePageData } from "~/members/lib/profile-page.server";
import { CardHeader, PROFILE_CARD, NoneYet } from "./profile-card";
import { CARD_PRESSABLE, TEXT_ACTION, TOUCH_TARGET } from "./profile-styles";

type OpenTo = ProfilePageData["openTo"];

function splitTopics(text: string): string[] {
  return text.split(",").map((t) => t.trim()).filter(Boolean);
}

// Portfolio reviews share the resume switch, so either one turns it on.
function isOn(openTo: OpenTo, key: (typeof OPEN_TO_CHOICES)[number]["key"]) {
  return key === "resumeReviews" ? openTo.resumeReviews || openTo.portfolioReviews : openTo[key];
}

/** An alum's own words: what to ask them, a fun fact, life outside work, their
 *  line in the pixel lab, and what they're open to. */
export function AlumniDetailsCard({
  member,
  openTo,
  canEdit,
}: {
  member: ProfileMember;
  openTo: OpenTo;
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const rows = [
    { label: "Ask me about", value: member.askMeAbout.join(", ") },
    { label: "Fun fact", value: member.funFact },
    { label: "Outside of work", value: member.outsideOfWork },
    { label: "Lab greeting", value: member.labGreeting },
    { label: "Open to", value: OPEN_TO_CHOICES.filter((c) => isOn(openTo, c.key)).map((c) => c.title).join(", ") },
  ];

  return (
    <article className={PROFILE_CARD}>
      <CardHeader
        title="Alumni details"
        trailing={
          canEdit &&
          !editing && (
            <button
              type="button"
              aria-label="Edit alumni details"
              onClick={() => setEditing(true)}
              className={cn("text-sm", TEXT_ACTION, TOUCH_TARGET, CARD_PRESSABLE)}
            >
              Edit
            </button>
          )
        }
      />
      <div className="px-5 pb-5">
        {editing ? (
          <AlumniDetailsForm member={member} openTo={openTo} onClose={() => setEditing(false)} />
        ) : (
          <dl className="flex flex-col">
            {rows.map((r) => (
              <div key={r.label} className="flex flex-col gap-1 border-b border-border py-3 last:border-b-0 last:pb-0">
                <dt className="text-sm font-medium text-muted-foreground">{r.label}</dt>
                <dd className={cn("text-sm leading-[22px] wrap-anywhere", r.value ? "text-foreground" : "text-muted-foreground")}>
                  {r.value || <NoneYet inline />}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </article>
  );
}

function AlumniDetailsForm({ member, openTo, onClose }: { member: ProfileMember; openTo: OpenTo; onClose: () => void }) {
  const fetcher = useFetcher<{ error?: string } | null>();
  const { formClass, fieldLabel } = useOsChrome();
  const [topics, setTopics] = useState(member.askMeAbout.join(", "));
  const busy = fetcher.state !== "idle";

  // Closes once the server takes it, so a refused save keeps what was typed.
  const submitted = useRef(false);
  useEffect(() => {
    if (fetcher.state !== "idle") {
      submitted.current = true;
    } else if (submitted.current) {
      submitted.current = false;
      if (!fetcher.data?.error) onClose();
    }
  }, [fetcher.state, fetcher.data, onClose]);

  return (
    <fetcher.Form method="post" preventScrollReset className={cn(formClass, "flex flex-col gap-4 pt-3")}>
      <input type="hidden" name="intent" value="update-alumni-details" />
      <input type="hidden" name="askMeAbout" value={JSON.stringify(splitTopics(topics))} />
      {fetcher.data?.error && !busy && <Notice tone="danger">{fetcher.data.error}</Notice>}
      <label className={fieldLabel}>
        <span>Ask me about</span>
        <TextInput
          autoFocus
          value={topics}
          onChange={(e) => setTopics(e.target.value)}
          placeholder="Grad school, moving to New York"
        />
      </label>
      <label className={fieldLabel}>
        <span>Fun fact</span>
        <TextInput name="funFact" defaultValue={member.funFact ?? ""} maxLength={MAX_LONG_TEXT} />
      </label>
      <label className={fieldLabel}>
        <span>Outside of work</span>
        <TextInput name="outsideOfWork" defaultValue={member.outsideOfWork ?? ""} maxLength={MAX_LONG_TEXT} />
      </label>
      <label className={fieldLabel}>
        <span>Lab greeting</span>
        <TextInput
          name="labGreeting"
          defaultValue={member.labGreeting ?? ""}
          maxLength={MAX_LAB_GREETING}
          placeholder="Hey! Ask me about anything design."
        />
      </label>
      <fieldset className="flex flex-col gap-2.5">
        <legend className="mb-2 text-sm font-semibold text-foreground">Open to</legend>
        {OPEN_TO_CHOICES.map((c) => (
          <Toggle key={c.key} tone="os" name={c.key} label={c.title} defaultChecked={isOn(openTo, c.key)} />
        ))}
      </fieldset>
      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" size="sm" pending={busy}>
          Save
        </Button>
      </div>
    </fetcher.Form>
  );
}
