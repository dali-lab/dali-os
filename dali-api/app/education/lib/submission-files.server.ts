import { prisma } from "~/lib/db.server";
import { isOfferingManager } from "~/lib/offering-manager.server";
import { isUploadKeyIssuedTo, submissionAssignmentIdForKey } from "~/lib/upload-keys";
import { offeringIdForAssignment } from "./assignments.server";

export async function canReadSubmissionFile(userId: string, key: string): Promise<boolean> {
  const assignmentId = submissionAssignmentIdForKey(key);
  if (!assignmentId) return false;
  if (isUploadKeyIssuedTo(key, userId, `education/submissions/${assignmentId}`)) return true;
  const offeringId = await offeringIdForAssignment(assignmentId);
  if (!offeringId) return false;
  if (await isOfferingManager(userId, offeringId)) return true;
  const own = await prisma.educationSubmission.findUnique({
    where: { assignmentId_studentId: { assignmentId, studentId: userId } },
    select: { files: true },
  });
  const files = Array.isArray(own?.files) ? own.files : [];
  return files.some((f) => (f as { key?: unknown } | null)?.key === key);
}

export async function canUploadSubmissionFile(userId: string, assignmentId: string): Promise<boolean> {
  const offeringId = await offeringIdForAssignment(assignmentId);
  if (!offeringId) return false;
  const enrolled = await prisma.educationApplication.findFirst({
    where: { applicantUserId: userId, offeringId, status: "Approved" },
    select: { id: true },
  });
  return enrolled !== null;
}
