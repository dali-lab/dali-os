import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles");
vi.mock("~/hiring/lib/confidentiality", () => ({
  confidentialityCleared: (s: { cleared: boolean }) => s.cleared,
  getCycleConfidentialityState: vi.fn(),
}));

vi.mock("~/hiring/lib/anonymization.server", () => ({ applicationBlindLabel: vi.fn() }));
vi.mock("~/hiring/lib/cycle-access.server", () => ({ seesAllCycleDomains: vi.fn() }));

import { applicationBlindLabel } from "~/hiring/lib/anonymization.server";
import { seesAllCycleDomains } from "~/hiring/lib/cycle-access.server";
import { prisma } from "~/lib/db.server";
import { hasCycleAccess, isCore, isCycleAdmin, isDomainLeadForCycle } from "~/lib/roles";
import { getCycleConfidentialityState } from "~/hiring/lib/confidentiality";
import { HIRING_REDACTION, HIRING_VISIBILITY } from "../visibility/hiring.server";
import { EVENTS } from "../registry";
import { VISIBILITY } from "../visibility.server";
import type { EventRow } from "../types";

const db = prisma as any;
const request = new Request("https://example.test");
const viewer = { userId: "viewer" };

const event = (over: Partial<EventRow> = {}): EventRow => ({
  id: "e1",
  type: "hiring.review.submitted",
  entityType: "ApplicationReview",
  entityId: "rev1",
  actorId: "actor",
  actorKind: "member",
  data: { cycleId: "c1" },
  occurredAt: new Date(),
  position: null,
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getCycleConfidentialityState).mockResolvedValue({ cleared: true } as never);
});

describe("hiring visibility rules", () => {
  it("every hiring event names a rule that exists", () => {
    for (const [type, def] of Object.entries(EVENTS)) {
      if (def.area === "hiring") expect(Object.keys(VISIBILITY), type).toContain(def.visibility);
    }
  });

  it("cycle staff sees an event of its cycle and nobody else", async () => {
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    expect(await HIRING_VISIBILITY["hiring-cycle-staff"](event(), viewer, request)).toBe(true);
    expect(hasCycleAccess).toHaveBeenCalledWith("viewer", "c1");
    vi.mocked(hasCycleAccess).mockResolvedValue(false);
    expect(await HIRING_VISIBILITY["hiring-cycle-staff"](event(), viewer, request)).toBe(false);
  });

  it("denies when the event carries no cycle", async () => {
    expect(await HIRING_VISIBILITY["hiring-cycle-staff"](event({ data: {} }), viewer, request)).toBe(false);
    expect(await HIRING_VISIBILITY["hiring-cycle-admin"](event({ data: null }), viewer, request)).toBe(false);
  });

  it("hides confidential events from staff who have not cleared the agreement", async () => {
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    vi.mocked(getCycleConfidentialityState).mockResolvedValue({ cleared: false } as never);
    expect(await HIRING_VISIBILITY["hiring-cycle-staff-confidential"](event(), viewer, request)).toBe(false);
  });

  it("hides cycle staff, admin and lead events from an unsigned viewer", async () => {
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    vi.mocked(isCycleAdmin).mockResolvedValue(true);
    vi.mocked(isDomainLeadForCycle).mockResolvedValue(true);
    vi.mocked(getCycleConfidentialityState).mockResolvedValue({ cleared: false } as never);
    expect(await HIRING_VISIBILITY["hiring-cycle-staff"](event(), viewer, request)).toBe(false);
    expect(await HIRING_VISIBILITY["hiring-cycle-admin"](event(), viewer, request)).toBe(false);
    expect(await HIRING_VISIBILITY["hiring-cycle-lead"](event(), viewer, request)).toBe(false);
    vi.mocked(getCycleConfidentialityState).mockResolvedValue({ cleared: true } as never);
    expect(await HIRING_VISIBILITY["hiring-cycle-lead"](event(), viewer, request)).toBe(true);
  });

  it("lets an applicant see their own interview but not another's, and staff still see it", async () => {
    db.interview = { findUnique: vi.fn().mockResolvedValue({ domainApplication: { application: { userId: "viewer" } } }) };
    const interview = event({ entityType: "Interview", entityId: "iv1" });
    expect(await HIRING_VISIBILITY["hiring-applicant-or-staff"](interview, viewer, request)).toBe(true);
    db.interview.findUnique.mockResolvedValue({ domainApplication: { application: { userId: "someone" } } });
    vi.mocked(hasCycleAccess).mockResolvedValue(false);
    expect(await HIRING_VISIBILITY["hiring-applicant-or-staff"](interview, viewer, request)).toBe(false);
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    expect(await HIRING_VISIBILITY["hiring-applicant-or-staff"](interview, viewer, request)).toBe(true);
  });

  it("shows a released decision to its applicant or the cycle admin only", async () => {
    db.decision = { findUnique: vi.fn().mockResolvedValue({ domainApplication: { application: { userId: "viewer" } } }) };
    const released = event({ type: "hiring.decision.released", entityType: "Decision", entityId: "d1" });
    expect(await HIRING_VISIBILITY["hiring-applicant-or-admin"](released, viewer, request)).toBe(true);
    db.decision.findUnique.mockResolvedValue({ domainApplication: { application: { userId: "other" } } });
    vi.mocked(isCycleAdmin).mockResolvedValue(false);
    expect(await HIRING_VISIBILITY["hiring-applicant-or-admin"](released, viewer, request)).toBe(false);
    vi.mocked(isCycleAdmin).mockResolvedValue(true);
    expect(await HIRING_VISIBILITY["hiring-applicant-or-admin"](released, viewer, request)).toBe(true);
  });

  it("shows decision recommendations to cycle admins and domain leads, never an applicant", async () => {
    vi.mocked(isCycleAdmin).mockResolvedValue(false);
    vi.mocked(isDomainLeadForCycle).mockResolvedValue(true);
    expect(await HIRING_VISIBILITY["hiring-cycle-lead"](event(), viewer, request)).toBe(true);
    vi.mocked(isDomainLeadForCycle).mockResolvedValue(false);
    expect(await HIRING_VISIBILITY["hiring-cycle-lead"](event(), viewer, request)).toBe(false);
  });

  it("shows a review edit to its reviewer or a cycle admin", async () => {
    db.applicationReview = { findUnique: vi.fn().mockResolvedValue({ cycleReviewer: { userId: "viewer" } }) };
    expect(await HIRING_VISIBILITY["hiring-review-owner-or-admin"](event(), viewer, request)).toBe(true);
    db.applicationReview.findUnique.mockResolvedValue({ cycleReviewer: { userId: "other" } });
    vi.mocked(isCycleAdmin).mockResolvedValue(false);
    expect(await HIRING_VISIBILITY["hiring-review-owner-or-admin"](event(), viewer, request)).toBe(false);
  });

  it("limits core-wide events to Core", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await HIRING_VISIBILITY["hiring-core"](event(), viewer)).toBe(true);
    vi.mocked(isCore).mockResolvedValue(false);
    expect(await HIRING_VISIBILITY["hiring-core"](event(), viewer)).toBe(false);
  });
});

describe("what a viewer reads of an applicant's event", () => {
  const submitted = event({
    type: "hiring.application.submitted",
    entityType: "Application",
    entityId: "app1",
    actorId: "applicant",
    data: { cycleId: "c1", domainIds: ["eng", "design"] },
  });
  const read = (e: EventRow, userId = "viewer") => HIRING_REDACTION[EVENTS[e.type as "hiring.application.submitted"].visibility]!(e, { userId }, request);

  beforeEach(() => {
    db.application = { findUnique: vi.fn().mockResolvedValue({ id: "app1", userId: "applicant" }) };
    db.cycleReviewer = { findMany: vi.fn().mockResolvedValue([{ domainId: "eng" }]) };
    db.interview = { findUnique: vi.fn().mockResolvedValue({ domainApplication: { application: { id: "app1", userId: "applicant" } } }) };
    vi.mocked(applicationBlindLabel).mockResolvedValue("Applicant 1");
    vi.mocked(seesAllCycleDomains).mockResolvedValue(false);
  });

  it("leaves out who applied and the other domains while the application is blind", async () => {
    expect(await read(submitted)).toEqual({ ...submitted, actorId: null, data: { cycleId: "c1", domainIds: ["eng"] } });
    expect(applicationBlindLabel).toHaveBeenCalledWith({ cycleId: "c1", applicationId: "app1" });
  });

  it("shows every domain, but not who applied, to someone who sees the whole cycle", async () => {
    vi.mocked(seesAllCycleDomains).mockResolvedValue(true);
    expect(await read(submitted)).toEqual({ ...submitted, actorId: null });
  });

  it("changes nothing once the application is named, or for the applicant", async () => {
    expect(await read(submitted, "applicant")).toEqual(submitted);
    vi.mocked(applicationBlindLabel).mockResolvedValue(null);
    expect(await read(submitted)).toEqual(submitted);
  });

  it("hides the applicant on an interview they cancelled, and keeps the staff member who did", async () => {
    const cancelled = { ...submitted, type: "hiring.interview.cancelled", entityType: "Interview", entityId: "iv1", data: { cycleId: "c1", domainApplicationId: "da1", by: "applicant" } };
    expect((await read(cancelled)).actorId).toBeNull();
    expect((await read({ ...cancelled, actorId: "lead" })).actorId).toBe("lead");
  });

  it("hides the applicant's id in a start term change", async () => {
    const set = event({ type: "hiring.application.start_term.set", entityType: "Application", entityId: "app1", actorId: "lead", data: { cycleId: "c1", applicantUserId: "applicant", startTermId: null } });
    expect(await read(set)).toEqual({ ...set, data: { cycleId: "c1", applicantUserId: "", startTermId: null } });
  });

  it("hides the actor when the application is gone and can't be checked", async () => {
    db.application.findUnique.mockResolvedValue(null);
    expect((await read(submitted)).actorId).toBeNull();
  });
});
