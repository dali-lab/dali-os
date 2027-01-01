import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  unauthorized: vi.fn(() => new Response(null, { status: 401 })),
  forbidden: vi.fn(() => new Response(null, { status: 403 })),
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn(() => new Response(null, { status: 302, headers: { Location: "/login" } })) }));
vi.mock("~/lib/events/emit.server", () => ({ memberActor: (userId: string) => ({ kind: "member", userId }) }));
vi.mock("~/drive/lib/drive-roots.server", () => ({ ensureHiringFolder: vi.fn() }));
vi.mock("~/forms/lib/form-publish.server", () => ({ setFormPublished: vi.fn() }));
vi.mock("~/projects/lib/form-slots", () => ({ listSelectableForms: vi.fn() }));
vi.mock("~/members/lib/onboarding-form.server", () => ({
  getOnboardingFormBinding: vi.fn(),
  setOnboardingFormBinding: vi.fn(),
  clearOnboardingFormBinding: vi.fn(),
}));
vi.mock("~/forms/components/FormBindingRow", () => ({ FormBindingRow: () => null }));
vi.mock("~/components/drive/DriveReceivers", () => ({ DriveReceivers: () => null }));

import { forbidden, requireAuth, unauthorized } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore } from "~/lib/roles";
import { ensureHiringFolder } from "~/drive/lib/drive-roots.server";
import { setFormPublished } from "~/forms/lib/form-publish.server";
import { bindableForm } from "~/forms/lib/__tests__/bindable-form-fixture";
import { listSelectableForms } from "~/projects/lib/form-slots";
import {
  clearOnboardingFormBinding,
  getOnboardingFormBinding,
  setOnboardingFormBinding,
} from "~/members/lib/onboarding-form.server";
import { action, loader } from "../hiring.settings";

const run = () => loader({ request: new Request("http://x/hiring/settings") } as never);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(unauthorized).mockReturnValue(new Response(null, { status: 401 }));
  vi.mocked(forbidden).mockReturnValue(new Response(null, { status: 403 }));
  vi.mocked(redirectToLogin).mockReturnValue(new Response(null, { status: 302, headers: { Location: "/login" } }));
  vi.mocked(ensureHiringFolder).mockResolvedValue("hiring-folder");
});

describe("hiring settings access", () => {
  it("loads the Hiring folder in Core, making it when missing", async () => {
    expect(await run()).toMatchObject({ hiringFolderId: "hiring-folder" });
    expect(ensureHiringFolder).toHaveBeenCalledWith("u1");
  });

  it("sends non-Core members home without making the folder", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect(((await run()) as Response).headers.get("Location")).toBe("/");
    expect(ensureHiringFolder).not.toHaveBeenCalled();
  });

  it("asks a signed-out visitor to sign in", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    expect(((await run()) as Response).headers.get("Location")).toBe("/login");
    const res = (await action({ request: new Request("http://x/hiring/settings", { method: "POST" }) } as never)) as Response;
    expect(res.status).toBe(401);
  });
});

describe("new member profile form", () => {
  const BOUND = {
    formId: "f-profile",
    formName: "Welcome",
    published: true,
    publicToken: "tok",
    hasVersion: true,
  };

  function post(fields: Record<string, string>) {
    return action({
      request: new Request("http://localhost/hiring/settings", {
        method: "POST",
        body: new URLSearchParams(fields),
        headers: { "content-type": "application/x-www-form-urlencoded" },
      }),
      params: {},
      context: {},
    } as any) as Promise<Response>;
  }

  it("loads the bound form and the forms to choose from", async () => {
    vi.mocked(getOnboardingFormBinding).mockResolvedValue(BOUND);
    vi.mocked(listSelectableForms).mockResolvedValue([bindableForm({ id: "f-profile", name: "Welcome" })]);
    const data = (await run()) as any;
    expect(data.profileForm).toEqual(BOUND);
    expect(data.selectableForms).toEqual([bindableForm({ id: "f-profile", name: "Welcome" })]);
  });

  it("binds a form through the owner", async () => {
    vi.mocked(setOnboardingFormBinding).mockResolvedValue({ ok: true });
    const res = await post({ intent: "bind-profile-form", formId: "f-profile" });
    expect(res.status).toBe(200);
    expect(setOnboardingFormBinding).toHaveBeenCalledWith("f-profile", "u1", expect.any(Request), undefined, { allowMove: false });
  });

  it("passes the move acknowledgement and answers a form used elsewhere with a 409", async () => {
    vi.mocked(setOnboardingFormBinding).mockResolvedValue({ ok: false, error: "Used elsewhere", needsMove: true });
    const res = await post({ intent: "bind-profile-form", formId: "f-profile" });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Used elsewhere", needsMove: true });
    vi.mocked(setOnboardingFormBinding).mockResolvedValue({ ok: true });
    await post({ intent: "bind-profile-form", formId: "f-profile", allowMove: "1" });
    expect(setOnboardingFormBinding).toHaveBeenLastCalledWith("f-profile", "u1", expect.any(Request), undefined, { allowMove: true });
  });

  it("requires a form to bind", async () => {
    const res = await post({ intent: "bind-profile-form", formId: "" });
    expect(res.status).toBe(400);
    expect(setOnboardingFormBinding).not.toHaveBeenCalled();
  });

  it("passes on a missing form", async () => {
    vi.mocked(setOnboardingFormBinding).mockResolvedValue({ ok: false, error: "That form no longer exists." });
    const res = await post({ intent: "bind-profile-form", formId: "gone" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "That form no longer exists.", needsMove: false });
  });

  it("clears the binding through the owner", async () => {
    const res = await post({ intent: "clear-profile-form" });
    expect(res.status).toBe(200);
    expect(clearOnboardingFormBinding).toHaveBeenCalledWith("u1", expect.any(Request));
  });

  it("opens and closes the bound form", async () => {
    vi.mocked(getOnboardingFormBinding).mockResolvedValue(BOUND);
    vi.mocked(setFormPublished).mockResolvedValue({ ok: true });
    const res = await post({ intent: "set-form-published", published: "0" });
    expect(res.status).toBe(200);
    expect(setFormPublished).toHaveBeenCalledWith("f-profile", false, {
      clearWindow: true,
      actor: { kind: "member", userId: "u1" },
      request: expect.any(Request),
    });
  });

  it("rejects an unknown intent", async () => {
    expect((await post({ intent: "purge" })).status).toBe(400);
  });

  it("won't publish with nothing bound", async () => {
    const res = await post({ intent: "set-form-published", published: "1" });
    expect(res.status).toBe(400);
    expect(setFormPublished).not.toHaveBeenCalled();
  });

  it.each(["bind-profile-form", "clear-profile-form", "set-form-published"])(
    "403s %s for non-core users",
    async (intent) => {
      vi.mocked(isCore).mockResolvedValue(false);
      const res = await post({ intent, formId: "f-profile", published: "1" });
      expect(res.status).toBe(403);
      expect(setOnboardingFormBinding).not.toHaveBeenCalled();
      expect(clearOnboardingFormBinding).not.toHaveBeenCalled();
      expect(setFormPublished).not.toHaveBeenCalled();
    },
  );
});
