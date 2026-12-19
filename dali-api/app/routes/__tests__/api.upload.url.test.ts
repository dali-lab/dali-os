import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/s3.server", () => ({ getDownloadUrl: vi.fn() }));
vi.mock("~/education/lib/submission-files.server", () => ({ canReadSubmissionFile: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { getDownloadUrl } from "~/lib/s3.server";
import { canReadSubmissionFile } from "~/education/lib/submission-files.server";
import { loader } from "~/routes/api.upload.url";

function call(key: string) {
  return loader({ request: new Request(`http://localhost/api/upload/url?key=${encodeURIComponent(key)}`) });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as any);
  vi.mocked(getDownloadUrl).mockResolvedValue("https://signed.example/x");
});

describe("GET /api/upload/url", () => {
  it("signs an ordinary key", async () => {
    const res = await call("uploads/avatars/me.png");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://signed.example/x" });
  });

  it.each(["uploads/resumes/u2/a.pdf", "resumes/u2/a.pdf", "/uploads/payroll-imports/x.csv", "uploads/../uploads/resumes/u2/a.pdf", "uploads//resumes/u2/a.pdf"])(
    "returns 404 for the reserved key %s without signing",
    async (key) => {
      const res = await call(key);
      expect(res.status).toBe(404);
      expect(getDownloadUrl).not.toHaveBeenCalled();
    },
  );

  it("signs a submission file only for someone allowed to read it", async () => {
    const key = "uploads/education/submissions/a1/f.pdf";
    vi.mocked(canReadSubmissionFile).mockResolvedValue(false);
    const denied = await call(key);
    expect(denied.status).toBe(404);
    expect(getDownloadUrl).not.toHaveBeenCalled();
    expect(canReadSubmissionFile).toHaveBeenCalledWith("u1", key);

    vi.mocked(canReadSubmissionFile).mockResolvedValue(true);
    const res = await call(key);
    expect(res.status).toBe(200);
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
