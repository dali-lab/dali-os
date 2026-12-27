import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/cors", () => ({
  handlePreflight: () => null,
  withCors: (_req: Request, res: Response) => res,
}));
vi.mock("~/hiring/lib/applicant-interview.server", () => ({ findApplicantScheduledInterview: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { findApplicantScheduledInterview } from "~/hiring/lib/applicant-interview.server";
import { loader } from "~/hiring/routes/api.my-interview";

const get = () =>
  loader({ request: new Request("http://localhost/api/hiring/my-interview"), params: {}, context: {} } as any);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as any);
});

describe("GET /api/hiring/my-interview", () => {
  it("returns the auth failure untouched", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response("no", { status: 401 }) } as any);

    expect((await get()).status).toBe(401);
    expect(findApplicantScheduledInterview).not.toHaveBeenCalled();
  });

  it("returns the caller's applicant view", async () => {
    vi.mocked(findApplicantScheduledInterview).mockResolvedValue({ id: "iv1", mode: "online" } as any);

    const res = await get();

    expect(findApplicantScheduledInterview).toHaveBeenCalledWith("u1");
    expect(await res.json()).toEqual({ id: "iv1", mode: "online" });
  });

  it("returns null when there's no scheduled interview", async () => {
    vi.mocked(findApplicantScheduledInterview).mockResolvedValue(null);

    expect(await (await get()).json()).toBeNull();
  });
});
