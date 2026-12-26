import { LISTS } from "~/lib/page-trails";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { PageTitle } from "~/components/PageTitle";
import { redirect, useLoaderData, Form } from "react-router";
import { redirectToLogin } from "~/lib/login-next";
import { Pill } from "~/components/ui/Pill";
import type { Route } from "./+types/education.manage.assignments.$assignmentId";
import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { requireOfferingManager } from "~/education/lib/access.server";
import {
  offeringIdForAssignment,
  listSubmissions,
  gradeSubmission,
} from "~/education/lib/assignments.server";
import { manageCoursePath } from "~/education/lib/studio-model";
import { readDocAsBlocks } from "~/collab/read";
import { Button } from "~/components/ui/Button";
import { DocEditor, countWords } from "~/components/doc";
import { PresenceProvider } from "~/components/collab/PresenceProvider";
import { getCollabToken } from "~/lib/collab-token.server";
import { formatDateTime, formatDeadline } from "~/lib/display";
import { TextInput } from "~/components/ui/TextInput";

export const meta: Route.MetaFunction = ({ data }) => [
  { title: `Grade ${data?.assignment.title ?? "Assignment"} · DALI OS` },
];

export const handle = {
  breadcrumbTrail: (
    data:
      | { offeringId: string; offeringTitle: string; assignment: { title: string } }
      | undefined,
  ) => {
    if (!data) return null;
    return [
      LISTS.teaching,
      { label: data.offeringTitle, to: manageCoursePath(data.offeringId) },
      { label: "Curriculum", to: manageCoursePath(data.offeringId, "?tab=curriculum") },
      { label: data.assignment.title },
    ];
  },
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);

  const offeringId = await offeringIdForAssignment(params.assignmentId!);
  if (!offeringId) throw new Response("Not found", { status: 404 });
  const gate = await requireOfferingManager(request, offeringId);
  if (!gate.ok) return redirect("/portal");

  const [assignment, submissions, offering] = await Promise.all([
    prisma.educationAssignment.findUnique({
      where: { id: params.assignmentId },
      select: { id: true, title: true, dueAt: true, submissionType: true, points: true },
    }),
    listSubmissions(params.assignmentId!),
    prisma.educationOffering.findUnique({
      where: { id: offeringId },
      select: { title: true },
    }),
  ]);
  if (!assignment) throw new Response("Not found", { status: 404 });

  // For Doc-type assignments, read each student's collab doc server-side so
  // the instructor sees the content read-only. readDocAsBlocks handles missing
  // rows (doc never opened) by returning []. This avoids decoding a live Y.Doc
  // (CLAUDE.md rule) — reads go through the read.ts helper.
  const submissionsWithDocs = await Promise.all(
    submissions.map(async (s) => ({
      ...s,
      files: (s.files as { key: string; name: string }[]) ?? [],
      docContent: s.contentDocId
        ? await readDocAsBlocks(s.contentDocId)
        : null,
    })),
  );

  return {
    offeringId,
    offeringTitle: offering?.title ?? "Offering",
    assignment,
    submissions: submissionsWithDocs,
    collabToken: await getCollabToken(request),
    userName: `${auth.user.firstName ?? ""} ${auth.user.lastName ?? ""}`.trim(),
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const offeringId = await offeringIdForAssignment(params.assignmentId!);
  if (!offeringId) return Response.json({ error: "Not found" }, { status: 404 });
  const gate = await requireOfferingManager(request, offeringId);
  if (!gate.ok) return gate.response;

  const formData = await request.formData();
  if (formData.get("intent") !== "grade-submission")
    return Response.json({ error: "Unknown intent" }, { status: 400 });
  const scoreRaw = String(formData.get("score") ?? "");
  const scoreParsed = scoreRaw !== "" ? parseInt(scoreRaw, 10) : null;
  const result = await gradeSubmission({
    request,
    submissionId: String(formData.get("submissionId") ?? ""),
    offeringId,
    grade: String(formData.get("grade") ?? ""),
    score: Number.isFinite(scoreParsed) ? scoreParsed : null,
    actorId: auth.user.sub,
  });
  if ("error" in result)
    return Response.json({ error: result.error }, { status: result.status });
  return { ok: true };
}

export default function GradeAssignment() {
  const { assignment, submissions, collabToken, userName } =
    useLoaderData<typeof loader>();

  return (
    <div className="flex flex-col gap-4 max-w-reading">
      <header>
        <PageTitle>{assignment.title}</PageTitle>
        <p className="text-sm text-muted-foreground mt-1">
          {assignment.dueAt
            ? `Due ${formatDeadline(assignment.dueAt)}. `
            : "No due date. "}
          {submissions.filter((s) => s.submittedAt).length} handed in
        </p>
      </header>

      {submissions.length === 0 ? (
        <EmptyState art="graded-sheet" title="Nothing handed in yet">
          Work shows up here as students hand it in.
        </EmptyState>
      ) : (
        submissions.map((s) => (
          <div key={s.id} className="rounded-os-card border border-border bg-card p-5">
            <div className="flex items-center justify-between gap-4">
              <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
                {`${s.student.firstName} ${s.student.lastName}`.trim()}
                {s.needsRegrade && (
                  <Pill dot="waiting">
                    Needs a new grade
                  </Pill>
                )}
              </p>
              <p className="text-xs text-muted-foreground">
                {s.submittedAt ? `Submitted ${formatDateTime(s.submittedAt)}` : "Not submitted"}
                {s.gradedAt ? `. Graded ${formatDateTime(s.gradedAt)}` : ""}
              </p>
            </div>
            {s.textContent && (
              <p className="mt-2 text-sm text-foreground whitespace-pre-wrap rounded-os-item bg-os-well px-4 py-3">
                {s.textContent}
              </p>
            )}
            {s.files.length > 0 && (
              <ul className="mt-2 flex flex-col gap-1">
                {s.files.map((f) => (
                  <li key={f.key}>
                    <a
                      href={`/api/upload/raw?key=${encodeURIComponent(f.key)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sm text-os-accent-ink hover:underline"
                    >
                      {f.name}
                    </a>
                  </li>
                ))}
              </ul>
            )}
            {s.link && (
              <p className="mt-2">
                <a
                  href={s.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-os-accent-ink hover:underline break-all"
                >
                  {s.link}
                </a>
              </p>
            )}
            {assignment.submissionType === "Complete" && s.submittedAt && (
              <p className="mt-2 text-sm text-muted-foreground">
                Marked complete on {formatDateTime(s.submittedAt)}
              </p>
            )}
            {s.docContent !== null && s.docContent !== undefined && (
              <div className="mt-2 rounded-os-item bg-os-well px-4 py-3">
                {countWords(s.docContent) > 0 ? (
                  <DocEditor
                    features="notes"
                    editable={false}
                    initialContent={s.docContent}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No content written yet.
                  </p>
                )}
              </div>
            )}

            <div className="mt-3 pt-3 border-t border-border flex flex-col gap-3">
              <div>
                <p className="text-xs font-semibold text-muted-foreground">
                  Feedback, which the student sees once you grade it. Saves as you type.
                </p>
                {collabToken ? (
                  <PresenceProvider
                    pageId={`edusubmission:${s.id}`}
                    token={collabToken}
                    userName={userName}
                  >
                    <DocEditor
                      features="notes"
                      collab={{
                        documentName: `edusubmission:${s.id}:feedback`,
                        token: collabToken,
                        userName,
                      }}
                      placeholder="What worked, what to try next"
                      className="mt-1 border border-border rounded-md"
                    />
                  </PresenceProvider>
                ) : (
                  <p className="text-xs text-muted-foreground mt-1">
                    Sign in again to edit feedback.
                  </p>
                )}
              </div>
              <Form method="post" className="flex items-end gap-3">
                <input type="hidden" name="intent" value="grade-submission" />
                <input type="hidden" name="submissionId" value={s.id} />
                {assignment.points != null && (
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-muted-foreground">
                      Score (out of {assignment.points})
                    </span>
                    <TextInput
                      type="number"
                      name="score"
                      min={0}
                      max={assignment.points}
                      defaultValue={s.score ?? ""}
                      className="w-24"
                    />
                  </label>
                )}
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-muted-foreground">Grade</span>
                  <TextInput name="grade" defaultValue={s.grade ?? ""} placeholder="Complete" className="w-40" />
                </label>
                <Button type="submit" variant="secondary">
                  {s.gradedAt ? "Update grade" : "Release grade"}
                </Button>
              </Form>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
