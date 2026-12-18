import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  redirectToPortalUnlessLabMember: vi.fn().mockResolvedValue(null),
  isLabMemberSession: vi.fn().mockResolvedValue(true),
}));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/partners/lib/referrals.server", () => ({
  hasPassedReferralQuiz: vi.fn(),
  recordReferralQuizPass: vi.fn(),
  createPartnerReferral: vi.fn(),
}));

import { requireAuth } from "~/lib/auth";
import { hasPassedReferralQuiz } from "~/partners/lib/referrals.server";
import { loader as referLoader } from "~/partners/routes/refer";
import { loader as referNewLoader } from "~/partners/routes/refer.new";
import { loader as referDoneLoader } from "~/partners/routes/refer.done";

const LOADERS = [
  ["/refer", referLoader],
  ["/refer/new", referNewLoader],
  ["/refer/done", referDoneLoader],
] as const;

function call(path: string, loader: (args: any) => unknown) {
  return loader({ request: new Request(`http://localhost${path}?tier=Cold`), params: {}, context: {} });
}

beforeEach(() => {
  vi.clearAllMocks();
  (requireAuth as any).mockResolvedValue({ ok: true, user: { sub: "u1" }, sessionId: "s1" });
  (hasPassedReferralQuiz as any).mockResolvedValue(true);
});

describe("refer page loaders", () => {
  it.each(LOADERS)("%s loads for a signed-in member", async (path, loader) => {
    await expect(call(path, loader)).resolves.toBeDefined();
  });
});
