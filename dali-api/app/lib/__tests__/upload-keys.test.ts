import { describe, expect, it } from "vitest";
import {
  hasUnsafeKeyChars,
  isFileStoreKey,
  isUploadKeyIssuedTo,
  isUploadKeyIssuedToSomeoneElse,
  mintUploadKey,
  splitRequestedKey,
  uploadedFileName,
  uploadKeyOwnerTag,
  uploadPurposeFor,
  submissionAssignmentIdForKey,
} from "../upload-keys";

const UUID = "0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11";
const CLIENT_UUID = "11111111-2222-4333-8444-555555555555";

describe("splitRequestedKey", () => {
  it("reads the directory and name with or without the uploads scope", () => {
    expect(splitRequestedKey(`drive-files/${CLIENT_UUID}-a.pdf`)).toEqual({ dir: "drive-files", name: `${CLIENT_UUID}-a.pdf` });
    expect(splitRequestedKey(`uploads/project-files/p1/x.pdf`)).toEqual({ dir: "project-files/p1", name: "x.pdf" });
  });

  it.each([
    "${filename}",
    "applications/q1/${filename}",
    "drive-files/a{b}.pdf",
    "drive-files/a\\b.pdf",
    "drive-files/a\u0000b.pdf",
    "drive-files/../resumes/u1/cv.pdf",
    "drive-files//a.pdf",
    "drive-files/./a.pdf",
    "a.pdf",
    "uploads/a.pdf",
  ])("refuses %j", (key) => {
    expect(splitRequestedKey(key)).toBeNull();
  });
});

describe("hasUnsafeKeyChars", () => {
  it("flags the characters S3 treats as a template", () => {
    expect(hasUnsafeKeyChars("uploads/${filename}")).toBe(true);
    expect(hasUnsafeKeyChars("uploads/doc-images/a b (1).png")).toBe(false);
  });
});

describe("mintUploadKey", () => {
  it("never keeps the uuid the client sent", () => {
    const key = mintUploadKey("drive-files", `${CLIENT_UUID}-Budget 2026.xlsx`, "user1", UUID);
    expect(key).toBe(`uploads/drive-files/${UUID}-u_user1_Budget_2026.xlsx`);
    expect(key).not.toContain(CLIENT_UUID);
  });

  it("keeps an extension-only name as an extension", () => {
    expect(mintUploadKey("project-images/p1", `${CLIENT_UUID}.png`, "user1", UUID)).toBe(
      `uploads/project-images/p1/${UUID}-u_user1.png`,
    );
    expect(mintUploadKey("feedback", `${CLIENT_UUID}.png`, null, UUID)).toBe(`uploads/feedback/${UUID}.png`);
  });

  it("mints the fixed shapes other features check when no owner is tagged", () => {
    expect(mintUploadKey("custom-emoji", `${CLIENT_UUID}-emoji.gif`, null, UUID)).toBe(
      `uploads/custom-emoji/${UUID}-emoji.gif`,
    );
    expect(mintUploadKey("gallery/user1", "", null, UUID)).toBe(`uploads/gallery/user1/${UUID}-file`);
  });

  it("makes a new key on every call", () => {
    const a = mintUploadKey("drive-files", "a.pdf", "user1");
    const b = mintUploadKey("drive-files", "a.pdf", "user1");
    expect(a).not.toBe(b);
  });
});

describe("isUploadKeyIssuedTo", () => {
  const key = mintUploadKey("drive-files", "a.pdf", "user1", UUID);

  it("accepts a key minted for this user in this directory", () => {
    expect(isUploadKeyIssuedTo(key, "user1", "drive-files")).toBe(true);
    expect(isUploadKeyIssuedTo(key, "user1", ["lab-files", "drive-files"])).toBe(true);
    expect(isUploadKeyIssuedTo(mintUploadKey("project-images/p1", ".png", "user1", UUID), "user1", "project-images/p1")).toBe(true);
  });

  it.each([
    ["another user's key", mintUploadKey("drive-files", "a.pdf", "user2", UUID)],
    ["a user whose id starts the same", mintUploadKey("drive-files", "a.pdf", "user1_x", UUID)],
    ["a key from another directory", mintUploadKey("doc-images", "a.pdf", "user1", UUID)],
    ["a key one level deeper", `uploads/drive-files/extra/${UUID}-u_user1_a.pdf`],
    ["an untagged key", `uploads/drive-files/${UUID}-a.pdf`],
    ["a reserved key", "uploads/resumes/user1/cv.pdf"],
    ["a traversal", `uploads/drive-files/../drive-files/${UUID}-u_user1_a.pdf`],
    ["a key outside uploads", `drive-files/${UUID}-u_user1_a.pdf`],
    ["a template key", "uploads/drive-files/${filename}"],
  ])("refuses %s", (_label, candidate) => {
    expect(isUploadKeyIssuedTo(candidate, "user1", "drive-files")).toBe(false);
  });

  it("keeps ids with punctuation apart", () => {
    const odd = mintUploadKey("drive-files", "a.pdf", "a_b", UUID);
    expect(isUploadKeyIssuedTo(odd, "a_b", "drive-files")).toBe(true);
    expect(isUploadKeyIssuedTo(odd, "a", "drive-files")).toBe(false);
    expect(isUploadKeyIssuedTo(odd, "a-b", "drive-files")).toBe(false);
  });
});

describe("owner tags on stored keys", () => {
  it("reads the tag, and treats untagged keys as nobody's", () => {
    const mine = mintUploadKey("applications/q1", "cv.pdf", "user1", UUID);
    expect(uploadKeyOwnerTag(mine)).toBe("user1");
    expect(isUploadKeyIssuedToSomeoneElse(mine, "user1")).toBe(false);
    expect(isUploadKeyIssuedToSomeoneElse(mine, "user2")).toBe(true);
    expect(isUploadKeyIssuedToSomeoneElse(mine, null)).toBe(true);
    const legacy = `uploads/applications/q1/${UUID}-cv.pdf`;
    expect(uploadKeyOwnerTag(legacy)).toBeNull();
    expect(isUploadKeyIssuedToSomeoneElse(legacy, "user2")).toBe(false);
    expect(isUploadKeyIssuedToSomeoneElse(legacy, null)).toBe(false);
  });
});

describe("uploadedFileName", () => {
  it("drops the uuid and the owner tag", () => {
    expect(uploadedFileName(`${UUID}-u_user1_cv.pdf`)).toBe("cv.pdf");
    expect(uploadedFileName(`${UUID}-u_user1.png`)).toBe(".png");
    expect(uploadedFileName(`${UUID}-cv.pdf`)).toBe("cv.pdf");
    expect(uploadedFileName("cv.pdf")).toBe("cv.pdf");
  });
});

describe("uploadPurposeFor", () => {
  it.each([
    "drive-files",
    "lab-files",
    "project-files/p1",
    "doc-images",
    "doc-images/thumbs",
    "whiteboard-images",
    "avatars/user1",
    "logos/org1",
    "feedback",
    "custom-emoji",
    "project-images/p1",
    "project-images/p1/media",
    "project-images/p1/thumbs",
    "education/submissions/a1",
    "offering/o1/materials",
    "offering-covers",
    "offering-photos",
    "certificate-templates",
    "email-attachments",
    "listserv",
    "banners",
    "gallery/user1",
    "gallery-originals/user1",
    "applications/q1",
  ])("knows %s", (dir) => {
    expect(uploadPurposeFor(dir)).not.toBeNull();
  });

  it.each([
    "resumes/user1",
    "payroll-imports",
    "drive-downloads",
    "expense-receipts/user1",
    "expense-statements",
    "opportunities/logos",
    "anything-else",
    "drive-files/nested",
    "",
  ])("has nothing for %j", (dir) => {
    expect(uploadPurposeFor(dir)).toBeNull();
  });

  it("limits project files to lab members, leaves Drive to its folder's edit check, and ties user folders to their owner", () => {
    expect(uploadPurposeFor("drive-files")).toMatchObject({ audience: "signedIn", owner: "tag" });
    expect(uploadPurposeFor("lab-files")).toMatchObject({ audience: "signedIn", owner: "tag" });
    expect(uploadPurposeFor("project-files/p1")).toMatchObject({ audience: "labMember", owner: "tag" });
    expect(uploadPurposeFor("avatars/user1")).toMatchObject({ owner: "dir", ownerId: "user1" });
    expect(uploadPurposeFor("gallery-originals/user1")).toMatchObject({ owner: "dir", ownerId: "user1" });
    expect(uploadPurposeFor("project-images/p1/thumbs")).toMatchObject({ owner: "derived", baseDir: "project-images/p1" });
  });

  it("limits submission uploads to students enrolled for that assignment", () => {
    expect(uploadPurposeFor("education/submissions/a1")).toEqual({ audience: "enrolledStudent", owner: "tag", assignmentId: "a1" });
  });

  it("never lets a page-capable type into the whiteboard folder", () => {
    const accept = uploadPurposeFor("whiteboard-images")!.accept!.split(",");
    expect(accept).not.toContain("text/html");
    expect(accept).not.toContain("application/xhtml+xml");
  });
});

describe("isFileStoreKey", () => {
  it.each([
    `uploads/drive-files/${UUID}-a.pdf`,
    `uploads/lab-files/${UUID}-a.pdf`,
    `uploads/project-files/p1/${UUID}-a.pdf`,
    `uploads/offering/o1/materials/${UUID}-a.pdf`,
    `uploads/certificate-templates/${UUID}-a.png`,
    `uploads/${UUID}/copy.pdf`,
  ])("owns %s", (key) => {
    expect(isFileStoreKey(key)).toBe(true);
  });

  it.each([
    "uploads/avatars/u1/a.png",
    "uploads/doc-images/a.png",
    "uploads/resumes/u1/cv.pdf",
    "uploads/drive-files/../avatars/u1/a.png",
    "recordings/r1/mic/0/0000.pcm",
    "uploads/a",
  ])("does not own %s", (key) => {
    expect(isFileStoreKey(key)).toBe(false);
  });
});

describe("submissionAssignmentIdForKey", () => {
  it.each([
    ["uploads/education/submissions/a1/f.pdf", "a1"],
    ["education/submissions/a1/f.pdf", "a1"],
    ["uploads//education/submissions/a1/f.pdf", "a1"],
    ["uploads/doc-images/../education/submissions/a1/f.pdf", "a1"],
    ["uploads/education/submissions/a1", "a1"],
    ["uploads/education/submissions//f.pdf", "f.pdf"],
  ])("finds the assignment in %s", (key, id) => {
    expect(submissionAssignmentIdForKey(key)).toBe(id);
  });

  it.each(["uploads/doc-images/a.png", "uploads/education/other/a1/f.pdf", "uploads/education/submissions"])(
    "has none for %s",
    (key) => {
      expect(submissionAssignmentIdForKey(key)).toBeNull();
    },
  );
});
