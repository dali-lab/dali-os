import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/s3.server", () => ({ getDownloadUrl: vi.fn() }));
vi.mock("~/education/lib/submission-files.server", () => ({ canReadSubmissionFile: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { getDownloadUrl } from "~/lib/s3.server";
import { canReadSubmissionFile } from "~/education/lib/submission-files.server";
import { loader } from "~/routes/api.upload.raw";

function call(key: string) {
  return loader({ request: new Request(`http://localhost/api/upload/raw?key=${encodeURIComponent(key)}`) });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as any);
  vi.mocked(getDownloadUrl).mockResolvedValue("https://signed.example/x");
});

describe("GET /api/upload/raw", () => {
  it("redirects an ordinary key to a signed URL", async () => {
    const res = await call("uploads/doc-images/a.png");
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("https://signed.example/x");
  });

  it("signs a link that stays the same for the hour and lets the browser reuse the redirect", async () => {
    const res = await call("uploads/doc-images/a.png");
    expect(getDownloadUrl).toHaveBeenCalledWith("uploads/doc-images/a.png", { cacheFor: 3600 });
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=3600");
  });

  it.each(["secrets/a.png", "uploads/resumes/u2/a.pdf"])(
    "does not cache the error for %s",
    async (key) => {
      expect((await call(key)).headers.get("Cache-Control")).toBeNull();
    },
  );

  it("rejects keys outside uploads/ with 400", async () => {
    expect((await call("secrets/a.png")).status).toBe(400);
  });

  it.each([
    "uploads/resumes/u2/a.pdf",
    "uploads/payroll-imports/x.csv",
    "uploads/drive-downloads/x.zip",
    "uploads/../uploads/resumes/u2/a.pdf",
    "uploads//resumes/u2/a.pdf",
  ])("returns 404 for the reserved key %s without signing", async (key) => {
    const res = await call(key);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
    expect(getDownloadUrl).not.toHaveBeenCalled();
  });

  it("requires a session", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as any);
    expect((await call("uploads/doc-images/a.png")).status).toBe(401);
  });

  it("signs a submission file only for someone allowed to read it", async () => {
    const key = "uploads/education/submissions/a1/f.pdf";
    vi.mocked(canReadSubmissionFile).mockResolvedValue(false);
    const denied = await call(key);
    expect(denied.status).toBe(404);
    expect(getDownloadUrl).not.toHaveBeenCalled();
    expect(canReadSubmissionFile).toHaveBeenCalledWith("u1", key);

    vi.mocked(canReadSubmissionFile).mockResolvedValue(true);
    const res = await call(key);
    expect(res.status).toBe(302);
  });

  it("checks a submission key reached through extra path segments", async () => {
    vi.mocked(canReadSubmissionFile).mockResolvedValue(false);
    expect((await call("uploads/doc-images/../education/submissions/a1/f.pdf")).status).toBe(404);
    expect(getDownloadUrl).not.toHaveBeenCalled();
  });

  it("leaves other keys to the session check", async () => {
    await call("uploads/doc-images/a.png");
    expect(canReadSubmissionFile).not.toHaveBeenCalled();
  });
});
