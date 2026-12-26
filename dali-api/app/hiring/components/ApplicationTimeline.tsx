import { formatDateShort } from "~/lib/display";
import { useState } from "react";
import { useRevalidator } from "react-router";
import { PANEL_CARD, PANEL_TITLE } from "~/components/ApplicantPanel";
import { SectionHeading } from "~/components/SectionHeading";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { Select, type SelectOption } from "~/components/ui/floating";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import { StatusMark } from "~/components/ui/Pill";
import type { TimelineEntry } from "~/hiring/lib/application-timeline";

const PLAIN_BADGES = new Set(["Application", "Interview"]);

/** Everything that moved this applicant along, oldest first. */
export function ApplicationTimeline({ entries }: { entries: TimelineEntry[] }) {
  return (
    <section className="flex flex-col gap-2">
      <SectionHeading title="History" />
      <div className={cn(PANEL_CARD, "px-5 py-4")}>
        {entries.length === 0 && <p className="text-sm text-muted-foreground">Nothing has happened yet.</p>}
        <ol className="flex flex-col gap-3">
          {entries.map((e) => {
            const who = [PLAIN_BADGES.has(e.badge) ? null : e.badge, e.by].filter(Boolean).join(", ");
            const line = [who, e.detail].filter(Boolean).join(". ");
            return (
              <li key={e.id} className="flex items-baseline gap-2.5">
                <StatusMark meaning={e.tone} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-foreground">{e.label}</p>
                  {line && <p className="text-xs text-muted-foreground">{line}</p>}
                </div>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatDateShort(e.at)}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

const STAGE_OPTIONS: SelectOption[] = [
  { value: "InvitedToInterview", label: "Invited to interview" },
  { value: "Accepted", label: "Accepted" },
  { value: "Waitlisted", label: "Waitlisted" },
  { value: "Rejected", label: "Rejected" },
];

const STAGE_LABEL = (value: string) =>
  STAGE_OPTIONS.find((o) => o.value === value)?.label ?? value;

function FinalizeDraftButton({
  draft,
}: {
  draft: { id: string; type: string };
}) {
  const dialog = useDialog();
  const toast = useToast();
  const revalidator = useRevalidator();
  const [busy, setBusy] = useState(false);
  const label = STAGE_LABEL(draft.type).toLowerCase();

  async function finalize() {
    if (
      !(await dialog.confirm({
        title: `Finalize this ${label} decision?`,
        description:
          "This locks the decision in and hands it to the hiring lead to release. Nothing is emailed to the applicant yet.",
        confirmLabel: "Finalize",
      }))
    )
      return;
    setBusy(true);
    try {
      const res = await fetch(`/api/hiring/decisions/${draft.id}/finalize`, {
        method: "POST",
        credentials: "include",
      });
      // 409 means someone else finalized it first, which is the state we
      // wanted — revalidate and let the timeline show the Final row.
      if (!res.ok && res.status !== 409) {
        const body = await res.json().catch(() => ({}));
        toast.error(body.error ?? "Couldn't finalize this decision.");
        return;
      }
      revalidator.revalidate();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      onClick={finalize}
      pending={busy}
    >
      Finalize
    </Button>
  );
}

/** For leads: move an applicant without running a delib, and hand a waiting draft on to be released. */
export function DecisionCard({
  domainApplicationId,
  draft,
}: {
  domainApplicationId: string;
  draft: { id: string; type: string } | null;
}) {
  return (
    <section className={cn(PANEL_CARD, "flex flex-col gap-3 p-5")}>
      <h2 className={PANEL_TITLE}>Decision</h2>
      <p className="text-sm text-muted-foreground">
        {draft
          ? `${STAGE_LABEL(draft.type)} is saved as a draft. The applicant hears nothing until it is finalized and sent.`
          : "A move is saved as a draft. The applicant hears nothing until it is sent."}
      </p>
      <StageMoveControl domainApplicationId={domainApplicationId} variant={draft ? "secondary" : "primary"} />
      {draft && <FinalizeDraftButton draft={draft} />}
    </section>
  );
}

function StageMoveControl({
  domainApplicationId,
  variant,
}: {
  domainApplicationId: string;
  variant: "primary" | "secondary";
}) {
  const dialog = useDialog();
  const toast = useToast();
  const revalidator = useRevalidator();
  const [type, setType] = useState("");
  const [busy, setBusy] = useState(false);

  async function move() {
    if (!type) return;
    const label = STAGE_LABEL(type);
    if (
      !(await dialog.confirm({
        title: `Move this applicant to ${label.toLowerCase()}?`,
        description:
          "This records a draft decision without a delib. The hiring lead still finalizes and releases it, so nothing is emailed yet.",
        confirmLabel: "Move",
      }))
    )
      return;
    setBusy(true);
    try {
      const res = await fetch(`/api/hiring/domain-applications/${domainApplicationId}/decisions`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, stage: "Draft", notes: "Moved without delibs." }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        toast.error(body.error ?? "Couldn't move this applicant.");
        return;
      }
      setType("");
      revalidator.revalidate();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1">
        <Select
          ariaLabel="Move to stage"
          value={type}
          placeholder="Move to stage"
          onChange={setType}
          options={STAGE_OPTIONS}
          buttonClassName="w-full"
        />
      </div>
      <Button
        onClick={move}
        pending={busy} disabled={!type}
        variant={variant}
      >
        Move
      </Button>
    </div>
  );
}
