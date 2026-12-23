import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn(() => new Response(null, { status: 302, headers: { Location: "/login" } })) }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/components/ClusterHub", () => ({ ClusterHub: () => null }));

import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { CORE_SETTINGS_CLUSTER } from "~/core/coreNav";
import { loader } from "../core.settings";

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
});

describe("Core settings", () => {
  const load = () => loader({ request: new Request("http://os.test/core/settings") } as never) as Promise<Response | { ok: true }>;

  it("is for Core only", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect(((await load()) as Response).headers.get("Location")).toBe("/");
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await load()).toEqual({ ok: true });
  });

  it("links the setup pages Core settings replaced in the nav", () => {
    expect(CORE_SETTINGS_CLUSTER.sections.map((s) => s.to)).toEqual([
      "/core/access",
      "/core/drive-folders",
      "/core/communications/email",
      "/core/slack",
    ]);
  });

  it("shows the Slack page only once Slack previews are on", () => {
    expect(CORE_SETTINGS_CLUSTER.sections.find((s) => s.key === "slack")?.flag).toBe("slack-link-previews");
  });
});
