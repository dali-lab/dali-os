import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/alumni/lib/alumni-onboarding.server", () => ({
  alumniLandingFor: vi.fn(async (_id: string, path: string) => path),
}));

import { prisma } from "~/lib/db.server";
import { memberLandingFor, onboardingFormReady } from "~/lib/member-landing.server";

const memberFind = vi.mocked(prisma.dALIMember.findUnique);
const bindingFind = vi.mocked(prisma.onboardingProfileFormBinding.findFirst);
const req = new Request("http://localhost/");
const form = (published: boolean, publicToken: string | null = "tok") =>
  ({ form: { id: "f1", name: "Onboarding", published, publicToken, _count: { versions: 1 } } }) as never;
const member = (onboardedAt: Date | null, membershipStatus = "Active") =>
  ({ onboardedAt, user: { membershipStatus, adminMembership: null } }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  bindingFind.mockResolvedValue(form(true));
});

describe("onboardingFormReady", () => {
  it("is true only for a published form with a public link", async () => {
    expect(await onboardingFormReady()).toBe(true);
    bindingFind.mockResolvedValue(form(false));
    expect(await onboardingFormReady()).toBe(false);
    bindingFind.mockResolvedValue(form(true, null));
    expect(await onboardingFormReady()).toBe(false);
    bindingFind.mockResolvedValue(null);
    expect(await onboardingFormReady()).toBe(false);
  });
});

describe("memberLandingFor", () => {
  it("is null for someone with no member row", async () => {
    memberFind.mockResolvedValue(null);
    expect(await memberLandingFor("u1", "/x", req)).toBeNull();
  });

  it("sends an un-onboarded member to onboarding when the form is ready", async () => {
    memberFind.mockResolvedValue(member(null));
    expect(await memberLandingFor("u1", "/x", req)).toBe("/onboarding");
  });

  it("lands an un-onboarded member on next when there's no form to fill", async () => {
    memberFind.mockResolvedValue(member(null));
    bindingFind.mockResolvedValue(form(false));
    expect(await memberLandingFor("u1", "/x", req)).toBe("/x");
    expect(await memberLandingFor("u1", null, req)).toBe("/");
  });

  it("lands an onboarded member on next", async () => {
    memberFind.mockResolvedValue(member(new Date()));
    expect(await memberLandingFor("u1", "/projects", req)).toBe("/projects");
  });
});
