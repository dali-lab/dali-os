import { quoted } from "~/lib/confirm-copy";
import { useConfirmSubmit } from "~/components/ui/dialog";
import { ManageSection, WELL_ROW_CLASS } from "./manage-ui";
import { DecisionEmailRow } from "./DecisionEmailRow";
import { Form, Link } from "react-router";
import { Select } from "~/components/ui/floating";
import { InstructorPicker } from "~/education/components/InstructorPicker";
import { DECISION_EMAIL_SLOTS, decisionSlot } from "~/education/lib/education-emails";
import { Button } from "~/components/ui/Button";
import { Avatar } from "~/components/ui/Avatar";
import { X } from "lucide-react";
import { OfferingFields } from "~/education/components/OfferingFields";
import { OfferingPhotosField } from "~/education/components/OfferingPhotos";
import { DocEditor } from "~/components/doc";
import { PresenceProvider } from "~/components/collab/PresenceProvider";
import { formatDateShort } from "~/lib/display";
import { SetupChecklist, StudioFact } from "./StudioChrome";
import { issuesCertificates } from "~/education/lib/offering-type";
import { setupChecklist, type SetupItem, type StudioSection } from "~/education/lib/studio-model";

import type { ManageOfferingLoaderData } from "~/education/routes/education.manage.$offeringId";
import { TextInput } from "~/components/ui/TextInput";

function certificateSummary(offering: ManageOfferingLoaderData["offering"]): string {
  return offering.completionMinSessions
    ? `${offering.completionMinSessions} sessions attended`
    : `${Math.round(offering.completionThreshold * 100)}% attendance`;
}

/** The setup checklist built from the live offering, shared by the header's publish gate and the Overview. */
export function buildSetupItems(data: ManageOfferingLoaderData, tz: string) {
  const { offering, journey, externalInstructors } = data;
  const sessionDates = offering.sessions.map((s) => s.datetime);
  const sessionsSummary =
    sessionDates.length > 0
      ? `${sessionDates.length} ${sessionDates.length === 1 ? "session" : "sessions"} · ${formatDateShort(sessionDates[0], tz)}${
          sessionDates.length > 1 ? ` – ${formatDateShort(sessionDates[sessionDates.length - 1], tz)}` : ""
        }`
      : "";
  const instructorNames = [
    ...offering.instructors.map((i) => i.name),
    ...externalInstructors.map((x) => x.name),
  ].filter(Boolean);
  return setupChecklist({
    sessionCount: offering.sessions.length,
    sessionsSummary,
    instructorNames,
    registrationSummary: `Opens ${formatDateShort(offering.registrationOpensAt, tz)} · closes ${formatDateShort(offering.registrationClosesAt, tz)} · ${offering.capacity} seats`,
    hasApplicationForm: offering.applicationFormId !== null,
    requiresReview: offering.requiresReview,
    journeyTitle: journey?.title ?? null,
    journeyModuleCount: journey?.moduleCount ?? null,
    certificateSummary: issuesCertificates(offering.type) ? certificateSummary(offering) : null,
  });
}

/** Overview: the setup checklist, the course's key facts, description and instructors. */
export function OverviewTab({
  data,
  items,
  onNav,
}: {
  data: ManageOfferingLoaderData;
  items: SetupItem[];
  onNav: (s: StudioSection) => void;
}) {
  const {
    collabToken,
    externalInstructors,
    instructorCandidates,
    memberInstructorIds,
    offering,
    userName,
    isCore: core,
  } = data;
  const confirmSubmit = useConfirmSubmit();

  return (
    <div className="flex flex-col gap-8">
      {offering.status === "Draft" && !offering.closedOutAt && <SetupChecklist items={items} onNav={onNav} />}

      <section className="grid gap-6 sm:grid-cols-3">
        <StudioFact label="Capacity" value={`${offering.capacity} seats`} note="Waitlist opens when full" />
        <StudioFact
          label="Admission"
          value={offering.requiresReview ? "Reviewed" : "Auto-approve"}
          note={offering.requiresReview ? "You approve each applicant" : "First come, first seated"}
        />
        {issuesCertificates(offering.type) && (
          <StudioFact label="Certificate" value={certificateSummary(offering)} note="Excused counts as attended" />
        )}
      </section>

      <ManageSection title="Description">
        {collabToken && offering.descriptionDocId ? (
          <PresenceProvider pageId={`eduoffering:${offering.id}`} token={collabToken} userName={userName}>
            <DocEditor
              features="notes"
              aiEnabled
              collab={{ documentName: offering.descriptionDocId, token: collabToken, userName }}
              placeholder="What this offering covers, who it's for, what attendees build…"
              className="rounded-os-item bg-os-well"
            />
          </PresenceProvider>
        ) : (
          <p className="text-sm italic text-muted-foreground">Sign in again to edit the description.</p>
        )}
      </ManageSection>

      <ManageSection title="Posters and photos">
        <OfferingPhotosField photos={offering.photos} />
      </ManageSection>

      {core && (
        <>
          <ManageSection title="Instructors">
            <Form method="post" className="os-form">
              <input type="hidden" name="intent" value="set-instructors" />
              <InstructorPicker candidates={instructorCandidates} initialSelectedIds={memberInstructorIds} />
              <div className="mt-4 flex justify-end">
                <Button type="submit" variant="secondary">
                  Save instructors
                </Button>
              </div>
            </Form>
          </ManageSection>

          <ManageSection title="External instructors">
            {externalInstructors.length > 0 && (
              <ul className="mb-4 flex flex-col gap-2">
                {externalInstructors.map((x) => (
                  <li key={x.userId} className={WELL_ROW_CLASS}>
                    <span className="inline-flex min-w-0 items-center gap-2 text-sm text-foreground">
                      <Avatar name={x.name} size="xs" />
                      <span className="truncate">{x.name}</span>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                        External
                      </span>
                    </span>
                    <Form
                      method="post"
                      onSubmit={confirmSubmit({
                        title: `Remove ${x.name}?`,
                        description: "They're no longer an instructor here. You can invite them again.",
                        confirmLabel: "Remove",
                        tone: "destructive",
                      })}
                    >
                      <input type="hidden" name="intent" value="remove-external-instructor" />
                      <input type="hidden" name="userId" value={x.userId} />
                      <button type="submit" aria-label={`Remove ${x.name}`} className="os-icon-btn hover:text-destructive">
                        <X className="size-icon" />
                      </button>
                    </Form>
                  </li>
                ))}
              </ul>
            )}

            <Form method="post" className="os-form flex flex-col gap-3 sm:flex-row sm:items-center">
              <input type="hidden" name="intent" value="invite-external-instructor" />
              <div className="flex flex-1 flex-col gap-3 sm:flex-row">
                <TextInput name="firstName" required placeholder="First name" />
                <TextInput name="lastName" required placeholder="Last name" />
                <TextInput name="netId" required placeholder="NetID" className="sm:max-w-[9rem]" />
              </div>
              <Button type="submit" variant="secondary">
                Invite
              </Button>
            </Form>
          </ManageSection>
        </>
      )}

      {core && offering.status === "Draft" && (
        <Form
          method="post"
          onSubmit={confirmSubmit({
            title: `Delete the draft of ${quoted(offering.title, "this offering")}?`,
            description: "This can't be undone.",
            confirmLabel: "Delete",
            tone: "destructive",
          })}
        >
          <input type="hidden" name="intent" value="delete-offering" />
          <Button type="submit" variant="secondary" tone="danger">
            Delete draft
          </Button>
        </Form>
      )}
    </div>
  );
}

/** Registration: the window, capacity and review mode, the application form, and decision emails. */
export function RegistrationTab({ data }: { data: ManageOfferingLoaderData }) {
  const { educationEmails, offering, isCore: core } = data;
  return (
    <div className="flex flex-col gap-6">
      {offering.applicationFormId && (
        <ManageSection
          title="Application form"
          description="What applicants answer. Fillers always see the latest saved version."
          action={
            <Link to={`/forms/edit/${offering.applicationFormId}`} className="text-sm font-medium text-os-accent-ink hover:underline">
              Edit form
            </Link>
          }
        >
          <p className="text-sm text-muted-foreground">Lives in Drive under Education, with this course.</p>
        </ManageSection>
      )}

      <ManageSection title="Course details">
        <Form method="post" className="os-form flex flex-col gap-4">
          <input type="hidden" name="intent" value="update-offering" />
          <OfferingFields values={offering} typeLocked />
          <div className="flex justify-end">
            <Button type="submit">Save details</Button>
          </div>
        </Form>
      </ManageSection>

      {core && (
        <ManageSection title="Decision emails">
          <div className="flex flex-col gap-2">
            {DECISION_EMAIL_SLOTS.map((slot) => (
              <DecisionEmailRow key={slot.status} slot={slot} email={educationEmails[decisionSlot(slot.status)] ?? null} />
            ))}
            <p className="text-xs text-muted-foreground">
              Shared by every course.{" "}
              <Link to="/core/communications/email" className="underline">
                Edit in Core &rarr; Communications &rarr; Email
              </Link>
              .
            </p>
          </div>
        </ManageSection>
      )}
    </div>
  );
}

/** Certificate: which template this course issues at close-out. */
export function CertificateTab({ data }: { data: ManageOfferingLoaderData }) {
  const { certificateBinding, certificateTemplates, isCore: core } = data;
  if (!core) {
    return <p className="text-sm italic text-muted-foreground">Certificates are set up by Core. The lab default template is used unless one is bound here.</p>;
  }
  return (
    <ManageSection
      title="Completion certificate"
      description="The design students get when this course is closed out. Leave it on the lab default, or bind a specific template to this offering."
      action={
        <Link to="/education/certificate-templates" className="text-sm font-medium text-os-accent-ink hover:underline">
          Manage templates
        </Link>
      }
    >
      <Form method="post" className="os-form flex items-center gap-3">
        <input type="hidden" name="intent" value="bind-certificate-template" />
        <Select
          name="templateId"
          defaultValue={certificateBinding ?? ""}
          options={[
            { value: "", label: "Lab default" },
            ...certificateTemplates.map((t) => ({
              value: t.id,
              label: t.isDefault ? `${t.name} (default)` : t.name,
            })),
          ]}
          buttonClassName="flex-1"
        />
        <Button type="submit" variant="secondary">
          Save
        </Button>
      </Form>
      {certificateTemplates.length === 0 && (
        <p className="mt-3 text-sm italic text-muted-foreground">
          No templates yet.{" "}
          <Link to="/education/certificate-templates" className="underline">
            Create one
          </Link>{" "}
          to override the built-in design.
        </p>
      )}
    </ManageSection>
  );
}
