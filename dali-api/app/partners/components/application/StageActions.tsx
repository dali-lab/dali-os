// Stage-aware footer actions for PartnerApplicationModal (and reusable from
// the full page). One primary CTA per specs/partner-crm.md §3's transition
// table, a "Request more info" secondary at Interview, and a destructive
// "Reject" available from any open stage. Drag moves on the board stay
// silent (no email) — these are the explicit, side-effecting actions.

import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { ArrowRight, CalendarPlus, Check, FolderPlus, MessageCircleQuestion, X } from "lucide-react";
import type { PageMenuItem } from "~/components/shell/page-menu";
import { PageRowButton, type PageTabControl } from "~/components/os-page";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import type { ApplicationDetail } from "../../lib/partner-application-detail";
import { postPartnerApplicationIntent } from "../../lib/partner-detail-fetch";
import { AcceptForm } from "./AcceptForm";
import { RejectForm } from "./RejectForm";
import { TextArea } from "~/components/ui/TextArea";

type Showing = "accept" | "reject" | "learn-more" | null;

// The smallest slice this needs — a Pick rather than the full ApplicationDetail
// so the full page (core.partners.applications.$id.tsx), whose loader shapes
// the rest of the application differently, can pass its own loader data
// directly instead of reshaping it to match the modal's type.
export type StageActionsApplication = Pick<ApplicationDetail, "id" | "stage" | "resultingProjectId" | "continuesProject">;

/** Splits the stage's buttons: the decision stays in the tab row, the rest are rows in the page menu. */
export function splitStageControls(controls: PageTabControl[]): { row: PageTabControl[]; menu: PageMenuItem[] } {
  const inRow = (c: PageTabControl) => !!c.primary || c.tone === "danger";
  return {
    row: controls.filter(inRow),
    menu: controls
      .filter((c) => !inRow(c))
      .map((c) => ({ group: "contents", key: c.key, label: c.label, icon: c.icon, disabled: c.pending, onSelect: c.onClick! })),
  };
}

type StageActionsProps = {
  application: StageActionsApplication;
  canEdit: boolean;
  onOpenSchedule: () => void;
  onChanged: () => void;
};

export function StageActions(props: StageActionsProps) {
  const { controls, panel } = useStageActions(props);
  if (!props.canEdit) return null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {controls.map((c) => (
          <PageRowButton key={c.key} control={c} iconOnly={false} />
        ))}
      </div>
      {panel}
    </div>
  );
}

/** The buttons for the application's stage, and the form or error the last one opened. */
export function useStageActions({ application, canEdit, onOpenSchedule, onChanged }: StageActionsProps): {
  controls: PageTabControl[];
  panel: ReactNode;
} {
  const [showing, setShowing] = useState<Showing>(null);
  const [whatWeNeed, setWhatWeNeed] = useState("");
  const [learnMoreBusy, setLearnMoreBusy] = useState(false);
  const [learnMoreError, setLearnMoreError] = useState<string | null>(null);
  const [promoting, setPromoting] = useState(false);
  const [promoteError, setPromoteError] = useState<string | null>(null);
  const [movingToDeciding, setMovingToDeciding] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const dialog = useDialog();
  const navigate = useNavigate();

  function toggle(next: Exclude<Showing, null>) {
    setShowing((cur) => (cur === next ? null : next));
  }

  async function sendLearnMore() {
    if (!whatWeNeed.trim()) {
      setLearnMoreError("Describe what you need from the partner.");
      return;
    }
    setLearnMoreBusy(true);
    setLearnMoreError(null);
    const res = await postPartnerApplicationIntent(application.id, "learn-more", {
      whatWeNeed: whatWeNeed.trim(),
    });
    setLearnMoreBusy(false);
    if (!res.ok) {
      setLearnMoreError(res.error ?? "Couldn't send that request.");
      return;
    }
    setShowing(null);
    setWhatWeNeed("");
    onChanged();
  }

  async function moveToDeciding() {
    setMovingToDeciding(true);
    setMoveError(null);
    try {
      const res = await fetch(`/api/partner-applications/${application.id}/status`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage: "Deciding" }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? `Request failed: ${res.status}`);
      }
      onChanged();
    } catch (e) {
      setMoveError(e instanceof Error ? e.message : "Couldn't move this application.");
    } finally {
      setMovingToDeciding(false);
    }
  }

  async function promote() {
    const reopening = application.continuesProject ?? null;
    const ok = await dialog.confirm(
      reopening
        ? {
            title: `Reopen ${reopening.name}?`,
            description:
              "This is a returning project. Its target terms are added back to the same project, with these spots where a term has none, and the two are linked.",
            confirmLabel: "Reopen project",
          }
        : {
            title: "Create a project from this application?",
            description:
              "It will carry over the partner, start term, and per-domain role requests, and the two will be linked.",
            confirmLabel: "Create project",
          },
    );
    if (!ok) return;
    setPromoting(true);
    setPromoteError(null);
    try {
      const fd = new FormData();
      fd.set("intent", "promote");
      const res = await fetch(`/core/partners/applications/${application.id}`, {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? `Request failed: ${res.status}`);
      }
      // Promotion redirects to the new project — follow it there.
      const url = new URL(res.url);
      navigate(url.pathname + url.search);
    } catch (e) {
      setPromoteError(e instanceof Error ? e.message : "Couldn't create the project.");
    } finally {
      setPromoting(false);
    }
  }

  const stage = application.stage;
  const canReject = stage !== "Rejected" && !application.resultingProjectId;

  const undecided = stage === "Interview" || stage === "Deciding";
  const controls: PageTabControl[] = [];
  if (canReject) controls.push({ key: "reject", label: "Reject", icon: X, tone: "danger", onClick: () => toggle("reject") });
  if (undecided)
    controls.push({ key: "learn-more", label: "Request more info", icon: MessageCircleQuestion, onClick: () => toggle("learn-more") });
  if (stage === "New")
    controls.push({ key: "schedule", label: "Schedule interview", icon: CalendarPlus, primary: true, onClick: onOpenSchedule });
  if (stage === "Interview")
    controls.push({ key: "deciding", label: "Move to deciding", icon: ArrowRight, pending: movingToDeciding, onClick: () => void moveToDeciding() });
  if (undecided) controls.push({ key: "accept", label: "Accept", icon: Check, primary: true, onClick: () => toggle("accept") });
  if (stage === "Accepted" && !application.resultingProjectId)
    controls.push({
      key: "promote",
      label: application.continuesProject ? "Reopen project" : "Create project",
      icon: FolderPlus,
      primary: true,
      pending: promoting,
      onClick: () => void promote(),
    });

  const panel = (showing || promoteError || moveError) && (
    <div className="flex flex-col gap-2">
      {promoteError && <p className="text-xs text-destructive">{promoteError}</p>}
      {moveError && <p className="text-xs text-destructive">{moveError}</p>}

      {showing === "accept" && (
        <AcceptForm
          applicationId={application.id}
          onDone={() => {
            setShowing(null);
            onChanged();
          }}
          onCancel={() => setShowing(null)}
        />
      )}

      {showing === "reject" && (
        <RejectForm
          applicationId={application.id}
          onDone={() => {
            setShowing(null);
            onChanged();
          }}
          onCancel={() => setShowing(null)}
        />
      )}

      {showing === "learn-more" && (
        <div className="mt-2 flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3">
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-muted-foreground">What do we need from them? *</span>
            <TextArea
              size="sm"
              resize="none"
              value={whatWeNeed}
              onChange={(e) => setWhatWeNeed(e.target.value)}
              rows={2}
              placeholder="Describe the specific information or materials you need…"
            />
          </label>
          {learnMoreError && <p className="text-xs text-destructive">{learnMoreError}</p>}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => void sendLearnMore()} pending={learnMoreBusy}>
              Send request
            </Button>
            <button
              type="button"
              onClick={() => setShowing(null)}
              className="text-xs text-muted-foreground hover:underline"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
  return canEdit ? { controls, panel } : { controls: [], panel: null };
}
