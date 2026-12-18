import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/api-key-auth.server", () => ({ authenticateApiKey: vi.fn() }));
vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/api-key-usage.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/api-key-usage.server")>()),
  recordApiKeyUsage: vi.fn(),
}));

import { authenticateApiKey } from "~/lib/api-key-auth.server";
import { recordApiKeyUsage } from "~/lib/api-key-usage.server";
import { apiError } from "~/lib/api-v1.server";
import { requirePublicKey } from "~/public-api/lib/public-auth.server";

const auth = authenticateApiKey as unknown as ReturnType<typeof vi.fn>;
const record = recordApiKeyUsage as unknown as ReturnType<typeof vi.fn>;
const request = new Request("https://dali-os.test/api/v1/public/projects", { headers: { Authorization: "Bearer dali_sak_x" } });

beforeEach(() => {
  vi.resetAllMocks();
  record.mockResolvedValue(undefined);
});

describe("requirePublicKey", () => {
  it("lets a public_site key through", async () => {
    auth.mockResolvedValue({ ok: true });
    expect(await requirePublicKey(request)).toBeNull();
    expect(auth).toHaveBeenCalledWith(request, { surface: "public" });
  });

  it("counts the request against the key and route", async () => {
    auth.mockResolvedValue({ ok: true, keyId: "key_site" });
    await requirePublicKey(new Request("https://dali-os.test/api/v1/public/blogs/b1"));
    expect(record).toHaveBeenCalledWith("key_site", "blogs/:id");
  });

  it("still lets the request through when counting fails", async () => {
    auth.mockResolvedValue({ ok: true, keyId: "key_site" });
    record.mockRejectedValue(new Error("db down"));
    expect(await requirePublicKey(request)).toBeNull();
  });

  it("counts nothing for a rejected key", async () => {
    auth.mockResolvedValue({ ok: false, response: apiError(401, "nope") });
    await requirePublicKey(request);
    expect(record).not.toHaveBeenCalled();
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
