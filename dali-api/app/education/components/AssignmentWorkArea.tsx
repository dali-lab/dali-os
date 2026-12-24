import { useEffect, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { useSubmit, useActionData, useNavigation } from "react-router";
import { RESUBMITTED_AFTER_GRADING, needsRegrade } from "~/education/lib/regrade";
import { FileAttachment } from "~/components/FilePreview";
import { DocEditor, countWords } from "~/components/doc";
import { PresenceProvider } from "~/components/collab/PresenceProvider";
import { Button } from "~/components/ui/Button";
import { formatDateTime } from "~/lib/display";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { TextInput } from "~/components/ui/TextInput";
import { TextArea } from "~/components/ui/TextArea";
import { newUploadKey } from "~/lib/upload-client";
import { uploadCapForKey } from "~/lib/file-validation";
import { useToast } from "~/components/ui/toast";

const SUBMITTED_TOAST: Record<AssignmentView["submissionType"], string> = {
  Doc: "Turned in",
  Complete: "Marked complete",
  Text: "Submitted",
  File: "Submitted",
  Mixed: "Submitted",
  Link: "Submitted",
};

export type AssignmentView = {
  id: string;
  title: string;
  dueAt: string | Date | null;
  submissionType: "Text" | "File" | "Mixed" | "Link" | "Complete" | "Doc";
  instructionsContent: unknown;
  /** Null = complete/incomplete; non-null = scored out of this many points. */
  points?: number | null;
};

export type SubmissionView = {
  textContent: string | null;
  files: { key: string; name: string }[];
  link?: string | null;
  contentDocId?: string | null;
  submittedAt: string | Date | null;
  gradedAt: string | Date | null;
  grade: string | null;
  /** Numeric score recorded alongside the grade (only when assignment has points). */
  score?: number | null;
  feedbackText: string | null;
  // Released instructor feedback as BlockNote blocks (read server-side); falls
  // back to the feedbackText mirror for pre-migration submissions.
  feedbackContent?: unknown;
} | null;

export function AssignmentWorkArea({
  assignment,
  submission,
  canSubmit,
  collabToken,
  userName,
}: {
  assignment: AssignmentView;
  submission: SubmissionView;
  canSubmit: boolean;
  collabToken?: string | null;
  userName?: string;
}) {
  const tz = useUserTimeZone();
  const [text, setText] = useState(submission?.textContent ?? "");
  const [files, setFiles] = useState<{ key: string; name: string }[]>(
    submission?.files ?? [],
  );
  const [link, setLink] = useState(submission?.link ?? "");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const actionData = useActionData<{ ok?: boolean; error?: string }>();
  const navigation = useNavigation();
  const submit = useSubmit();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const awaitingResult = useRef(false);
  const uploadCap = uploadCapForKey(`education/submissions/${assignment.id}`);

  useEffect(() => {
    if (navigation.state !== "idle" || !awaitingResult.current) return;
    awaitingResult.current = false;
    if (actionData?.ok) toast.success(SUBMITTED_TOAST[assignment.submissionType]);
  }, [navigation.state, actionData, toast, assignment.submissionType]);

  // DocEditor can only render client-side (no SSR).
  useEffect(() => setMounted(true), []);

  const pastDue = assignment.dueAt != null && new Date(assignment.dueAt) < new Date();
  const wantsText = assignment.submissionType === "Text" || assignment.submissionType === "Mixed";
  const wantsFiles = assignment.submissionType === "File" || assignment.submissionType === "Mixed";

  async function uploadFile(file: File) {
    setUploading(true);
    setUploadError(null);
    try {
      const presignRes = await fetch("/api/upload/presign", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: newUploadKey(`education/submissions/${assignment.id}`, file.name),
          contentType: file.type || "application/octet-stream",
          contentLength: file.size,
        }),
      });
      if (!presignRes.ok) {
        const text = await presignRes.text();
        let message = "Failed to get upload URL";
        try {
          message = (JSON.parse(text) as { error?: string }).error ?? message;
        } catch {
          // non-JSON error body
        }
        throw new Error(message);
      }
      const { url, fields, key } = (await presignRes.json()) as {
        url: string;
        fields: Record<string, string>;
        key: string;
      };
      const formData = new FormData();
      for (const [name, value] of Object.entries(fields)) formData.append(name, value);
      formData.append("file", file);
      const uploadRes = await fetch(url, { method: "POST", body: formData });
      if (!uploadRes.ok) throw new Error("Upload failed");
      setFiles((f) => [...f, { key, name: file.name }]);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const fd = new FormData();
    fd.set("intent", "submit-assignment");
    fd.set("textContent", text);
    fd.set("files", JSON.stringify(files));
    fd.set("link", link);
    awaitingResult.current = true;
    submit(fd, { method: "post" });
  }

  const gradeBlock = submission?.gradedAt != null && (
    <section className="bg-os-accent/5 border border-os-accent/30 rounded-lg p-4">
      <p className="text-xs font-semibold text-os-accent">
        {submission.score != null && assignment.points != null
          ? `Grade · ${submission.score}/${assignment.points}${submission.grade ? ` · ${submission.grade}` : ""}`
          : submission.grade
            ? `Grade · ${submission.grade}`
            : "Graded"}
        {` · ${formatDateTime(submission.gradedAt, tz)}`}
      </p>
      {needsRegrade(submission) && (
        <p className="mt-1 text-xs text-muted-foreground">{RESUBMITTED_AFTER_GRADING}</p>
      )}
      {countWords(submission.feedbackContent) > 0 ? (
        <div className="mt-1">
          <DocEditor
            features="notes"
            editable={false}
            initialContent={submission.feedbackContent}
          />
        </div>
      ) : submission.feedbackText ? (
        <p className="text-sm text-foreground whitespace-pre-wrap mt-1">
          {submission.feedbackText}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground italic mt-1">No written feedback.</p>
      )}
    </section>
  );

  return (
    <div className="flex flex-col gap-5 max-w-3xl">
      <section className="bg-os-card rounded-os-card p-5 border border-os-container">
        {countWords(assignment.instructionsContent) > 0 ? (
          <DocEditor
            features="notes"
            editable={false}
            initialContent={assignment.instructionsContent}
          />
        ) : (
          <p className="text-sm text-muted-foreground italic">No instructions yet.</p>
        )}
      </section>

      {gradeBlock}

      {assignment.submissionType === "Doc" && (
        <section className="bg-os-card rounded-os-card p-5 border border-os-container">
          <div className="flex items-center justify-between gap-4 mb-3">
            <h2 className="text-sm font-semibold text-foreground">Your submission doc</h2>
            {submission?.submittedAt && (
              <span className="text-xs text-muted-foreground">
                Turned in {formatDateTime(submission.submittedAt, tz)}
              </span>
            )}
          </div>

          {!canSubmit ? (
            <p className="text-sm text-muted-foreground italic">
              This is a manager preview. Only enrolled students can submit.
            </p>
          ) : (
            <>
              {submission?.contentDocId && collabToken ? (
                mounted ? (
                  <PresenceProvider
                    pageId={`edusubmission:${assignment.id}:${submission.contentDocId}`}
                    token={collabToken}
                    userName={userName ?? "Student"}
                  >
                    <DocEditor
                      key={submission.contentDocId}
                      features="notes"
                      editable={!pastDue}
                      collab={{
                        documentName: submission.contentDocId,
                        token: collabToken,
                        userName: userName ?? "Student",
                      }}
                      placeholder="Write your submission here. It saves automatically."
                      className="border border-border rounded-md min-h-[200px]"
                    />
                  </PresenceProvider>
                ) : (
                  <div className="h-40 animate-pulse rounded-md border border-border bg-muted/30" />
                )
              ) : (
                <p className="text-sm text-muted-foreground italic">
                  {collabToken ? "Loading editor…" : "Sign in again to edit your submission."}
                </p>
              )}

              {actionData?.error && (
                <p className="text-sm text-destructive mt-2">{actionData.error}</p>
              )}
              {pastDue && (
                <p className="text-xs text-muted-foreground italic mt-2">
                  This assignment closed on {formatDateTime(assignment.dueAt!, tz)}.
                </p>
              )}
              {!pastDue && (
                <form onSubmit={onSubmit} className="mt-3">
                  <p className="text-xs text-muted-foreground mb-2">
                    Your doc saves as you type. Turn it in to record your submission time.
                  </p>
                  <Button
                    type="submit"
                    size="sm"
                    className="self-start"
                    disabled={navigation.state !== "idle" || !submission?.contentDocId}
                  >
                    {submission?.submittedAt ? "Re-turn in" : "Turn in"}
                  </Button>
                </form>
              )}
            </>
          )}
        </section>
      )}

      {assignment.submissionType === "Complete" && (
        <section className="bg-os-card rounded-os-card p-5 border border-os-container">
          <div className="flex items-center justify-between gap-4 mb-3">
            <h2 className="text-sm font-semibold text-foreground">Completion</h2>
            {submission?.submittedAt && (
              <span className="text-xs text-muted-foreground">
                Completed {formatDateTime(submission.submittedAt, tz)}
              </span>
            )}
          </div>

          {!canSubmit ? (
            <p className="text-sm text-muted-foreground italic">
              This is a manager preview. Only enrolled students can mark this complete.
            </p>
          ) : submission?.submittedAt ? (
            <p className="text-sm text-foreground">
              You marked this complete on{" "}
              <span className="font-semibold">{formatDateTime(submission.submittedAt, tz)}</span>.
            </p>
          ) : pastDue ? (
            <p className="text-sm text-muted-foreground italic">
              This assignment is past due.
            </p>
          ) : (
            <>
              {actionData?.error && (
                <p className="text-sm text-destructive mb-2">{actionData.error}</p>
              )}
              <form onSubmit={onSubmit}>
                <Button
                  type="submit"
                  size="sm"
                  disabled={navigation.state !== "idle"}
                >
                  Mark complete
                </Button>
              </form>
            </>
          )}
        </section>
      )}

      {assignment.submissionType === "Link" && (
        <section className="bg-os-card rounded-os-card p-5 border border-os-container">
          <div className="flex items-center justify-between gap-4 mb-3">
            <h2 className="text-sm font-semibold text-foreground">
              {submission?.submittedAt ? "Your submission" : "Submit your work"}
            </h2>
            {submission?.submittedAt && (
              <span className="text-xs text-muted-foreground">
                Submitted {formatDateTime(submission.submittedAt, tz)}
              </span>
            )}
          </div>

          {!canSubmit ? (
            <p className="text-sm text-muted-foreground italic">
              This is a manager preview. Only enrolled students can submit.
            </p>
          ) : pastDue && !submission?.submittedAt ? (
            <p className="text-sm text-muted-foreground italic">
              This assignment is past due.
            </p>
          ) : (
            <form onSubmit={onSubmit} className="flex flex-col gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-muted-foreground">
                  Deliverable link
                </span>
                <TextInput
                  type="url"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  placeholder="https://…"
                  required
                  className="mt-1"
                />
              </label>
              {actionData?.error && (
                <p className="text-sm text-destructive">{actionData.error}</p>
              )}
              {pastDue && (
                <p className="text-xs text-os-amber">
                  The due date has passed, so you can't resubmit.
                </p>
              )}
              <Button
                type="submit"
                size="sm"
                className="self-start"
                disabled={navigation.state !== "idle" || pastDue}
              >
                {submission?.submittedAt ? "Resubmit" : "Submit"}
              </Button>
            </form>
          )}
        </section>
      )}

      {(assignment.submissionType === "Text" ||
        assignment.submissionType === "File" ||
        assignment.submissionType === "Mixed") && (
        <section className="bg-os-card rounded-os-card p-5 border border-os-container">
          <div className="flex items-center justify-between gap-4 mb-3">
            <h2 className="text-sm font-semibold text-foreground">
              {submission?.submittedAt ? "Your submission" : "Submit your work"}
            </h2>
            {submission?.submittedAt && (
              <span className="text-xs text-muted-foreground">
                Submitted {formatDateTime(submission.submittedAt, tz)}
              </span>
            )}
          </div>

          {!canSubmit ? (
            <p className="text-sm text-muted-foreground italic">
              This is a manager preview. Only enrolled students can submit.
            </p>
          ) : pastDue && !submission?.submittedAt ? (
            <p className="text-sm text-muted-foreground italic">
              This assignment is past due.
            </p>
          ) : (
            <form onSubmit={onSubmit} className="flex flex-col gap-3">
              {wantsText && (
                <TextArea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  rows={6}
                  placeholder="Write your answer…"
                />
              )}
              {wantsFiles && (
                <div className="flex flex-col gap-2">
                  {files.map((f) => (
                    <FileAttachment
                      key={f.key}
                      url={`/api/upload/raw?key=${encodeURIComponent(f.key)}`}
                      fileName={f.name}
                      trailing={
                        <button
                          type="button"
                          onClick={() => setFiles((cur) => cur.filter((x) => x.key !== f.key))}
                          className="shrink-0 text-xs text-muted-foreground hover:text-destructive"
                        >
                          Remove
                        </button>
                      }
                    />
                  ))}
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={uploading}
                      onClick={() => fileRef.current?.click()}
                    >
                      <Upload className="h-4 w-4" aria-hidden />
                      {uploading ? "Uploading…" : files.length > 0 ? "Attach another file" : "Attach a file"}
                    </Button>
                    <span className="text-xs text-muted-foreground">Up to {uploadCap.label} per file</span>
                    <input
                      ref={fileRef}
                      type="file"
                      className="hidden"
                      aria-label="Attach a file"
                      disabled={uploading}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void uploadFile(file);
                        e.target.value = "";
                      }}
                    />
                  </div>
                  {uploadError && (
                    <p className="text-xs text-destructive">{uploadError}</p>
                  )}
                </div>
              )}
              {actionData?.error && (
                <p className="text-sm text-destructive">{actionData.error}</p>
              )}
              {pastDue && (
                <p className="text-xs text-os-amber">
                  The due date has passed, so you can't resubmit.
                </p>
              )}
              <Button
                type="submit"
                size="sm"
                className="self-start"
                disabled={navigation.state !== "idle" || uploading || pastDue}
              >
                {submission?.submittedAt ? "Resubmit" : "Submit"}
              </Button>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
