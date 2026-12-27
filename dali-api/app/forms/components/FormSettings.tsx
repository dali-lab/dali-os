import { Pill } from "~/components/ui/Pill";
import { quoted } from "~/lib/confirm-copy";
import { Notice } from "~/components/ui/Notice";
import { useState } from "react";
import { Link, useFetcher } from "react-router";
import { Lock, Unlink } from "lucide-react";
import { useLeaveGuard } from "~/components/leave-guard";
import { useOsChrome } from "~/components/os-chrome";
import { Button, buttonClasses } from "~/components/ui/Button";
import { Checkbox } from "~/components/ui/Checkbox";
import { DateField } from "~/components/ui/DateField";
import { useConfirmSubmit } from "~/components/ui/dialog";
import { DocEditor } from "~/components/doc";
import { cn } from "~/lib/cn";
import { formViewOf } from "~/forms/components/ResultsControls";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { isEmptyBlocks } from "~/lib/blocks";
import { getZonedParts, zonedDateTimeLocalToUtc } from "~/lib/timezone";
import type { HiringFormLink } from "~/forms/lib/form-links.server";
import type { RankedBlock } from "~/forms/lib/ranked-blocks";
import type { Question } from "~/types";
import { RankedChoicesPanel } from "./RankedChoicesPanel";

type Usage = { kind: string; label: string; href?: string | null };

// Everything about a form that isn't its questions — response rules, the
// publish schedule, and where it's in use. A managed form (its distribution
// owned by a hiring cycle, offering, etc.) shows only where it's managed and used.
export function FormSettingsView({
  managing,
  usages,
  hiringLinks,
  rankedChoices,
  ...fields
}: {
  managing: { kind?: string; label: string; href?: string | null } | null;
  usages: Usage[];
  hiringLinks: HiringFormLink[];
  rankedChoices?: { questions: Question[]; blocks: RankedBlock[] };
} & Parameters<typeof FormSettingsFields>[0]) {
  const os = useOsChrome();
  return (
    <section aria-label="Form settings" className={cn("os-form max-w-reading rounded-os-card border border-border bg-card", os.panelPad)}>
      <div className="flex flex-col gap-6">
        {managing ? (
          <Notice tone="info" icon={Lock}>
            <div className="flex flex-col gap-1">
              <span>
                Managed by{" "}
                {managing.href ? (
                  <Link to={managing.href} className="font-semibold underline hover:no-underline">
                    {managing.label}
                  </Link>
                ) : (
                  <span className="font-semibold">{managing.label}</span>
                )}
              </span>
              {/* The response rules below are hidden for a managed form, so
                  name the one the staffing slot enforces instead of leaving
                  it to be discovered from a refused submission. */}
              {managing.kind === "staffing" && (
                <span className="text-xs text-muted-foreground">
                  One response per member, always: a second submit is refused
                  and the member sees when they filled it. Unbind the slot to
                  hand the form's settings back.
                </span>
              )}
            </div>
          </Notice>
        ) : (
          <FormSettingsFields {...fields} />
        )}

        {usages.length > 0 && (
          <div className="flex flex-col gap-2">
            <span className={os.heading}>In use</span>
            <div className="flex items-center gap-1.5 flex-wrap text-xs">
              {usages.map((u) => {
                const key = `${u.kind}:${u.label}`;
                return u.href ? (
                  <Link key={key} to={u.href} className={buttonClasses("secondary", "sm")}>
                    {u.label}
                  </Link>
                ) : (
                  <Pill key={key}>{u.label}</Pill>
                );
              })}
            </div>
          </div>
        )}

        {rankedChoices && rankedChoices.questions.length > 0 && (
          <RankedChoicesPanel formId={fields.formId} {...rankedChoices} />
        )}

        {hiringLinks.length > 0 && <HiringLinksPanel links={hiringLinks} />}
      </div>
    </section>
  );
}

// ISO timestamp → the wall-time string a datetime-local input expects.
function toLocalInputValue(iso: string | null, timeZone: string): string {
  if (!iso) return "";
  const { year, month, day, hour, minute } = getZonedParts(new Date(iso), timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}`;
}

// Per-form response settings. Toggles submit both boolean values (single
// idempotent update). Pending fetcher FormData drives optimistic state so
// changes feel instant and settle to the loader's truth. Who can fill is set
// under Share.
function FormSettingsFields({
  formId,
  oneResponsePerMember,
  allowResponseEdit,
  remindBeforeClose,
  confirmationMessage,
  sendReceipt,
  audience,
  hasEmailQuestion,
  notifyOnSubmission,
  listed,
  opensAt,
  closesAt,
}: {
  formId: string;
  oneResponsePerMember: boolean;
  allowResponseEdit: boolean;
  remindBeforeClose: boolean;
  confirmationMessage: unknown;
  sendReceipt: boolean;
  audience: string;
  hasEmailQuestion: boolean;
  notifyOnSubmission: boolean;
  listed: boolean;
  opensAt: string | null;
  closesAt: string | null;
}) {
  const fetcher = useFetcher();
  const tz = useUserTimeZone();
  const { heading } = useOsChrome();
  const err =
    fetcher.data && typeof fetcher.data === "object" && "error" in fetcher.data
      ? String((fetcher.data as { error: unknown }).error)
      : null;

  const pending = fetcher.formData;
  const pendingSettings = pending?.get("intent") === "update-form-settings";
  const oneResponse = pendingSettings
    ? pending!.get("oneResponsePerMember") === "true"
    : oneResponsePerMember;
  const canEdit = pendingSettings
    ? pending!.get("allowResponseEdit") === "true"
    : allowResponseEdit;
  const receipt = pendingSettings
    ? pending!.get("sendReceipt") === "true"
    : sendReceipt;
  const isPublic = audience === "Public";
  const hasCloseTime = closesAt !== null;
  const remind = pendingSettings
    ? pending!.get("remindBeforeClose") === "true"
    : remindBeforeClose;
  const notify = pendingSettings
    ? pending!.get("notifyOnSubmission") === "true"
    : notifyOnSubmission;
  const isListed = pendingSettings
    ? pending!.get("listed") === "true"
    : listed;

  // Window edits stage locally and save on the button — datetime inputs fire
  // change per keystroke in some browsers, so instant-save would spam.
  const [draftOpensAt, setDraftOpensAt] = useState(() => toLocalInputValue(opensAt, tz));
  const [draftClosesAt, setDraftClosesAt] = useState(() => toLocalInputValue(closesAt, tz));
  const windowDirty =
    draftOpensAt !== toLocalInputValue(opensAt, tz) ||
    draftClosesAt !== toLocalInputValue(closesAt, tz);

  function saveWindow() {
    fetcher.submit(
      {
        intent: "update-form-window",
        id: formId,
        opensAt: zonedDateTimeLocalToUtc(draftOpensAt, tz)?.toISOString() ?? "",
        closesAt: zonedDateTimeLocalToUtc(draftClosesAt, tz)?.toISOString() ?? "",
      },
      { method: "post" },
    );
  }

  function saveSettings(
    nextOneResponse: boolean,
    nextNotify: boolean,
    nextListed: boolean,
    nextCanEdit: boolean = canEdit,
    nextRemind: boolean = remind,
    extra: Record<string, string> = {},
  ) {
    fetcher.submit(
      {
        intent: "update-form-settings",
        id: formId,
        oneResponsePerMember: String(nextOneResponse),
        allowResponseEdit: String(nextOneResponse && nextCanEdit),
        remindBeforeClose: String(nextRemind),
        notifyOnSubmission: String(nextNotify),
        listed: String(nextListed),
        sendReceipt: String(receipt),
        ...extra,
      },
      { method: "post" },
    );
  }

  // Saved on the button, not per keystroke. Cleared content sends "" to clear.
  const [draftMessage, setDraftMessage] = useState<unknown>(confirmationMessage);
  const [messageDirty, setMessageDirty] = useState(false);

  useLeaveGuard({
    dirty: () => (windowDirty || messageDirty) && fetcher.state === "idle",
    blocks: ({ currentLocation, nextLocation }) =>
      currentLocation.pathname !== nextLocation.pathname ||
      formViewOf(new URLSearchParams(nextLocation.search)) !== "settings",
  });

  function saveMessage() {
    const cleared = isEmptyBlocks(draftMessage);
    saveSettings(oneResponse, notify, isListed, canEdit, remind, {
      confirmationMessage: cleared ? "" : JSON.stringify(draftMessage),
    });
    setMessageDirty(false);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <span className={heading}>Responses</span>
        <Checkbox
          checked={oneResponse}
          onChange={(e) => saveSettings(e.target.checked, notify, isListed)}
          label="One response per member"
        />
        {oneResponse && (
          <div className="pl-[26px]">
            <Checkbox
              checked={canEdit}
              onChange={(e) => saveSettings(oneResponse, notify, isListed, e.target.checked)}
              label="Let people edit their response"
            />
          </div>
        )}
        <Checkbox
          checked={notify}
          onChange={(e) => saveSettings(oneResponse, e.target.checked, isListed)}
          label="Notify on submission"
        />
        <Checkbox
          checked={isListed}
          onChange={(e) => saveSettings(oneResponse, notify, e.target.checked)}
          label="List in Forms for you"
        />
      </div>

      <div className="flex flex-col gap-2">
        <span className={heading}>Schedule</span>
        <label className="flex items-center gap-2 text-sm">
          <span className="w-14 text-muted-foreground">Opens</span>
          <DateField
            mode="datetime-local"
            value={draftOpensAt}
            onChange={(value) => setDraftOpensAt(value)}
            ariaLabel="Opens at"
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span className="w-14 text-muted-foreground">Closes</span>
          <DateField
            mode="datetime-local"
            value={draftClosesAt}
            onChange={(value) => setDraftClosesAt(value)}
            ariaLabel="Closes at"
          />
        </label>
        <div className="flex flex-col gap-1">
          <Checkbox
            checked={remind && hasCloseTime}
            disabled={!hasCloseTime}
            onChange={(e) =>
              saveSettings(oneResponse, notify, isListed, canEdit, e.target.checked)
            }
            label="Remind people 1 day before closing"
          />
          {!hasCloseTime && (
            <p className="pl-[26px] text-xs text-muted-foreground">Set a close time to use this.</p>
          )}
        </div>
        {windowDirty && (
          <Button
            variant="secondary"
            onClick={saveWindow}
            className="self-start"
          >
            Save schedule
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <span className={heading}>After submitting</span>
        <div className="flex flex-col gap-1">
          <span id="confirmation-message-label" className="text-xs text-muted-foreground">
            Confirmation message
          </span>
          <DocEditor
            features="notes"
            density="compact"
            initialContent={Array.isArray(confirmationMessage) ? confirmationMessage : undefined}
            onChange={(blocks) => {
              setDraftMessage(blocks);
              setMessageDirty(true);
            }}
            placeholder="Shown after someone submits. Add links or next steps."
            className="rounded-os-item bg-popover py-2 border border-border"
          />
          {messageDirty && (
            <Button
              variant="secondary"
              onClick={saveMessage}
              className="self-start mt-1"
            >
              Save message
            </Button>
          )}
        </div>
        <Checkbox
          checked={receipt}
          onChange={(e) =>
            saveSettings(oneResponse, notify, isListed, canEdit, remind, {
              sendReceipt: String(e.target.checked),
            })
          }
          label="Email people a copy of their response"
        />
        {isPublic && (
          <p
            className={`pl-[26px] text-xs ${
              hasEmailQuestion ? "text-muted-foreground" : "text-os-amber"
            }`}
          >
            {hasEmailQuestion
              ? "People who aren't signed in get a short note at the first Email question, without their answers."
              : "Add an Email question so people who aren't signed in get a copy too."}
          </p>
        )}
      </div>

      <p className="text-sm text-muted-foreground">Who can fill this form is set under Share.</p>

      {err && <div className="text-destructive text-xs">{err}</div>}
    </div>
  );
}


// Panel showing every hiring cycle this form is linked to, with an Unlink
// button for cycles still in Draft. Renders nothing when `links` is empty.
function HiringLinksPanel({ links }: { links: HiringFormLink[] }) {
  const confirmSubmit = useConfirmSubmit();
  const { heading } = useOsChrome();
  return (
    <div className="flex flex-col gap-2">
      <span className={heading}>Linked to hiring</span>
      <ul className="space-y-2">
        {links.map((link) => (
          <HiringLinkRow key={`${link.linkType}:${link.cycleDomainFormId ?? link.cycleId}`} link={link} confirmSubmit={confirmSubmit} />
        ))}
      </ul>
    </div>
  );
}

function HiringLinkRow({
  link,
  confirmSubmit,
}: {
  link: HiringFormLink;
  confirmSubmit: ReturnType<typeof useConfirmSubmit>;
}) {
  const fetcher = useFetcher<{ ok?: true; error?: string }>();
  const isSubmitting = fetcher.state !== "idle";
  const responseError =
    fetcher.data && "error" in fetcher.data ? fetcher.data.error : null;

  return (
    <li className="flex items-center justify-between gap-3 text-sm">
      <div className="flex items-center gap-2 min-w-0">
        <Unlink className="size-icon-sm text-muted-foreground flex-shrink-0" />
        <span className="truncate text-foreground">{link.label}</span>
        {responseError && (
          <span className="text-xs text-destructive ml-1">{responseError}</span>
        )}
      </div>
      {link.locked ? (
        <span className="text-xs text-muted-foreground flex-shrink-0">
          {link.lockReason}
        </span>
      ) : (
        <fetcher.Form
          method="post"
          onSubmit={confirmSubmit({
            title: `Unlink the form from ${quoted(link.cycleName, "this cycle")}?`,
            description: "The form itself is kept.",
            tone: "destructive",
            confirmLabel: "Unlink",
          })}
        >
          <input type="hidden" name="intent" value="unlink-hiring-form" />
          <input type="hidden" name="linkType" value={link.linkType} />
          <input type="hidden" name="cycleId" value={link.cycleId} />
          {link.cycleDomainFormId && (
            <input
              type="hidden"
              name="cycleDomainFormId"
              value={link.cycleDomainFormId}
            />
          )}
          <Button type="submit" variant="ghost" size="sm" tone="danger" pending={isSubmitting}>
            Unlink
          </Button>
        </fetcher.Form>
      )}
    </li>
  );
}
