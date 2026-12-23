import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: vi.fn(() => Response.json({ error: "Forbidden" }, { status: 403 })),
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { loader } from "../routes/api.ems.extension-zip";

const download = () => loader({ request: new Request("http://localhost/api/ems/extension.zip") });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(isCore).mockResolvedValue(true);
});

describe("GET /api/ems/extension.zip", () => {
  it("returns 401 when signed out", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) } as never);
    expect((await download()).status).toBe(401);
  });

  it("returns 403 for members who aren't Core", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect((await download()).status).toBe(403);
    expect(isCore).toHaveBeenCalledWith("u1", expect.any(Request));
  });

  it("sends Core the zip as a download", async () => {
    const res = await download();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/zip");
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="dali-ems-extension.zip"');
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 2)]).toEqual([0x50, 0x4b]);
  });
});
