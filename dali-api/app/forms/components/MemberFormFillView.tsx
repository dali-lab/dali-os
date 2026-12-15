import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, Pencil } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { Tooltip } from "~/components/ui/floating";
import { desktopVersion } from "~/lib/desktop";
import { FormFillBody, type FillDraft } from "~/forms/components/FormFillBody";
import { FormDoneMessage } from "~/forms/components/FormDone";
import { PageIconPicker } from "~/components/doc-chrome/PageIconPicker";
import {
  FormTileStrip,
  TILE_MOTION,
  type TileStripPhase,
} from "~/forms/components/FormTileStrip";
import { stripPattern } from "~/forms/lib/tile-strip";
import { canAnimate, prefersReducedMotion } from "~/components/meeting-recorder/motion";
import { DocEditor } from "~/components/doc";
import { isEmptyBlocks } from "~/lib/blocks";
import { Button } from "~/components/ui/Button";
import type { Question } from "~/types";

// The shared authenticated form-fill UI. Rendered both by /forms/fill/:token
// and inline by /onboarding (so onboarding has no cross-URL redirect — the tab
// URL matches its content in the embedded workspace). The caller passes the
// already-loaded form data (from loadPublicForm) + its token; submission posts
// to /api/forms/fill/:token, same as before.

export type MemberFormData = {
  name: string;
  iconEmoji?: string | null;
  description: unknown;
  // Block JSON the author wrote for the done screens; empty keeps the default copy.
  confirmationMessage?: unknown;
  versionId: string;
  // Fingerprint echoed back on submit so a mid-fill in-place edit is caught.
  versionUpdatedAt: string;
  questions: Question[];
  token: string;
  prefill?: Record<string, string>;
};

const SETTLE_EASE = "cubic-bezier(.23,1,.32,1)";

const motionOk = (el: Element | null): el is Element => canAnimate(el) && !prefersReducedMotion();

export function MemberFormFillView({
  data,
  // Optional: rendered on the "Submitted" screen instead of the default copy.
  doneContent,
  // Optional extra fields merged into the submit body (e.g. the education
  // session/offering context the fill URL carried).
  extraBody,
  // Optional local path to return to after submitting — carried by the app-lock
  // gate so a required fill lands the member back where they were headed. Shown
  // as a "Continue" button on the done screen.
  next,
  // Seeds the tile strip; the form renders full-bleed inside a flush shell.
  tileSeed,
  allowExit = false,
  // The editor's preview: submit plays the same done sequence without saving.
  preview = false,
  // Changing a response already given: seeded with the stored answers, and
  // saved over the existing response instead of submitting a new one.
  editing,
  // Keeps answers in the browser until submit. `progressUserId` keeps one
  // person's saved answers from showing to another on the same browser.
  saveProgress = false,
  progressUserId = null,
  // Where a new response posts, when not the form's own fill endpoint (a
  // staffing manager adding a response for a member).
  submitUrl,
}: {
  data: MemberFormData;
  doneContent?: React.ReactNode;
  extraBody?: Record<string, string | null>;
  next?: string | null;
  tileSeed?: string | null;
  allowExit?: boolean;
  preview?: boolean;
  editing?: { answers: Record<string, string> };
  saveProgress?: boolean;
  progressUserId?: string | null;
  submitUrl?: string;
}) {
  const navigate = useNavigate();
  const [state, setState] = useState<"idle" | "submitting" | "done">("idle");
  const questions = data.questions;
  const draft: FillDraft | undefined =
    saveProgress && !preview && !editing
      ? {
          kind: "local",
          token: data.token,
          versionId: data.versionId,
          versionUpdatedAt: data.versionUpdatedAt,
          userId: progressUserId,
        }
      : undefined;

  const tiles = useMemo(() => (tileSeed ? stripPattern(tileSeed) : null), [tileSeed]);
  const [tilePhase, setTilePhase] = useState<TileStripPhase>("idle");
  const rootRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const fade = useRef<Animation | null>(null);
  const heightBeforeSettle = useRef<number | null>(null);

  useEffect(() => {
    if (tiles && state === "done" && tilePhase === "folded") {
      heightBeforeSettle.current = rootRef.current?.offsetHeight ?? null;
      setTilePhase("settled");
    }
  }, [tiles, state, tilePhase]);

  useLayoutEffect(() => {
    if (tilePhase !== "settled") return;
    fade.current?.cancel();
    fade.current = null;
    const root = rootRef.current;
    const from = heightBeforeSettle.current;
    if (!motionOk(root) || from === null) return;
    const timing = { duration: TILE_MOTION.settle, easing: SETTLE_EASE };
    root.animate([{ height: `${from}px` }, { height: `${root.offsetHeight}px` }], timing);
    doneRef.current?.animate(
      [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }],
      { ...timing, delay: TILE_MOTION.settle / 4, fill: "backwards" },
    );
  }, [tilePhase]);

  function startFold() {
    setTilePhase("folding");
    const el = formRef.current;
    if (!motionOk(el)) return;
    fade.current = el.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: TILE_MOTION.fade,
      delay: TILE_MOTION.fadeDelay,
      easing: "ease-out",
      fill: "forwards",
    });
  }

  function failSubmit(message: string) {
    setState("idle");
    if (tiles) {
      fade.current?.cancel();
      fade.current = null;
      setTilePhase("idle");
    }
    return message;
  }

  async function submit(submitted: Record<string, string>) {
    setState("submitting");
    if (tiles) startFold();
    if (preview) {
      setState("done");
      return;
    }
    try {
      const res = await fetch(editing || !submitUrl ? `/api/forms/fill/${data.token}` : submitUrl, {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(
          editing
            ? { answers: submitted }
            : {
                versionId: data.versionId,
                versionUpdatedAt: data.versionUpdatedAt,
                answers: submitted,
                ...extraBody,
              },
        ),
      });
      const out = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return failSubmit(out.error ?? `Submission failed (${res.status}).`);
      setState("done");
    } catch {
      return failSubmit("Network error. Try again.");
    }
  }

  const continueButton = next ? (
    <div className="mt-6">
      <Button variant="primary" size="sm" onClick={() => navigate(next)}>
        Continue
      </Button>
    </div>
  ) : (
    allowExit && <FormDoneButton />
  );

  const doneMessage = doneContent ?? (
    <FormDoneMessage
      name={data.name}
      confirmationMessage={data.confirmationMessage}
      editing={Boolean(editing)}
    />
  );

  if (state === "done" && !tiles) {
    return (
      <div className="text-center py-10">
        {doneMessage}
        {continueButton}
      </div>
    );
  }

  const formBody = (
    <FormFillBody
      questions={questions}
      initialAnswers={editing?.answers ?? data.prefill}
      uploadUrl={`/api/forms/fill/${data.token}/upload`}
      draft={draft}
      disableFiles={preview}
      submitting={state !== "idle"}
      submitLabel={editing ? "Save changes" : "Submit"}
      submittingLabel={editing ? "Saving…" : "Submitting…"}
      onSubmit={submit}
      header={
        <>
          <div className="flex items-center gap-3">
            {data.iconEmoji && <PageIconPicker iconEmoji={data.iconEmoji} canEdit={false} onChange={() => {}} />}
            <h1 className="min-w-0 font-heading text-2xl font-bold text-foreground">{data.name}</h1>
          </div>
          {!isEmptyBlocks(data.description) && (
            <div className="mt-2 text-sm text-muted-foreground">
              <DocEditor features="notes" density="compact" editable={false} initialContent={data.description} />
            </div>
          )}
        </>
      }
    />
  );

  if (!tiles) return formBody;

  return (
    <div ref={rootRef} className="overflow-hidden">
      <FormTileStrip cells={tiles} phase={tilePhase} onFolded={() => setTilePhase("folded")} />
      {tilePhase === "settled" ? (
        <div key="done" ref={doneRef} className="p-5 sm:p-8">
          {doneMessage}
          {continueButton}
        </div>
      ) : (
        <div key="form" ref={formRef} className="p-5 sm:p-8">
          <div className="flex items-center gap-2 mb-5">
            {allowExit && <FormExitButton />}
            <FormBrandMark />
          </div>
          {formBody}
        </div>
      )}
    </div>
  );
}

// This route renders outside the app layout, so on the desktop shell (a bare
// WKWebView with no browser back button) the form would otherwise be a dead
// end. Web keeps its own browser chrome.
function useFormExit() {
  const navigate = useNavigate();
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    setIsDesktop(desktopVersion() !== null);
  }, []);

  const exit = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      navigate(-1);
    } else {
      navigate("/");
    }
  };

  return isDesktop ? exit : null;
}

function FormDoneButton() {
  const exit = useFormExit();
  if (!exit) return null;
  return (
    <div className="mt-6">
      <Button variant="primary" size="sm" onClick={exit}>
        Done
      </Button>
    </div>
  );
}

export function FormExitButton() {
  const exit = useFormExit();
  if (!exit) return null;

  return (
    <button
      type="button"
      onClick={exit}
      aria-label="Back"
      className="-ml-1 mr-1 flex items-center justify-center rounded-md p-1 text-muted-foreground hover:text-foreground hover:bg-muted"
    >
      <ChevronLeft className="w-[18px] h-[18px]" />
    </button>
  );
}

function FormBrandMark() {
  return <span className="font-os-logo text-[15px] font-semibold text-os-accent">dali.os</span>;
}

// The branded card chrome both routes wrap the form in. Onboarding opts out of
// the Back control. `flush` drops the padding and brand row for a child that
// draws its own (the tile strip runs edge to edge).
export function MemberFormShell({
  children,
  allowExit = false,
  flush = false,
  editFormHref = null,
}: {
  children: React.ReactNode;
  allowExit?: boolean;
  flush?: boolean;
  editFormHref?: string | null;
}) {
  return (
    <div className="min-h-screen bg-section-bg p-4 sm:p-8 pt-10 sm:pt-16">
      <MemberFormCard allowExit={allowExit} flush={flush} editFormHref={editFormHref}>
        {children}
      </MemberFormCard>
    </div>
  );
}

export function MemberFormCard({
  children,
  allowExit = false,
  flush = false,
  editFormHref = null,
}: {
  children: React.ReactNode;
  allowExit?: boolean;
  flush?: boolean;
  editFormHref?: string | null;
}) {
  return (
    <div
      className={
        flush
          ? "relative mx-auto max-w-2xl bg-card border border-border rounded-os-card overflow-hidden"
          : "relative mx-auto max-w-2xl bg-card border border-border rounded-os-card p-5 sm:p-8"
      }
    >
      {editFormHref && (
        <Tooltip content="Edit form">
          <Link
            to={editFormHref}
            aria-label="Edit form"
            className="absolute right-3 top-3 z-10 flex items-center justify-center rounded-md bg-card/90 p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Pencil className="h-4 w-4" aria-hidden />
          </Link>
        </Tooltip>
      )}
      {!flush && (
        <div className="flex items-center gap-2 mb-6">
          {allowExit && <FormExitButton />}
          <FormBrandMark />
        </div>
      )}
      {children}
    </div>
  );
}
