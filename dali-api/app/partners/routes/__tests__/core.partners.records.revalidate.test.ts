import { describe, expect, it, vi } from "vitest";
import type { ShouldRevalidateFunctionArgs } from "react-router";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));

import { shouldRevalidate as contact } from "../core.partners.contacts.$contactId";
import { shouldRevalidate as organization } from "../core.partners.orgs.$orgId";

const args = (current: string, next: string, formMethod?: string) =>
  ({
    currentUrl: new URL(`https://dali.test/p${current}`),
    nextUrl: new URL(`https://dali.test/p${next}`),
    formMethod,
    defaultShouldRevalidate: true,
  }) as ShouldRevalidateFunctionArgs;

describe.each([["a contact", contact], ["an organization", organization]])("%s's page", (_what, shouldRevalidate) => {
  it("doesn't refetch to change tab", () => {
    expect(shouldRevalidate(args("", "?tab=activity"))).toBe(false);
  });
  it("refetches after a save and on a plain reload", () => {
    expect(shouldRevalidate(args("?tab=details", "?tab=details", "POST"))).toBe(true);
    expect(shouldRevalidate(args("?tab=details", "?tab=details"))).toBe(true);
  });
});
