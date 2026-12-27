import { useState } from "react";
import { Pencil, Sparkles } from "lucide-react";
import { DetailRow, OS_DETAIL_ICON } from "~/components/os-page";
import { useOsChrome } from "~/components/os-chrome";
import { SectionHeading } from "~/components/SectionHeading";
import { Button } from "~/components/ui/Button";
import { EMPTY_VALUE } from "~/components/ui/EmptyValue";
import { Notice } from "~/components/ui/Notice";
import { TextInput } from "~/components/ui/TextInput";
import { Toggle } from "~/components/ui/Toggle";
import { cn } from "~/lib/cn";
import { OPEN_TO_CHOICES } from "~/members/lib/open-to";
import { MAX_LAB_GREETING } from "~/members/lib/profile-limits";
import type { ProfileMember, ProfilePageData } from "~/members/lib/profile-page.server";
import { PROFILE_CARD } from "./profile-styles";
import { useCardSave } from "./useCardSave";

function splitTopics(text: string): string[] {
  return text.split(",").map((t) => t.trim()).filter(Boolean);
}

export function AlumniDetailsCard({
  member,
  openTo,
  canEdit,
}: {
  member: ProfileMember;
  openTo: ProfilePageData["openTo"];
  canEdit: boolean;
}) {
  const { Form, formRef, editing, setEditing, error, busy, save } = useCardSave();
  const [resetKey, setResetKey] = useState(0);
  const [topicsText, setTopicsText] = useState(member.askMeAbout.join(", "));
  const { formClass } = useOsChrome();
  const isOn = (key: (typeof OPEN_TO_CHOICES)[number]["key"]) =>
    key === "resumeReviews" ? openTo.resumeReviews || openTo.portfolioReviews : openTo[key];
  const openList = OPEN_TO_CHOICES.filter((c) => isOn(c.key)).map((c) => c.title);

  function cancel() {
    setTopicsText(member.askMeAbout.join(", "));
    setResetKey((k) => k + 1);
    setEditing(false);
  }

  return (
    <Form method="post" preventScrollReset ref={formRef}>
      <input type="hidden" name="intent" value="update-alumni-details" />
      <input type="hidden" name="askMeAbout" value={JSON.stringify(splitTopics(topicsText))} />
      <article className={PROFILE_CARD}>
        <SectionHeading
          title="Alumni details"
          actions={
            canEdit &&
            (editing ? (
              <>
                <Button variant="ghost" size="sm" onClick={cancel}>
                  Cancel
                </Button>
                <Button size="sm" onClick={save} pending={busy}>
                  Save
                </Button>
              </>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                <Pencil className="size-icon-sm" aria-hidden />
                Edit
              </Button>
            ))
          }
        />
        {editing && error && <Notice tone="danger">{error}</Notice>}
        <div key={resetKey} className={cn(editing && cn(formClass, "flex flex-col gap-4"))}>
          {editing ? (
            <>
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                Ask me about
                <TextInput
                  value={topicsText}
                  onChange={(e) => setTopicsText(e.target.value)}
                  placeholder="Grad school, moving to New York"
                />
                <span className="text-os-muted">Separate topics with commas.</span>
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                A fun fact
                <TextInput name="funFact" defaultValue={member.funFact ?? ""} />
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                Outside of work
                <TextInput name="outsideOfWork" defaultValue={member.outsideOfWork ?? ""} />
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                Lab greeting
                <TextInput
                  name="labGreeting"
                  defaultValue={member.labGreeting ?? ""}
                  maxLength={MAX_LAB_GREETING}
                  placeholder="Hey! Ask me about anything design."
                />
                <span className="text-os-muted">What people hear when they talk to you in the lab.</span>
              </label>
              <div className="flex flex-col gap-2">
                <span className="text-xs text-muted-foreground">Open to</span>
                {OPEN_TO_CHOICES.map((c) => (
                  <Toggle key={c.key} tone="os" name={c.key} label={c.title} defaultChecked={isOn(c.key)} />
                ))}
              </div>
            </>
          ) : (
            <>
              <DetailRow icon={<Sparkles className={OS_DETAIL_ICON} />} label="Ask me about">
                {member.askMeAbout.length > 0 ? member.askMeAbout.join(", ") : EMPTY_VALUE}
              </DetailRow>
              <DetailRow icon={<Sparkles className={OS_DETAIL_ICON} />} label="Fun fact">
                {member.funFact ?? EMPTY_VALUE}
              </DetailRow>
              <DetailRow icon={<Sparkles className={OS_DETAIL_ICON} />} label="Outside of work">
                {member.outsideOfWork ?? EMPTY_VALUE}
              </DetailRow>
              <DetailRow icon={<Sparkles className={OS_DETAIL_ICON} />} label="Lab greeting">
                {member.labGreeting ?? EMPTY_VALUE}
              </DetailRow>
              <DetailRow icon={<Sparkles className={OS_DETAIL_ICON} />} label="Open to">
                {openList.length > 0 ? openList.join(", ") : EMPTY_VALUE}
              </DetailRow>
            </>
          )}
        </div>
      </article>
    </Form>
  );
}
