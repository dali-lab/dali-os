import { useEffect, useId, useState } from "react";
import { Form, Link, useRevalidator } from "react-router";
import { Check, Circle, Pencil, Plus, X } from "lucide-react";
import { DocEditor } from "~/components/doc";
import { PresenceProvider } from "~/components/collab/PresenceProvider";
import { SectionHeading } from "~/components/SectionHeading";
import { Avatar } from "~/components/ui/Avatar";
import { Button, buttonClasses } from "~/components/ui/Button";
import { useConfirmSubmit } from "~/components/ui/dialog";
import { IconButton } from "~/components/ui/IconButton";
import { ROWS_CLASS, ROW_CLASS } from "~/components/ui/Table";
import { TextInput } from "~/components/ui/TextInput";
import { cn } from "~/lib/cn";
import { formatDateRange, formatDay, formatDeadline } from "~/lib/display";
import { AddFormModal } from "~/education/components/AddFormModal";
import { AboutCourse, NextSession, nextUp } from "~/education/components/course/parts";
import { InstructorPicker } from "~/education/components/InstructorPicker";
import { OfferingPhotosField } from "~/education/components/OfferingPhotos";
import { certificateRule } from "~/education/lib/completion-rule";
import type { ManageOfferingData } from "~/education/lib/manage-offering.server";
import { courseStatusWord, setupChecklist, type CourseTab, type SetupItem } from "~/education/lib/studio-model";

export function buildSetupItems({ offering, descriptionHtml, questionCount }: ManageOfferingData): SetupItem[] {
  const { sessions } = offering;
  return setupChecklist({
    hasDescription: descriptionHtml.split(/<[^>]*>/).some((text) => text.trim() !== ""),
    sessionsSummary:
      sessions.length > 0
        ? `${sessions.length} ${sessions.length === 1 ? "session" : "sessions"}, ${formatDateRange(sessions[0]!.datetime, sessions.at(-1)!.datetime)}`
        : null,
    hasInstructors: offering.instructors.length > 0,
    questionCount,
    requiresReview: offering.requiresReview,
    signUpCloses: new Date(offering.registrationClosesAt) > new Date() ? formatDeadline(offering.registrationClosesAt) : null,
  });
}

function signUpFigure({ offering }: ManageOfferingData): string {
  switch (courseStatusWord(offering)) {
    case "Draft":
      return "Not open";
    case "Not open":
      return `Opens ${formatDay(offering.registrationOpensAt)}`;
    case "Open for sign-up":
      return `Closes ${formatDay(offering.registrationClosesAt)}`;
    default:
      return "Closed";
  }
}

export function OverviewTab({
  data,
  items,
  href,
  described,
  onDescribe,
}: {
  data: ManageOfferingData;
  items: SetupItem[];
  href: (tab: CourseTab) => string;
  /** The description was opened for editing on this visit, so the loaded text may be old. */
  described: boolean;
  onDescribe: () => void;
}) {
  const { offering, applications } = data;
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const { revalidate } = useRevalidator();
  useEffect(() => {
    if (described) void revalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const edit = (on: boolean) => {
    if (on) onDescribe();
    setEditing(on);
  };
  const draft = offering.status === "Draft" && !offering.closedOutAt;
  const waitlisted = applications.filter((a) => a.status === "Waitlisted").length;
  const certificate = certificateRule(offering);
  const next = nextUp(offering.sessions);

  const figures = [
    {
      label: "Seats",
      value: draft ? String(offering.capacity) : `${offering.approvedCount} of ${offering.capacity} filled`,
      note:
        waitlisted > 0
          ? `${waitlisted} ${waitlisted === 1 ? "person" : "people"} on the waitlist`
          : "A waitlist opens when these are full",
    },
    {
      label: "Sign-up",
      value: signUpFigure(data),
      note: offering.requiresReview ? "An instructor reviews each one" : "First come, first seated",
    },
    ...(certificate ? [{ label: "Certificate", value: certificate, note: "Excused counts as attended" }] : []),
  ];

  const itemAction = (item: SetupItem) => {
    const className = buttonClasses("secondary", "sm");
    if (item.key === "description") {
      return (
        <Button variant="secondary" size="sm" onClick={() => edit(true)}>
          {item.action}
        </Button>
      );
    }
    if (item.key === "instructors") {
      return data.isCore ? (
        <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
          {item.action}
        </Button>
      ) : null;
    }
    const to =
      item.key === "sessions"
        ? href("sessions")
        : item.key === "closes"
          ? href("settings")
          : offering.applicationFormId
            ? `/forms/edit/${offering.applicationFormId}`
            : null;
    return to ? (
      <Link to={to} className={className}>
        {item.action}
      </Link>
    ) : null;
  };

  return (
    <div className="flex flex-col gap-6">
      <dl className={cn("grid gap-4", figures.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
        {figures.map((f) => (
          <div key={f.label} className="rounded-os-card border border-border bg-card px-5 py-4">
            <dt className="text-xs text-muted-foreground">{f.label}</dt>
            <dd className="mt-0.5 font-semibold text-foreground">{f.value}</dd>
            <dd className="mt-0.5 text-xs text-muted-foreground">{f.note}</dd>
          </div>
        ))}
      </dl>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_304px]">
        <div className="flex min-w-0 flex-col gap-6">
          {draft && (
            <section className="flex flex-col gap-3">
              <SectionHeading title="Before you open sign-up" hint={`${items.filter((i) => i.done).length} of ${items.length} done`} />
              <ul className={ROWS_CLASS}>
                {items.map((item) => (
                  <li key={item.key} className={cn(ROW_CLASS, "flex items-center gap-4 px-5 py-3")}>
                    {item.done ? (
                      <Check className="size-icon shrink-0 text-os-green" aria-label="Done" />
                    ) : (
                      <Circle className="size-icon shrink-0 text-muted-foreground" aria-label="To do" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground">{item.label}</p>
                      <p className="text-xs text-muted-foreground">{item.detail}</p>
                    </div>
                    {!item.done && itemAction(item)}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!draft && next && (
            <NextSession
              session={next}
              action={
                <Link to={`${href("sessions")}&open=${next.id}`} className={buttonClasses("secondary")}>
                  Open session
                </Link>
              }
            />
          )}
          <CourseAbout data={data} opened={described} editing={editing} onEdit={edit} />
          <OfferingPhotosField photos={offering.photos} />
        </div>
        <Instructors data={data} adding={adding} onAdding={setAdding} />
      </div>
    </div>
  );
}

function CourseAbout({
  data,
  opened,
  editing,
  onEdit,
}: {
  data: ManageOfferingData;
  opened: boolean;
  editing: boolean;
  onEdit: (on: boolean) => void;
}) {
  const { offering, collabToken, userName, descriptionHtml } = data;
  const canEdit = collabToken !== null && offering.descriptionDocId !== null;
  return (
    <AboutCourse
      html={descriptionHtml}
      empty="Say what the course covers, who it's for and what people make."
      actions={
        <Button
          variant="secondary"
          size="sm"
          disabledReason={!canEdit && "Sign in again to edit this."}
          onClick={() => onEdit(!editing)}
        >
          {!editing && <Pencil className="size-icon-sm" aria-hidden />}
          {editing ? "Done" : "Edit"}
        </Button>
      }
    >
      {opened && canEdit ? (
        <PresenceProvider pageId={`eduoffering:${offering.id}`} token={collabToken} userName={userName}>
          <DocEditor
            features="notes"
            aiEnabled
            editable={editing}
            collab={{ documentName: offering.descriptionDocId!, token: collabToken, userName }}
            placeholder="What the course covers, who it's for and what people make"
          />
        </PresenceProvider>
      ) : undefined}
    </AboutCourse>
  );
}

function Instructors({ data, adding, onAdding }: { data: ManageOfferingData; adding: boolean; onAdding: (on: boolean) => void }) {
  const { offering, externalInstructors, instructorCandidates, memberInstructorIds, isCore } = data;
  const [inviting, setInviting] = useState(false);
  const confirmSubmit = useConfirmSubmit();
  const id = useId();
  const external = new Set(externalInstructors.map((x) => x.userId));
  return (
    <section className="flex flex-col gap-3">
      <SectionHeading
        title="Instructors"
        actions={
          isCore && (
            <Button variant="secondary" size="sm" onClick={() => onAdding(true)}>
              <Plus className="size-icon-sm" aria-hidden />
              Add
            </Button>
          )
        }
      />
      <div className="flex flex-col gap-3 rounded-os-card border border-border bg-card p-4">
        {offering.instructors.length === 0 && <p className="text-sm text-muted-foreground">Nobody yet.</p>}
        <ul className="flex flex-col gap-3 empty:hidden">
          {offering.instructors.map((i) => (
            <li key={i.userId} className="flex items-center gap-3">
              <Avatar photoUrl={i.photoUrl} name={i.name} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{i.name}</p>
                {external.has(i.userId) && <p className="text-xs text-muted-foreground">From outside the lab</p>}
              </div>
              {isCore && external.has(i.userId) && (
                <Form
                  method="post"
                  onSubmit={confirmSubmit({
                    title: `Remove ${i.name}?`,
                    description: "They stop being an instructor here. You can invite them again.",
                    confirmLabel: "Remove",
                    tone: "destructive",
                  })}
                >
                  <input type="hidden" name="intent" value="remove-external-instructor" />
                  <input type="hidden" name="userId" value={i.userId} />
                  <IconButton label={`Remove ${i.name}`} icon={X} size="md" type="submit" />
                </Form>
              )}
            </li>
          ))}
        </ul>
        {isCore && (
          <Button variant="secondary" className="w-full" onClick={() => setInviting(true)}>
            Invite from outside
          </Button>
        )}
      </div>
      {isCore && (
        <>
          <AddFormModal
            open={adding}
            onClose={() => onAdding(false)}
            title="Instructors"
            subtitle="Lab members who run this course."
            intent="set-instructors"
            submitLabel="Save"
          >
            <InstructorPicker candidates={instructorCandidates} initialSelectedIds={memberInstructorIds} />
          </AddFormModal>
          <AddFormModal
            open={inviting}
            onClose={() => setInviting(false)}
            title="Invite from outside"
            subtitle="Someone at Dartmouth who isn't in the lab. They can run this course and nothing else."
            intent="invite-external-instructor"
            submitLabel="Invite"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <label htmlFor={`${id}-first`} className="block">
                <span className="os-field-label">First name</span>
                <TextInput id={`${id}-first`} name="firstName" required className="mt-1.5 w-full" />
              </label>
              <label htmlFor={`${id}-last`} className="block">
                <span className="os-field-label">Last name</span>
                <TextInput id={`${id}-last`} name="lastName" required className="mt-1.5 w-full" />
              </label>
              <label htmlFor={`${id}-netid`} className="block">
                <span className="os-field-label">NetID</span>
                <TextInput id={`${id}-netid`} name="netId" required className="mt-1.5 w-full" />
              </label>
            </div>
          </AddFormModal>
        </>
      )}
    </section>
  );
}
