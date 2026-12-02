import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn() }));
vi.mock("../partner-activity.server", () => ({ logPartnerActivity: vi.fn(), setApplicationStage: vi.fn() }));
vi.mock("../partner-notify.server", () => ({ notifyPartners: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { defaultReturnTerm, hasOpenReturn } from "../partner-returns.server";

const db = prisma as unknown as Record<string, any>;
const TERMS = [
  { id: "a", code: "26S" },
  { id: "b", code: "26F" },
  { id: "c", code: "27W" },
];

beforeEach(() => {
  vi.clearAllMocks();
  db.term.findMany.mockResolvedValue(TERMS);
});

describe("defaultReturnTerm", () => {
  it("picks the term after the current one", async () => {
    vi.mocked(currentTerm).mockResolvedValue({ id: "b" } as never);
    expect(await defaultReturnTerm()).toEqual({ id: "c", code: "27W" });
  });
  it("falls back to the current term when it is the last", async () => {
    vi.mocked(currentTerm).mockResolvedValue({ id: "c" } as never);
    expect(await defaultReturnTerm()).toEqual({ id: "c", code: "27W" });
  });
  it("falls back to the latest term with no current term", async () => {
    vi.mocked(currentTerm).mockResolvedValue(null);
    expect(await defaultReturnTerm()).toEqual({ id: "a", code: "26S" });
  });
  it("is null with no terms", async () => {
    db.term.findMany.mockResolvedValue([]);
    vi.mocked(currentTerm).mockResolvedValue(null);
    expect(await defaultReturnTerm()).toBeNull();
  });
});

describe("hasOpenReturn", () => {
  it("looks for an unresolved, not-rejected application continuing the project", async () => {
    db.partnerApplication.findFirst.mockResolvedValue({ id: "x" });
    expect(await hasOpenReturn("p1")).toBe(true);
    expect(db.partnerApplication.findFirst.mock.calls[0][0].where).toEqual({
      continuesProjectId: "p1",
      resultingProjectId: null,
      stage: { not: "Rejected" },
    });
    db.partnerApplication.findFirst.mockResolvedValue(null);
    expect(await hasOpenReturn("p1")).toBe(false);
  });
});
