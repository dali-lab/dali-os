import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/login-next", () => ({
  redirectToLogin: () => new Response(null, { status: 302, headers: { Location: "/login" } }),
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/terms", () => ({ resolveTermFilter: vi.fn() }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn() }));
vi.mock("~/education/lib/access.server", () => ({ redirectNonMemberToPortalEducation: vi.fn() }));
vi.mock("~/education/lib/ce-credits.server", () => ({
  ceOfferingsForTerm: vi.fn(),
  complianceForTerm: vi.fn(),
  remindNonCompliant: vi.fn(),
  saveCeEdit: vi.fn(),
  myCeStatus: vi.fn(),
  submitReflection: vi.fn(),
}));

import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { prisma } from "~/lib/db.server";
import { resolveTermFilter } from "~/lib/terms";
import { resolvePhotoUrl } from "~/lib/photo";
import { redirectNonMemberToPortalEducation } from "~/education/lib/access.server";
import {
  ceOfferingsForTerm,
  complianceForTerm,
  myCeStatus,
  remindNonCompliant,
  saveCeEdit,
  submitReflection,
} from "~/education/lib/ce-credits.server";
import * as compliance from "../education.compliance";
import * as ceCredit from "../education.ce-credit";

const call = (fn: unknown, url: string, init?: RequestInit) =>
  (fn as (a: { request: Request }) => Promise<unknown>)({ request: new Request(url, init) });

const post = (fn: unknown, url: string, fields: Record<string, string | string[]>) => {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) body.append(k, x);
  return call(fn, url, { method: "POST", body });
};

const row = (userId: string, name: string, state: string) => ({
  userId,
  name,
  photoUrl: null,
  attended: [],
  grants: [],
  reflection: null,
  completion: null,
  note: null,
  earnedFrom: "none",
  state,
  credits: 0,
  compliant: state === "auto" || state === "override",
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "me" } } as never);
  vi.mocked(redirectNonMemberToPortalEducation).mockResolvedValue(null as never);
});

describe("CE compliance page", () => {
  const URL_ = "http://x/education/compliance";

  it("sends non-Core members back to /education", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    const res = (await call(compliance.loader, URL_)) as Response;
    expect(res.headers.get("Location")).toBe("/education");
    expect(complianceForTerm).not.toHaveBeenCalled();
  });

  it("rejects every action from non-Core members", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    for (const intent of ["save-ce", "remind-non-compliant"]) {
      const res = (await post(compliance.action, URL_, { intent, userId: "u1", termId: "t" })) as Response;
      expect(res.status).toBe(403);
    }
    expect(saveCeEdit).not.toHaveBeenCalled();
    expect(remindNonCompliant).not.toHaveBeenCalled();
  });

  describe("as Core", () => {
    beforeEach(() => {
      vi.mocked(isCore).mockResolvedValue(true);
      vi.mocked(resolveTermFilter).mockResolvedValue({
        terms: [{ id: "t", code: "26F", isCurrent: true }],
        selected: "t",
        termId: "t",
      } as never);
      vi.mocked(ceOfferingsForTerm).mockResolvedValue([]);
      vi.mocked(complianceForTerm).mockResolvedValue(
        Array.from({ length: 10 }, (_, i) =>
          row(`u${i}`, i === 9 ? "Zed Search" : `Member ${i}`, i < 4 ? "auto" : i < 7 ? "credit_due" : "reflection_due"),
        ) as never,
      );
    });

    it("opens on the newest term that has started, not the next one during a break", async () => {
      await call(compliance.loader, URL_);
      expect(resolveTermFilter).toHaveBeenCalledWith(expect.any(Request), { default: "started" });
    });

    it("turns stored photo keys into loadable URLs for the rows on the page", async () => {
      vi.mocked(complianceForTerm).mockResolvedValue([
        { ...row("u1", "Ada", "auto"), photoUrl: "uploads/ada.jpg" },
        row("u2", "Bea", "auto"),
      ] as never);
      vi.mocked(resolvePhotoUrl).mockImplementation(async (v) => (v ? `https://signed/${v}` : null));
      const data = (await call(compliance.loader, URL_)) as { rows: { photoUrl: string | null }[] };
      expect(data.rows.map((r) => r.photoUrl)).toEqual(["https://signed/uploads/ada.jpg", null]);
    });

    it("resolves the photo for the member in the edit and response dialogs, even off the current page", async () => {
      vi.mocked(complianceForTerm).mockResolvedValue([
        row("u1", "Ada", "auto"),
        { ...row("u2", "Bea", "auto"), photoUrl: "uploads/bea.jpg" },
      ] as never);
      vi.mocked(resolvePhotoUrl).mockImplementation(async (v) => (v ? `https://signed/${v}` : null));
      const data = (await call(compliance.loader, `${URL_}?q=ada&member=u2&view=u2`)) as {
        editing: { photoUrl: string | null } | null;
        viewing: { photoUrl: string | null } | null;
      };
      expect(data.editing?.photoUrl).toBe("https://signed/uploads/bea.jpg");
      expect(data.viewing?.photoUrl).toBe("https://signed/uploads/bea.jpg");
    });

    it("counts completion across the roster and pages 8 rows at a time", async () => {
      const data = (await call(compliance.loader, `${URL_}?page=2`)) as Record<string, unknown>;
      expect(complianceForTerm).toHaveBeenCalledWith("t");
      expect(ceOfferingsForTerm).toHaveBeenCalledWith("t");
      expect(data).toMatchObject({ total: 10, completed: 4, needSession: 3, needReflection: 3, page: 2, pageCount: 2 });
      expect((data.rows as unknown[]).length).toBe(2);
    });

    it("filters by name", async () => {
      const data = (await call(compliance.loader, `${URL_}?q=zed`)) as { rows: { userId: string }[]; shown: number };
      expect(data.shown).toBe(1);
      expect(data.rows.map((r) => r.userId)).toEqual(["u9"]);
    });

    it("opens the edit dialog for ?member= and the response for ?view=", async () => {
      const data = (await call(compliance.loader, `${URL_}?member=u2&view=u9`)) as {
        editing: { userId: string } | null;
        viewing: { userId: string } | null;
      };
      expect(data.editing?.userId).toBe("u2");
      expect(data.viewing?.userId).toBe("u9");
    });

    it("saves the edit and closes the dialog", async () => {
      vi.mocked(saveCeEdit).mockResolvedValue({ ok: true });
      const res = (await post(compliance.action, `${URL_}?term=t&member=u1&page=2`, {
        intent: "save-ce",
        userId: "u1",
        termId: "t",
        earnedFrom: "s1",
        completion: "NotComplete",
        note: "Blank reflection",
      })) as Response;
      expect(saveCeEdit).toHaveBeenCalledWith({
        request: expect.any(Request),
        userId: "u1",
        termId: "t",
        earnedFrom: "s1",
        completion: "NotComplete",
        note: "Blank reflection",
        actorId: "me",
      });
      expect(res.headers.get("Location")).toBe("/education/compliance?term=t&page=2");
    });

    it("keeps the dialog open with the error when the save is refused", async () => {
      vi.mocked(saveCeEdit).mockResolvedValue({ error: "Checked in", status: 400 });
      const res = await post(compliance.action, URL_, { intent: "save-ce", userId: "u1", termId: "t" });
      expect(res).toEqual({ error: "Checked in" });
    });

    it("rejects an unknown intent", async () => {
      const res = (await post(compliance.action, URL_, { intent: "grant-credit" })) as Response;
      expect(res.status).toBe(400);
    });

    it("rejects a reminder with no term", async () => {
      const res = (await post(compliance.action, URL_, { intent: "remind-non-compliant" })) as Response;
      expect(res.status).toBe(400);
    });

    it("reminds for the selected term", async () => {
      vi.mocked(remindNonCompliant).mockResolvedValue({ reminded: 3, needSession: 2, needReflection: 1 });
      const res = await post(compliance.action, URL_, { intent: "remind-non-compliant", termId: "t" });
      expect(remindNonCompliant).toHaveBeenCalledWith({ termId: "t", actorId: "me" });
      expect(res).toEqual({ ok: true, reminded: 3 });
    });
  });
});

describe("member CE credit page", () => {
  const URL_ = "http://x/education/ce-credit";
  const mockPrisma = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

  it("loads the signed-in member's status for the selected term", async () => {
    vi.mocked(resolveTermFilter).mockResolvedValue({ terms: [], selected: "t", termId: "t" } as never);
    mockPrisma.term.findUnique.mockResolvedValue({ id: "t", code: "26F", season: "Fall", endDate: new Date("2000-01-01") });
    vi.mocked(myCeStatus).mockResolvedValue(row("me", "Me", "credit_due") as never);
    const data = (await call(ceCredit.loader, URL_)) as Record<string, unknown>;
    expect(myCeStatus).toHaveBeenCalledWith("me", "t");
    expect(data).toMatchObject({ ended: true, staff: false });
  });

  it("marks staff as exempt", async () => {
    vi.mocked(resolveTermFilter).mockResolvedValue({ terms: [], selected: "t", termId: "t" } as never);
    mockPrisma.term.findUnique.mockResolvedValue({ id: "t", code: "26F", season: "Fall", endDate: new Date() });
    vi.mocked(myCeStatus).mockResolvedValue(null);
    expect(await call(ceCredit.loader, URL_)).toMatchObject({ staff: true });
  });

  it("saves the reflection for the signed-in member only", async () => {
    vi.mocked(submitReflection).mockResolvedValue({ ok: true });
    const res = await post(ceCredit.action, URL_, {
      intent: "submit-reflection",
      userId: "someone-else",
      termId: "t",
      offeringId: "o1",
      body: "Learned",
    });
    expect(submitReflection).toHaveBeenCalledWith({ userId: "me", termId: "t", offeringId: "o1", body: "Learned" });
    expect(res).toEqual({ ok: true });
  });

  it("returns the validation error", async () => {
    vi.mocked(submitReflection).mockResolvedValue({ error: "Pick a session", status: 400 });
    const res = await post(ceCredit.action, URL_, { intent: "submit-reflection", termId: "t", offeringId: "", body: "" });
    expect(res).toEqual({ error: "Pick a session" });
  });

  it("saves a reflection with no offering on an admin grant", async () => {
    vi.mocked(submitReflection).mockResolvedValue({ ok: true });
    await post(ceCredit.action, URL_, { intent: "submit-reflection", termId: "t", offeringId: "", body: "Learned" });
    expect(submitReflection).toHaveBeenCalledWith({ userId: "me", termId: "t", offeringId: null, body: "Learned" });
  });

  it("rejects an unknown intent", async () => {
    const res = (await post(ceCredit.action, URL_, { intent: "nope" })) as Response;
    expect(res.status).toBe(400);
  });
});
