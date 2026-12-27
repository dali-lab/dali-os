import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/offering-manager.server", () => ({ isOfferingManager: vi.fn() }));
vi.mock("../assignments.server", () => ({ offeringIdForAssignment: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isOfferingManager } from "~/lib/offering-manager.server";
import { mintUploadKey } from "~/lib/upload-keys";
import { offeringIdForAssignment } from "../assignments.server";
import { canReadSubmissionFile, canUploadSubmissionFile } from "../submission-files.server";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const DIR = "education/submissions/a1";
const studentKey = mintUploadKey(DIR, "essay.pdf", "student-1");

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(offeringIdForAssignment).mockResolvedValue("off-1");
  vi.mocked(isOfferingManager).mockResolvedValue(false);
  db.educationSubmission.findUnique.mockResolvedValue(null);
});

describe("canReadSubmissionFile", () => {
  it("lets the student who uploaded the file read it without a lookup", async () => {
    expect(await canReadSubmissionFile("student-1", studentKey)).toBe(true);
    expect(offeringIdForAssignment).not.toHaveBeenCalled();
  });

  it("lets the offering's instructors and Core read a student's file", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    expect(await canReadSubmissionFile("instr-1", studentKey)).toBe(true);
    expect(isOfferingManager).toHaveBeenCalledWith("instr-1", "off-1");
  });

  it("refuses a classmate", async () => {
    db.educationSubmission.findUnique.mockResolvedValue({ files: [{ key: "uploads/education/submissions/a1/other.pdf" }] });
    expect(await canReadSubmissionFile("student-2", studentKey)).toBe(false);
  });

  it("lets a student read an untagged file on their own submission", async () => {
    const legacy = "uploads/education/submissions/a1/old-essay.pdf";
    db.educationSubmission.findUnique.mockResolvedValue({ files: [{ key: legacy, name: "old-essay.pdf" }] });
    expect(await canReadSubmissionFile("student-1", legacy)).toBe(true);
    expect(db.educationSubmission.findUnique.mock.calls[0][0].where).toEqual({
      assignmentId_studentId: { assignmentId: "a1", studentId: "student-1" },
    });
  });

  it("refuses a file under an unknown assignment or outside the submission folder", async () => {
    vi.mocked(offeringIdForAssignment).mockResolvedValue(null);
    expect(await canReadSubmissionFile("student-2", "uploads/education/submissions/zz/f.pdf")).toBe(false);
    expect(await canReadSubmissionFile("student-1", "uploads/doc-images/a.png")).toBe(false);
  });
});

describe("canUploadSubmissionFile", () => {
  it("allows a student with an Approved application in the assignment's offering", async () => {
    db.educationApplication.findFirst.mockResolvedValue({ id: "app-1" });
    expect(await canUploadSubmissionFile("student-1", "a1")).toBe(true);
    expect(db.educationApplication.findFirst.mock.calls[0][0].where).toEqual({
      applicantUserId: "student-1",
      offeringId: "off-1",
      status: "Approved",
    });
  });

  it("refuses someone not enrolled, or an unknown assignment", async () => {
    db.educationApplication.findFirst.mockResolvedValue(null);
    expect(await canUploadSubmissionFile("student-2", "a1")).toBe(false);
    vi.mocked(offeringIdForAssignment).mockResolvedValue(null);
    expect(await canUploadSubmissionFile("student-1", "zz")).toBe(false);
  });
});
