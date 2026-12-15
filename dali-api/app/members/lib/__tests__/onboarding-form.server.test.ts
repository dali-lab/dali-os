import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/forms/lib/form-binding.server", () => ({ withFormLock: vi.fn(async (_id: string, fn: () => unknown) => fn()), claimForm: vi.fn() }));
import { claimForm, withFormLock } from "~/forms/lib/form-binding.server";
import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import {
  clearOnboardingFormBinding,
  getOnboardingFormBinding,
  isOnboardingProfileForm,
  setOnboardingFormBinding,
} from "~/members/lib/onboarding-form.server";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

beforeEach(() => {
  vi.clearAllMocks();
  db.onboardingProfileFormBinding.findFirst.mockResolvedValue(null);
  (prisma as any).$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(prisma));
  db.onboardingProfileFormBinding.deleteMany.mockResolvedValue({ count: 1 });
});

describe("getOnboardingFormBinding", () => {
  it("is null with nothing bound", async () => {
    expect(await getOnboardingFormBinding()).toBeNull();
  });

  it("returns the bound form", async () => {
    db.onboardingProfileFormBinding.findFirst.mockResolvedValue({
      form: { id: "f1", name: "Welcome", published: true, publicToken: "tok", _count: { versions: 2 } },
    });
    expect(await getOnboardingFormBinding()).toEqual({
      formId: "f1",
      formName: "Welcome",
      published: true,
      publicToken: "tok",
      hasVersion: true,
    });
  });
});

describe("isOnboardingProfileForm", () => {
  it("is true only for the bound form", async () => {
    db.onboardingProfileFormBinding.findFirst.mockResolvedValueOnce({ id: "b1" });
    expect(await isOnboardingProfileForm("f1")).toBe(true);
    expect(db.onboardingProfileFormBinding.findFirst).toHaveBeenCalledWith({
      where: { formId: "f1" },
      select: { id: true },
    });
    expect(await isOnboardingProfileForm("f2")).toBe(false);
  });
});

describe("setOnboardingFormBinding", () => {
  beforeEach(() => {
    vi.mocked(claimForm).mockResolvedValue({ ok: true, movedFrom: [] });
  });

  it("replaces the one binding", async () => {
    const request = new Request("http://x");
    expect(await setOnboardingFormBinding("f1", "u1", request)).toEqual({ ok: true });
    expect(db.onboardingProfileFormBinding.deleteMany).toHaveBeenCalledWith({});
    expect(db.onboardingProfileFormBinding.create).toHaveBeenCalledWith({
      data: { formId: "f1", updatedById: "u1" },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "member.onboarding_form.bound",
      entityId: "f1",
      actor: { kind: "member", userId: "u1" },
      data: {},
      request,
    });
  });

  it("passes the move acknowledgement to the claim", async () => {
    await setOnboardingFormBinding("f1", "u1", undefined, undefined, { allowMove: true });
    expect(claimForm).toHaveBeenLastCalledWith(
      expect.objectContaining({ selfKey: "onboarding-profile", allowMove: true }),
    );
    expect(withFormLock).toHaveBeenCalledWith(expect.any(String), expect.any(Function));
  });

  it("refuses a form that doesn't exist or is used elsewhere", async () => {
    vi.mocked(claimForm).mockResolvedValueOnce({ ok: false, error: "That form no longer exists.", status: 404 });
    expect(await setOnboardingFormBinding("gone", "u1")).toEqual({
      ok: false,
      error: "That form no longer exists.",
      needsMove: undefined,
    });
    vi.mocked(claimForm).mockResolvedValueOnce({ ok: false, error: "Used elsewhere", status: 409, needsMove: true });
    expect(await setOnboardingFormBinding("f1", "u1")).toMatchObject({ ok: false, needsMove: true });

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("clearOnboardingFormBinding", () => {
  it("removes the binding", async () => {
    await clearOnboardingFormBinding("u1");
    expect(db.onboardingProfileFormBinding.deleteMany).toHaveBeenCalledWith({});
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "member.onboarding_form.cleared",
      entityId: "onboarding-profile",
      actor: { kind: "member", userId: "u1" },
      data: {},
      request: undefined,
    });
  });

  it("emits nothing when there was no binding to clear", async () => {
    db.onboardingProfileFormBinding.deleteMany.mockResolvedValue({ count: 0 });
    await clearOnboardingFormBinding("u1");
    expect(emit).not.toHaveBeenCalled();
  });
});
