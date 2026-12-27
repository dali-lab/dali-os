import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/auth")>()),
  requireAuth: vi.fn(),
}));
vi.mock("~/members/lib/profile-update.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/members/lib/profile-update.server")>()),
  updateProfileFields: vi.fn(),
}));

import { requireAuth } from "~/lib/auth";
import { ProfileValidationError, updateProfileFields } from "~/members/lib/profile-update.server";
import { action } from "~/routes/portal.settings";

const base = { firstName: "Ada", lastName: "Lovelace", timeZone: "America/Chicago" };
const save = (fields: Record<string, string>) =>
  action({
    request: new Request("http://localhost/portal/settings", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ ...base, ...fields }).toString(),
    }),
    params: {},
    context: {},
  } as never);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(updateProfileFields).mockResolvedValue(undefined as never);
});

describe("portal settings profile save", () => {
  it("saves and reports success", async () => {
    expect(await save({})).toEqual({ ok: true });
    expect(updateProfileFields).toHaveBeenCalledWith(
      "u1",
      expect.objectContaining({ timeZone: "America/Chicago" }),
      expect.anything(),
    );
  });

  it("returns a field error instead of crashing on a validation failure", async () => {
    vi.mocked(updateProfileFields).mockRejectedValue(new ProfileValidationError("phoneNumber", "bad"));
    const out = (await save({ phoneNumber: "12" })) as { error: string; field: string };
    expect(out.field).toBe("phoneNumber");
    expect(out.error).toMatch(/phone/i);
  });

  it("refuses an unknown time zone instead of clearing the stored one", async () => {
    const out = (await save({ timeZone: "Mars/Olympus" })) as { field: string };
    expect(out.field).toBe("timeZone");
    expect(updateProfileFields).not.toHaveBeenCalled();
  });

  it("clears the zone when none is picked", async () => {
    await save({ timeZone: "" });
    expect(updateProfileFields).toHaveBeenCalledWith("u1", expect.objectContaining({ timeZone: "" }), expect.anything());
  });

  it("rethrows unexpected errors", async () => {
    vi.mocked(updateProfileFields).mockRejectedValue(new Error("db down"));
    await expect(save({})).rejects.toThrow("db down");
  });
});
