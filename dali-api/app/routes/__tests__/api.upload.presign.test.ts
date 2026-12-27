import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
}));
// Factory mock: the real roles module reaches ~/lib/db.
vi.mock("~/lib/roles", () => ({ isLabMember: vi.fn() }));
vi.mock("~/education/lib/submission-files.server", () => ({ canUploadSubmissionFile: vi.fn() }));
vi.mock("~/lib/s3.server", () => ({
  getUploadPost: vi.fn(),
  getDownloadUrl: vi.fn(),
  // Configured by default; the "not configured" case sets it false per-test.
  isS3Configured: vi.fn(() => true),
}));

import { requireAuth } from "~/lib/auth";
import { getUploadPost, isS3Configured } from "~/lib/s3.server";
import { isLabMember } from "~/lib/roles";
import { canUploadSubmissionFile } from "~/education/lib/submission-files.server";
import { _resetForTests } from "~/lib/rate-limit";
import { MAX_FILE_STORE_BYTES, MAX_FORM_UPLOAD_BYTES, MAX_UPLOAD_BYTES } from "~/lib/file-validation";
import { action } from "~/routes/api.upload.presign";

const USER_ID = "user-1";
const TAG = "u_user-002d1";
const MINTED = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const minted = (dir: string, rest: string) =>
  expect.stringMatching(new RegExp(`^uploads/${dir}/${MINTED}${rest.replace(/[.\\]/g, "\\$&")}$`));
const lastSignedKey = () => vi.mocked(getUploadPost).mock.calls.at(-1)![0];
const OTHER_USER_ID = "user-2";

function makeRequest(body: unknown = { key: "doc-images/foo.png", contentType: "image/png" }) {
  return new Request("http://localhost/api/upload/presign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const PRESIGNED_POST = {
  url: "https://s3.example/bucket",
  fields: {
    "Content-Type": "image/png",
    bucket: "bucket",
    key: "uploads/foo.png",
    Policy: "base64-policy",
    "X-Amz-Signature": "sig",
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  _resetForTests();
  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: USER_ID, email: "u@x.com", type: "user" },
  } as any);
  vi.mocked(getUploadPost).mockResolvedValue(PRESIGNED_POST as any);
  vi.mocked(isLabMember).mockResolvedValue(true);
});

describe("POST /api/upload/presign response shape", () => {
  it("says storage is unconfigured rather than failing opaquely", async () => {
    // Without this the AWS SDK throws on a missing bucket and every caller
    // reports "Failed to generate upload URL", which reads as a broken
    // feature rather than a missing credential.
    vi.mocked(isS3Configured).mockReturnValueOnce(false);
    const res = await action({ request: makeRequest() } as any);
    expect(res.status).toBe(503);
    expect((await res.json()).error).toMatch(/not configured/i);
    expect(getUploadPost).not.toHaveBeenCalled();
  });

  it("returns url, fields, and the key the server built", async () => {
    const res = await action({ request: makeRequest() } as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      url: PRESIGNED_POST.url,
      fields: PRESIGNED_POST.fields,
      key: minted("doc-images", `-${TAG}_foo.png`),
    });
    expect(lastSignedKey()).toBe(body.key);
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      ok: false,
      response: new Response(null, { status: 401 }),
    } as any);
    const res = await action({ request: makeRequest() } as any);
    expect(res.status).toBe(401);
    expect(getUploadPost).not.toHaveBeenCalled();
  });

  it("returns 400 when key is missing", async () => {
    const res = await action({
      request: makeRequest({ contentType: "image/png" }),
    } as any);
    expect(res.status).toBe(400);
    expect(getUploadPost).not.toHaveBeenCalled();
  });

  it("returns 400 when contentType is on the global denylist", async () => {
    const res = await action({
      request: makeRequest({ key: "doc-images/foo.bin", contentType: "application/x-msdownload" }),
    } as any);
    expect(res.status).toBe(400);
    expect(getUploadPost).not.toHaveBeenCalled();
  });

  it("returns 400 when key extension is on the global denylist", async () => {
    const res = await action({
      request: makeRequest({ key: "doc-images/foo.exe", contentType: "application/octet-stream" }),
    } as any);
    expect(res.status).toBe(400);
    expect(getUploadPost).not.toHaveBeenCalled();
  });

  it("denylist fires even when accept would permit it", async () => {
    const res = await action({
      request: makeRequest({
        key: "applications/q/abc-foo.exe",
        contentType: "application/octet-stream",
        accept: ".exe",
      }),
    } as any);
    expect(res.status).toBe(400);
    expect(getUploadPost).not.toHaveBeenCalled();
  });

  it("returns 400 when contentType is missing", async () => {
    const res = await action({
      request: makeRequest({ key: "doc-images/foo.png" }),
    } as any);
    expect(res.status).toBe(400);
    expect(getUploadPost).not.toHaveBeenCalled();
  });

  it("accepts .f3z by extension when accept lists it", async () => {
    const res = await action({
      request: makeRequest({
        key: "applications/q/abc-design.f3z",
        contentType: "application/octet-stream",
        accept: ".f3z, .f3d",
      }),
    } as any);
    expect(res.status).toBe(200);
    expect(getUploadPost).toHaveBeenCalled();
  });

  it("accepts a PDF when accept is application/pdf", async () => {
    const res = await action({
      request: makeRequest({
        key: "applications/q/abc-resume.pdf",
        contentType: "application/pdf",
        accept: "application/pdf",
      }),
    } as any);
    expect(res.status).toBe(200);
  });

  it("accepts a PNG when accept is image/*", async () => {
    const res = await action({
      request: makeRequest({
        key: "applications/q/abc-pic.png",
        contentType: "image/png",
        accept: "image/*",
      }),
    } as any);
    expect(res.status).toBe(200);
  });

  it("rejects a PNG when accept only allows .pdf", async () => {
    const res = await action({
      request: makeRequest({
        key: "applications/q/abc-pic.png",
        contentType: "image/png",
        accept: ".pdf",
      }),
    } as any);
    expect(res.status).toBe(400);
    expect(getUploadPost).not.toHaveBeenCalled();
  });

  it("falls through when no accept is provided, blocking only denylisted types", async () => {
    const res = await action({
      request: makeRequest({
        key: "applications/q/abc-data.f3d",
        contentType: "application/zip",
      }),
    } as any);
    expect(res.status).toBe(200);
  });

  it("returns 400 when accept is not a string", async () => {
    const res = await action({
      request: makeRequest({
        key: "doc-images/foo.png",
        contentType: "image/png",
        accept: 123,
      }),
    } as any);
    expect(res.status).toBe(400);
    expect(getUploadPost).not.toHaveBeenCalled();
  });

  it("returns 413 when contentLength exceeds the cap", async () => {
    const res = await action({
      request: makeRequest({
        key: "doc-images/foo.png",
        contentType: "image/png",
        contentLength: MAX_UPLOAD_BYTES + 1,
      }),
    } as any);
    expect(res.status).toBe(413);
    expect(getUploadPost).not.toHaveBeenCalled();
  });

  it("signs the 10 MB policy for keys outside the file store", async () => {
    const res = await action({
      request: makeRequest({ key: "avatars/user-1/me.png", contentType: "image/png", contentLength: 1024 }),
    } as any);
    expect(res.status).toBe(200);
    expect(getUploadPost).toHaveBeenCalledWith(minted("avatars/user-1", "-me.png"), "image/png", {
      maxBytes: MAX_UPLOAD_BYTES,
      expiresIn: 300,
    });
  });

  it.each(["project-files/proj1/uuid-deck.pdf", "drive-files/uuid-deck.pdf", "lab-files/uuid-deck.pdf"])(
    "accepts a 50 MB file under %s and signs the 100 MB policy",
    async (key) => {
      const res = await action({
        request: makeRequest({
          key,
          contentType: "application/pdf",
          contentLength: 50 * 1024 * 1024,
        }),
      } as any);
      expect(res.status).toBe(200);
      const dir = key.slice(0, key.lastIndexOf("/"));
      expect(getUploadPost).toHaveBeenCalledWith(minted(dir, `-${TAG}_uuid-deck.pdf`), "application/pdf", {
        maxBytes: MAX_FILE_STORE_BYTES,
        expiresIn: 900,
      });
    },
  );

  it("reads the tier off a key the client already scoped", async () => {
    const res = await action({
      request: makeRequest({
        key: "uploads/project-files/proj1/uuid-deck.pdf",
        contentType: "application/pdf",
        contentLength: 50 * 1024 * 1024,
      }),
    } as any);
    expect(res.status).toBe(200);
    expect(getUploadPost).toHaveBeenCalledWith(
      minted("project-files/proj1", `-${TAG}_uuid-deck.pdf`),
      "application/pdf",
      { maxBytes: MAX_FILE_STORE_BYTES, expiresIn: 900 },
    );
  });

  it("refuses a non-member (partner, applicant) under a project's files", async () => {
    vi.mocked(isLabMember).mockResolvedValue(false);
    const res = await action({
      request: makeRequest({ key: "project-files/proj1/uuid-deck.pdf", contentType: "application/pdf" }),
    } as any);
    expect(res.status).toBe(403);
    expect(getUploadPost).not.toHaveBeenCalled();
  });

  it.each(["drive-files/uuid-deck.pdf", "lab-files/uuid-deck.pdf"])(
    "lets a Drive editor who isn't a lab member (an instructor) upload under %s with the 10 MB policy",
    async (key) => {
      vi.mocked(isLabMember).mockResolvedValue(false);
      const res = await action({ request: makeRequest({ key, contentType: "application/pdf" }) } as any);
      expect(res.status).toBe(200);
      const dir = key.slice(0, key.lastIndexOf("/"));
      expect(getUploadPost).toHaveBeenCalledWith(minted(dir, `-${TAG}_uuid-deck.pdf`), "application/pdf", {
        maxBytes: MAX_UPLOAD_BYTES,
        expiresIn: 300,
      });
    },
  );

  it("returns 413 for a non-member's Drive upload past 10 MB", async () => {
    vi.mocked(isLabMember).mockResolvedValue(false);
    const res = await action({
      request: makeRequest({ key: "drive-files/uuid-deck.pdf", contentType: "application/pdf", contentLength: MAX_UPLOAD_BYTES + 1 }),
    } as any);
    expect(res.status).toBe(413);
  });

  it("gives an applicant (not a lab member) the 50 MB form-upload policy", async () => {
    vi.mocked(isLabMember).mockResolvedValue(false);
    const res = await action({
      request: makeRequest({
        key: "applications/portfolio/uuid-portfolio.pdf",
        contentType: "application/pdf",
        contentLength: 40 * 1024 * 1024,
      }),
    } as any);
    expect(res.status).toBe(200);
    expect(getUploadPost).toHaveBeenCalledWith(
      minted("applications/portfolio", `-${TAG}_uuid-portfolio.pdf`),
      "application/pdf",
      { maxBytes: MAX_FORM_UPLOAD_BYTES, expiresIn: 900 },
    );
    expect(isLabMember).not.toHaveBeenCalled();
  });

  it("returns 413 past 50 MB for a form upload", async () => {
    const res = await action({
      request: makeRequest({
        key: "applications/portfolio/uuid-portfolio.pdf",
        contentType: "application/pdf",
        contentLength: MAX_FORM_UPLOAD_BYTES + 1,
      }),
    } as any);
    expect(res.status).toBe(413);
    expect((await res.json()).error).toContain("50 MB");
    expect(getUploadPost).not.toHaveBeenCalled();
  });

  it("doesn't look up membership for an ordinary upload", async () => {
    await action({ request: makeRequest({ key: "avatars/user-1/me.png", contentType: "image/png" }) } as any);
    expect(isLabMember).not.toHaveBeenCalled();
  });

  it.each(["payroll-imports/x.csv", "uploads/payroll-imports/uuid-timesheet.csv", "resumes/x", "uploads/resumes/x"])(
    "refuses the server-minted prefix (%s)",
    async (key) => {
      const res = await action({
        request: makeRequest({ key, contentType: "text/csv", contentLength: 100 }),
      } as any);
      expect(res.status).toBe(400);
      expect(getUploadPost).not.toHaveBeenCalled();
    },
  );

  it("returns 413 past 100 MB even in the file store", async () => {
    const res = await action({
      request: makeRequest({
        key: "project-files/proj1/uuid-huge.zip",
        contentType: "application/zip",
        contentLength: MAX_FILE_STORE_BYTES + 1,
      }),
    } as any);
    expect(res.status).toBe(413);
    expect((await res.json()).error).toContain("100 MB");
    expect(getUploadPost).not.toHaveBeenCalled();
  });

  it("still returns 413 for an 11 MB avatar", async () => {
    const res = await action({
      request: makeRequest({
        key: "avatars/user-1/me.png",
        contentType: "image/png",
        contentLength: 11 * 1024 * 1024,
      }),
    } as any);
    expect(res.status).toBe(413);
    expect((await res.json()).error).toContain("10 MB");
  });

  it("returns 400 when contentLength is malformed", async () => {
    const res = await action({
      request: makeRequest({
        key: "doc-images/foo.png",
        contentType: "image/png",
        contentLength: "huge",
      }),
    } as any);
    expect(res.status).toBe(400);
    expect(getUploadPost).not.toHaveBeenCalled();
  });
});

describe("POST /api/upload/presign key binding", () => {
  const EXISTING = "0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11";

  it("never signs the key the client asked for, so an existing object can't be replaced", async () => {
    for (const key of [
      `doc-images/${EXISTING}-figure.png`,
      `uploads/doc-images/${EXISTING}-figure.png`,
      `banners/${EXISTING}-hero.png`,
      `uploads/project-images/p1/${EXISTING}.png`,
      `avatars/${USER_ID}/${EXISTING}.png`,
    ]) {
      const res = await action({ request: makeRequest({ key, contentType: "image/png" }) } as any);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.key).not.toContain(EXISTING);
      expect(lastSignedKey()).toBe(body.key);
    }
  });

  it("signs a different key each time for the same request", async () => {
    const keys = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const res = await action({ request: makeRequest() } as any);
      keys.add((await res.json()).key);
    }
    expect(keys.size).toBe(3);
  });

  it.each([
    "${filename}",
    "uploads/${filename}",
    "doc-images/${filename}",
    "applications/q1/${filename}",
    "doc-images/a{b}.png",
    "doc-images/../resumes/u1/cv.pdf",
    "doc-images//x.png",
  ])("refuses the template or traversal key %j", async (key) => {
    const res = await action({ request: makeRequest({ key, contentType: "text/csv" }) } as any);
    expect(res.status).toBe(400);
    expect(getUploadPost).not.toHaveBeenCalled();
  });

  it.each([
    "foo.png",
    "somewhere-new/x.png",
    "expense-receipts/user-1/x",
    "expense-statements/x.csv",
    "drive-downloads/x.zip",
    "drive-files/nested/x.pdf",
  ])("refuses %s, which no feature uploads to", async (key) => {
    const res = await action({ request: makeRequest({ key, contentType: "image/png" }) } as any);
    expect(res.status).toBe(400);
    expect(getUploadPost).not.toHaveBeenCalled();
  });

  it.each([`avatars/${OTHER_USER_ID}/x.png`, `gallery/${OTHER_USER_ID}/x.png`, `gallery-originals/${OTHER_USER_ID}/x.png`])(
    "refuses another person's folder (%s)",
    async (key) => {
      const res = await action({ request: makeRequest({ key, contentType: "image/png" }) } as any);
      expect(res.status).toBe(403);
      expect(getUploadPost).not.toHaveBeenCalled();
    },
  );

  it("mints the fixed names the emoji and feedback routes check", async () => {
    const emoji = await action({
      request: makeRequest({ key: `custom-emoji/${EXISTING}-emoji.png`, contentType: "image/png" }),
    } as any);
    expect((await emoji.json()).key).toEqual(minted("custom-emoji", "-emoji.png"));
    const shot = await action({
      request: makeRequest({ key: `feedback/${EXISTING}.png`, contentType: "image/png" }),
    } as any);
    expect((await shot.json()).key).toEqual(minted("feedback", ".png"));
  });

  it.each([
    ["whiteboard-images/x.html", "text/html"],
    ["whiteboard-images/x.xhtml", "application/xhtml+xml"],
    ["whiteboard-images/x.js", "text/javascript"],
    ["whiteboard-images/x.png", "application/octet-stream"],
    [`avatars/${USER_ID}/x.svg`, "image/svg+xml"],
    ["project-images/p1/x.html", "text/html"],
    ["banners/x.html", "text/html"],
  ])("refuses %s as %s whatever accept the client sends", async (key, contentType) => {
    const res = await action({ request: makeRequest({ key, contentType, accept: contentType }) } as any);
    expect(res.status).toBe(400);
    expect(getUploadPost).not.toHaveBeenCalled();
  });

  it("stores a small copy only under the name of an image issued to the caller", async () => {
    const image = await action({ request: makeRequest({ key: "doc-images/photo.png", contentType: "image/png" }) } as any);
    const { key } = await image.json();
    const thumbKey = key.replace("uploads/doc-images/", "uploads/doc-images/thumbs/");

    const thumb = await action({ request: makeRequest({ key: thumbKey, contentType: "image/webp" }) } as any);
    expect(thumb.status).toBe(200);
    expect((await thumb.json()).key).toBe(thumbKey);

    for (const foreign of [
      `doc-images/thumbs/${EXISTING}-figure.png`,
      thumbKey.replace(TAG, "u_user-002d2"),
      `project-images/p1/thumbs/${EXISTING}.png`,
    ]) {
      const res = await action({ request: makeRequest({ key: foreign, contentType: "image/webp" }) } as any);
      expect(res.status).toBe(400);
    }
    expect(getUploadPost).toHaveBeenCalledTimes(2);
  });
});

describe("POST /api/upload/presign rate limiting", () => {
  // 30: a full gallery batch of 10 photos is three uploads each.
  it("allows requests under the limit", async () => {
    for (let i = 0; i < 30; i++) {
      const res = await action({ request: makeRequest() } as any);
      expect(res.status).toBe(200);
    }
  });

  it("returns 429 with Retry-After once the limit is exceeded", async () => {
    for (let i = 0; i < 30; i++) {
      await action({ request: makeRequest() } as any);
    }
    const res = await action({ request: makeRequest() } as any);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBeTruthy();
  });

  it("scopes the rate limit per user", async () => {
    for (let i = 0; i < 30; i++) {
      await action({ request: makeRequest() } as any);
    }
    // First user is now rate-limited.
    const limited = await action({ request: makeRequest() } as any);
    expect(limited.status).toBe(429);

    // A different user should still be allowed through.
    vi.mocked(requireAuth).mockResolvedValueOnce({
      ok: true,
      user: { sub: OTHER_USER_ID, email: "o@x.com", type: "user" },
    } as any);
    const ok = await action({ request: makeRequest() } as any);
    expect(ok.status).toBe(200);
  });

  it("returns 401 without consuming rate-limit budget when unauthenticated", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      ok: false,
      response: new Response(null, { status: 401 }),
    } as any);
    for (let i = 0; i < 35; i++) {
      const res = await action({ request: makeRequest() } as any);
      expect(res.status).toBe(401);
    }
  });

  it("signs a submission upload only for a student enrolled for that assignment", async () => {
    const body = { key: "education/submissions/a1/essay.pdf", contentType: "application/pdf" };
    vi.mocked(canUploadSubmissionFile).mockResolvedValue(false);
    expect((await action({ request: makeRequest(body) } as any)).status).toBe(403);
    expect(getUploadPost).not.toHaveBeenCalled();
    expect(canUploadSubmissionFile).toHaveBeenCalledWith(USER_ID, "a1");

    vi.mocked(canUploadSubmissionFile).mockResolvedValue(true);
    const res = await action({ request: makeRequest(body) } as any);
    expect(res.status).toBe(200);
    expect(lastSignedKey()).toEqual(minted("education/submissions/a1", `-${TAG}_essay.pdf`));
  });
});
