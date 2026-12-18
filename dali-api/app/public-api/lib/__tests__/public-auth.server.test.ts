import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/api-key-auth.server", () => ({ authenticateApiKey: vi.fn() }));

import { authenticateApiKey } from "~/lib/api-key-auth.server";
import { apiError } from "~/lib/api-v1.server";
import { requirePublicKey } from "~/public-api/lib/public-auth.server";

const auth = authenticateApiKey as unknown as ReturnType<typeof vi.fn>;
const request = new Request("https://dali-os.test/api/v1/public/projects", { headers: { Authorization: "Bearer dali_sak_x" } });

beforeEach(() => vi.resetAllMocks());

describe("requirePublicKey", () => {
  it("lets a public_site key through", async () => {
    auth.mockResolvedValue({ ok: true });
    expect(await requirePublicKey(request)).toBeNull();
    expect(auth).toHaveBeenCalledWith(request, { surface: "public" });
  });

  it("returns the 401 the key check produced, so every other key fails closed", async () => {
    auth.mockResolvedValue({ ok: false, response: apiError(401, "This API key is not valid here.") });
    const denied = await requirePublicKey(request);
    expect(denied?.status).toBe(401);
    expect(await denied?.json()).toEqual({ error: { code: "unauthorized", message: "This API key is not valid here." } });
  });

  it("no longer reads SHOWCASE_API_SECRET or the x-showcase-secret header", async () => {
    process.env.SHOWCASE_API_SECRET = "legacy";
    auth.mockResolvedValue({ ok: false, response: apiError(401, "nope") });
    const legacy = new Request("https://dali-os.test/api/v1/public/projects", { headers: { "x-showcase-secret": "legacy" } });
    expect((await requirePublicKey(legacy))?.status).toBe(401);
    delete process.env.SHOWCASE_API_SECRET;
  });
});
