import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isLabMemberOrAlum: vi.fn() }));
vi.mock("~/lib/s3.server", () => ({ isS3Configured: vi.fn(() => true) }));
vi.mock("~/components/slides/google-slides.server", () => {
  class SlideImportError extends Error {}
  return { importSlidesFromLink: vi.fn(), SlideImportError };
});

import { requireAuth } from "~/lib/auth";
import { isLabMemberOrAlum } from "~/lib/roles";
import { isS3Configured } from "~/lib/s3.server";
import { _resetForTests } from "~/lib/rate-limit";
import { importSlidesFromLink, SlideImportError } from "~/components/slides/google-slides.server";
import { action } from "~/routes/api.slides.import-link";

const LINK = "https://docs.google.com/presentation/d/abcdefghijklmnopqrstuvwxyz/edit";

const post = (body: unknown) =>
  action({
    request: new Request("http://localhost/api/slides/import-link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  _resetForTests();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", email: "u@x.com", type: "user" } } as never);
  vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
  vi.mocked(isS3Configured).mockReturnValue(true);
});

describe("POST /api/slides/import-link", () => {
  it("returns the copied slides", async () => {
    const result = { images: [{ src: "/api/upload/raw?key=uploads%2Fa.png", alt: "Intro" }], failed: 0, truncated: false };
    vi.mocked(importSlidesFromLink).mockResolvedValue(result);
    const res = await post({ url: ` ${LINK} ` });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(result);
    expect(importSlidesFromLink).toHaveBeenCalledWith(LINK);
  });

  it("requires a signed-in lab member or alum", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    expect((await post({ url: LINK })).status).toBe(401);
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(false);
    expect((await post({ url: LINK })).status).toBe(403);
    expect(importSlidesFromLink).not.toHaveBeenCalled();
  });

  it("rejects a missing or oversized link", async () => {
    for (const body of [{}, { url: "" }, { url: 5 }, { url: `https://x.com/${"a".repeat(2001)}` }, "not json"]) {
      expect((await post(body)).status).toBe(400);
    }
    expect(importSlidesFromLink).not.toHaveBeenCalled();
  });

  it("says so when file storage isn't set up", async () => {
    vi.mocked(isS3Configured).mockReturnValue(false);
    const res = await post({ url: LINK });
    expect(res.status).toBe(503);
    expect(importSlidesFromLink).not.toHaveBeenCalled();
  });

  it("passes on an import problem the person can fix, and hides others", async () => {
    vi.mocked(importSlidesFromLink).mockRejectedValueOnce(new SlideImportError("Share the deck first."));
    const fixable = await post({ url: LINK });
    expect(fixable.status).toBe(400);
    expect(await fixable.json()).toEqual({ error: "Share the deck first." });

    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(importSlidesFromLink).mockRejectedValueOnce(new Error("socket hang up"));
    const broken = await post({ url: LINK });
    expect(broken.status).toBe(500);
    expect((await broken.json()).error).not.toContain("socket");
  });

  it("limits how often one person can import", async () => {
    vi.mocked(importSlidesFromLink).mockResolvedValue({ images: [], failed: 0, truncated: false });
    const statuses = [];
    for (let i = 0; i < 7; i++) statuses.push((await post({ url: LINK })).status);
    expect(statuses.slice(0, 6).every((s) => s === 200)).toBe(true);
    expect(statuses[6]).toBe(429);
  });
});
