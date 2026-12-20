import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    applicationReview: { findUnique: vi.fn() },
    interviewAssignment: { findFirst: vi.fn() },
    interview: { findUnique: vi.fn() },
    domainApplication: { findUnique: vi.fn() },
    epic: { findFirst: vi.fn() },
    project: { findUnique: vi.fn() },
    task: { findUnique: vi.fn() },
    page: { findUnique: vi.fn() },
    partnerApplication: { findUnique: vi.fn() },
    partnerContact: { findUnique: vi.fn() },
    instructorAssignment: { findFirst: vi.fn() },
    educationOffering: { findUnique: vi.fn() },
    educationApplication: { findFirst: vi.fn() },
    educationSubmission: { findUnique: vi.fn() },
  },
}));

vi.mock("~/lib/roles", () => ({
  isDomainLead: vi.fn().mockResolvedValue(false),
  isCore: vi.fn().mockResolvedValue(false),
  isProjectMember: vi.fn().mockResolvedValue(false),
  isLabMember: vi.fn().mockResolvedValue(false),
}));

vi.mock("~/partners/lib/partner-access", () => ({
  partnerHasProjectAccess: vi.fn().mockResolvedValue(false),
}));

vi.mock("~/hiring/lib/confidentiality", async (importOriginal) => ({
  // Keep the pure access helpers real; only the DB-backed state is stubbed.
  ...(await importOriginal<typeof import("~/hiring/lib/confidentiality")>()),
  getCycleConfidentialityState: vi.fn().mockResolvedValue({ status: "signed", activeVersionId: "v1", exempt: false }),
}));

// The doc: branch now delegates to getPageAccess. Mock it so collabAuth tests
// stay focused on the entity-routing logic rather than re-testing page access
// rules (those live in pageAccess.server.test.ts).
vi.mock("~/lib/pageAccess.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/pageAccess.server")>()),
  getPageAccess: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { isDomainLead, isCore, isProjectMember, isLabMember } from "~/lib/roles";
import { partnerHasProjectAccess } from "~/partners/lib/partner-access";
import { getCycleConfidentialityState } from "~/hiring/lib/confidentiality";
import { PAGE_ACCESS_SELECT, getPageAccess } from "~/lib/pageAccess.server";
import { COLLAB_SOURCES } from "~/collab/sources";
import { submissionDocRoom } from "~/education/lib/assignments.server";
import { authorizeCollabDoc } from "../collabAuth.server";
import { runWithoutElevatedRoles } from "~/lib/elevated-roles.server";

const mockPrisma = prisma as any;

// Helper: expect allowed=true, readOnly=false
function allowed() {
  return { allowed: true, readOnly: false };
}
// Helper: expect denied (readOnly value doesn't matter when denied)
function denied() {
  return expect.objectContaining({ allowed: false });
}

beforeEach(() => {
  vi.resetAllMocks();
  (isDomainLead as any).mockResolvedValue(false);
  (isCore as any).mockResolvedValue(false);
  (isProjectMember as any).mockResolvedValue(false);
  (isLabMember as any).mockResolvedValue(false);
  (partnerHasProjectAccess as any).mockResolvedValue(false);
  (getCycleConfidentialityState as any).mockResolvedValue({ status: "signed", activeVersionId: "v1", exempt: false });
  (prisma as any).interview.findUnique.mockResolvedValue({ applicationCycleId: "cycle1" });
  vi.mocked(getPageAccess).mockResolvedValue({
    canView: false,
    canEdit: false,
    canComment: false,
  });
});

describe("authorizeCollabDoc", () => {
  it("rejects malformed names", async () => {
    expect(await authorizeCollabDoc("user1", "bad")).toMatchObject(denied());
    expect(await authorizeCollabDoc("user1", "a:b:c:d")).toMatchObject(denied());
    expect(await authorizeCollabDoc("user1", "")).toMatchObject(denied());
  });

  it("rejects unknown entity types", async () => {
    expect(await authorizeCollabDoc("user1", "unknown:id:field")).toMatchObject(denied());
  });

  describe("resources docs", () => {
    it("routes a resources room to the Resources page source", async () => {
      const authorize = vi.spyOn(COLLAB_SOURCES.resources!, "authorize").mockResolvedValue(true);
      expect(await authorizeCollabDoc("user1", "resources:p1:body")).toEqual(allowed());
      expect(authorize).toHaveBeenCalledWith("user1", "p1");
      authorize.mockRestore();
    });
  });

  describe("review docs", () => {
    it("allows the reviewer who owns the review", async () => {
      mockPrisma.applicationReview.findUnique.mockResolvedValue({
        id: "r1",
        cycleReviewer: { userId: "user1" },
      });
      expect(await authorizeCollabDoc("user1", "review:r1:feedback")).toEqual(allowed());
    });

    it("rejects non-owner non-lead", async () => {
      mockPrisma.applicationReview.findUnique.mockResolvedValue({
        id: "r1",
        cycleReviewer: { userId: "other-user" },
      });
      expect(await authorizeCollabDoc("user1", "review:r1:feedback")).toMatchObject(denied());
    });

    it("allows domain leads", async () => {
      mockPrisma.applicationReview.findUnique.mockResolvedValue({
        id: "r1",
        cycleReviewer: { userId: "other-user" },
      });
      (isDomainLead as any).mockResolvedValue(true);
      expect(await authorizeCollabDoc("user1", "review:r1:feedback")).toEqual(allowed());
    });

    it("allows hiring leads", async () => {
      mockPrisma.applicationReview.findUnique.mockResolvedValue({
        id: "r1",
        cycleReviewer: { userId: "other-user" },
      });
      (isCore as any).mockResolvedValue(true);
      expect(await authorizeCollabDoc("user1", "review:r1:feedback")).toEqual(allowed());
    });

    it("rejects when review not found", async () => {
      mockPrisma.applicationReview.findUnique.mockResolvedValue(null);
      expect(await authorizeCollabDoc("user1", "review:missing:feedback")).toMatchObject(denied());
    });

    it("allows an active interviewer of the application to edit the rejection rationale", async () => {
      mockPrisma.applicationReview.findUnique.mockResolvedValue({
        id: "r1",
        domainApplicationId: "da1",
        cycleReviewer: { userId: "other-user" },
      });
      mockPrisma.interviewAssignment.findFirst.mockResolvedValue({ id: "ia1" });
      expect(await authorizeCollabDoc("user1", "review:r1:rejectionRationale")).toEqual(allowed());
      expect(mockPrisma.interviewAssignment.findFirst).toHaveBeenCalledWith({
        where: {
          status: "Active",
          cycleInterviewer: { userId: "user1" },
          interview: { domainApplicationId: "da1" },
        },
        select: { id: true },
      });
    });

    it("rejects a user with no active interview on the application", async () => {
      mockPrisma.applicationReview.findUnique.mockResolvedValue({
        id: "r1",
        domainApplicationId: "da1",
        cycleReviewer: { userId: "other-user" },
      });
      mockPrisma.interviewAssignment.findFirst.mockResolvedValue(null);
      expect(await authorizeCollabDoc("user1", "review:r1:rejectionRationale")).toMatchObject(denied());
    });

    it("keeps interviewers out of the review's internal feedback", async () => {
      mockPrisma.applicationReview.findUnique.mockResolvedValue({
        id: "r1",
        domainApplicationId: "da1",
        cycleReviewer: { userId: "other-user" },
      });
      mockPrisma.interviewAssignment.findFirst.mockResolvedValue({ id: "ia1" });
      expect(await authorizeCollabDoc("user1", "review:r1:feedback")).toMatchObject(denied());
    });

    it("rejects an interviewer who has not signed the cycle's confidentiality agreement", async () => {
      mockPrisma.applicationReview.findUnique.mockResolvedValue({
        id: "r1",
        domainApplicationId: "da1",
        cycleReviewer: { userId: "other-user", applicationCycleId: "c1" },
      });
      mockPrisma.interviewAssignment.findFirst.mockResolvedValue({ id: "ia1" });
      (getCycleConfidentialityState as any).mockResolvedValue({ status: "unsigned", activeVersionId: "v1", exempt: false });
      expect(await authorizeCollabDoc("user1", "review:r1:rejectionRationale")).toMatchObject(denied());
    });
  });

  describe("interview docs", () => {
    it("allows assigned interviewer", async () => {
      mockPrisma.interviewAssignment.findFirst.mockResolvedValue({ id: "a1" });
      expect(await authorizeCollabDoc("user1", "interview:int1:notes")).toEqual(allowed());
    });

    it("rejects unassigned non-lead", async () => {
      mockPrisma.interviewAssignment.findFirst.mockResolvedValue(null);
      expect(await authorizeCollabDoc("user1", "interview:int1:notes")).toMatchObject(denied());
    });

    it("allows hiring leads even when not assigned", async () => {
      mockPrisma.interviewAssignment.findFirst.mockResolvedValue(null);
      (isCore as any).mockResolvedValue(true);
      expect(await authorizeCollabDoc("user1", "interview:int1:notes")).toEqual(allowed());
    });
  });

  describe("domainApplication prep-note docs", () => {
    const found = { application: { applicationCycleId: "cycle1" } };

    it("rejects when the domain application is not found", async () => {
      mockPrisma.domainApplication.findUnique.mockResolvedValue(null);
      expect(
        await authorizeCollabDoc("user1", "domainApplication:da1:prepNote"),
      ).toMatchObject(denied());
    });

    it("rejects when confidentiality is not signed", async () => {
      mockPrisma.domainApplication.findUnique.mockResolvedValue(found);
      (getCycleConfidentialityState as any).mockResolvedValue({
        status: "unsigned",
        activeVersionId: "v1",
        exempt: false,
      });
      (isCore as any).mockResolvedValue(true);
      expect(
        await authorizeCollabDoc("user1", "domainApplication:da1:prepNote"),
      ).toMatchObject(denied());
    });

    it("rejects a signed non-lead", async () => {
      mockPrisma.domainApplication.findUnique.mockResolvedValue(found);
      expect(
        await authorizeCollabDoc("user1", "domainApplication:da1:prepNote"),
      ).toMatchObject(denied());
    });

    it("allows a signed domain lead", async () => {
      mockPrisma.domainApplication.findUnique.mockResolvedValue(found);
      (isDomainLead as any).mockResolvedValue(true);
      expect(
        await authorizeCollabDoc("user1", "domainApplication:da1:prepNote"),
      ).toEqual(allowed());
    });

    it("allows a signed hiring lead", async () => {
      mockPrisma.domainApplication.findUnique.mockResolvedValue(found);
      (isCore as any).mockResolvedValue(true);
      expect(
        await authorizeCollabDoc("user1", "domainApplication:da1:prepNote"),
      ).toEqual(allowed());
    });
  });

  describe("page docs (doc:{pageId}:body)", () => {
    function setPage(overrides: Record<string, unknown> = {}) {
      mockPrisma.page.findUnique.mockResolvedValue({
        archivedAt: null,
        workspaceType: "Project",
        workspaceId: "proj1",
        partnerVisible: false,
        createdById: null,
        ...overrides,
      });
    }

    it("rejects when the page is missing or archived", async () => {
      mockPrisma.page.findUnique.mockResolvedValue(null);
      expect(await authorizeCollabDoc("user1", "doc:p1:body")).toMatchObject(denied());

      setPage({ archivedAt: new Date() });
      expect(await authorizeCollabDoc("user1", "doc:p1:body")).toMatchObject(denied());
    });

    // A meeting's "Open meeting note" link and its printed check-in QR both land
    // on the note, so trashing it must not turn the body blank for the people
    // still checking in.
    it("opens an archived meeting note read-only", async () => {
      setPage({ archivedAt: new Date(), meetingNoteId: "m1" });
      vi.mocked(getPageAccess).mockResolvedValue({
        canView: true,
        canEdit: true,
        canComment: true,
      });
      expect(await authorizeCollabDoc("user1", "doc:p1:body")).toEqual({
        allowed: true,
        readOnly: true,
      });
    });

    it("rejects an archived meeting note the viewer couldn't read live", async () => {
      setPage({ archivedAt: new Date(), meetingNoteId: "m1" });
      vi.mocked(getPageAccess).mockResolvedValue({
        canView: false,
        canEdit: false,
        canComment: false,
      });
      expect(await authorizeCollabDoc("user1", "doc:p1:body")).toMatchObject(denied());
    });

    it("returns allowed=true, readOnly=false when canView and canEdit", async () => {
      setPage();
      vi.mocked(getPageAccess).mockResolvedValue({
        canView: true,
        canEdit: true,
        canComment: true,
      });
      expect(await authorizeCollabDoc("user1", "doc:p1:body")).toEqual({
        allowed: true,
        readOnly: false,
      });
    });

    it("returns allowed=true, readOnly=true when canView but not canEdit (viewer-only)", async () => {
      setPage({ partnerVisible: true });
      vi.mocked(getPageAccess).mockResolvedValue({
        canView: true,
        canEdit: false,
        canComment: true,
      });
      expect(await authorizeCollabDoc("user1", "doc:p1:body")).toEqual({
        allowed: true,
        readOnly: true,
      });
    });

    it("selects the full access field set and hands the row to getPageAccess", async () => {
      const row = { id: "p1", parentPageId: "folder-1", scopeKind: null, archivedAt: null };
      setPage(row);
      await authorizeCollabDoc("user1", "doc:p1:body");
      expect(mockPrisma.page.findUnique).toHaveBeenCalledWith({
        where: { id: "p1" },
        select: expect.objectContaining(PAGE_ACCESS_SELECT),
      });
      expect(getPageAccess).toHaveBeenCalledWith("user1", expect.objectContaining(row));
    });

    it("rejects when getPageAccess denies (canView=false)", async () => {
      setPage();
      vi.mocked(getPageAccess).mockResolvedValue({
        canView: false,
        canEdit: false,
        canComment: false,
      });
      expect(await authorizeCollabDoc("user1", "doc:p1:body")).toMatchObject(denied());
    });
  });

  describe("whiteboard docs (whiteboard:{pageId}:canvas)", () => {
    it("selects the full access field set and hands the row to getPageAccess", async () => {
      const row = { id: "w1", parentPageId: "folder-1", scopeKind: null, archivedAt: null };
      mockPrisma.page.findUnique.mockResolvedValue(row);
      vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: false, canComment: true });
      expect(await authorizeCollabDoc("user1", "whiteboard:w1:canvas")).toEqual({
        allowed: true,
        readOnly: true,
      });
      expect(mockPrisma.page.findUnique).toHaveBeenCalledWith({
        where: { id: "w1" },
        select: expect.objectContaining(PAGE_ACCESS_SELECT),
      });
      expect(getPageAccess).toHaveBeenCalledWith("user1", expect.objectContaining(row));
    });
  });

  describe("slide decks (slides:{pageId}:deck)", () => {
    const row = (over: Record<string, unknown> = {}) => ({
      id: "d1",
      kind: "Slides",
      parentPageId: null,
      scopeKind: null,
      archivedAt: null,
      ...over,
    });

    it("lets an editor of a live deck connect read-write", async () => {
      mockPrisma.page.findUnique.mockResolvedValue(row());
      vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true, canComment: true });
      expect(await authorizeCollabDoc("user1", "slides:d1:deck")).toEqual({ allowed: true, readOnly: false });
      expect(mockPrisma.page.findUnique).toHaveBeenCalledWith({
        where: { id: "d1" },
        select: expect.objectContaining(PAGE_ACCESS_SELECT),
      });
    });

    it("connects a viewer read-only", async () => {
      mockPrisma.page.findUnique.mockResolvedValue(row());
      vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: false, canComment: true });
      expect(await authorizeCollabDoc("user1", "slides:d1:deck")).toEqual({ allowed: true, readOnly: true });
    });

    it("denies someone with no page access", async () => {
      mockPrisma.page.findUnique.mockResolvedValue(row());
      vi.mocked(getPageAccess).mockResolvedValue({ canView: false, canEdit: false, canComment: false });
      expect(await authorizeCollabDoc("user1", "slides:d1:deck")).toEqual(denied());
    });

    it("lets an editor connect to a deck with no deck row yet, which opens as an empty live deck", async () => {
      mockPrisma.page.findUnique.mockResolvedValue(row());
      vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true, canComment: true });
      expect(await authorizeCollabDoc("user1", "slides:d1:deck")).toEqual({ allowed: true, readOnly: false });
    });

    it("denies a non-deck page, a trashed deck and a missing page", async () => {
      vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true, canComment: true });
      for (const page of [row({ kind: "FreeForm" }), row({ archivedAt: new Date() }), null]) {
        mockPrisma.page.findUnique.mockResolvedValue(page);
        expect(await authorizeCollabDoc("user1", "slides:d1:deck")).toEqual(denied());
      }
    });

    it("denies other fields of the slides entity", async () => {
      expect(await authorizeCollabDoc("user1", "slides:d1:body")).toEqual(denied());
    });
  });

  describe("partner SOW docs (partnersow:{applicationId}:body)", () => {
    const sow = (over: Record<string, unknown> = {}) => ({
      applicantContactId: "cX",
      partnerOrgId: null,
      sowState: "Shared",
      applicantContact: { memberships: [{ orgId: "org1" }] },
      ...over,
    });
    const asContact = (id: string, orgIds: string[]) =>
      mockPrisma.partnerContact.findUnique.mockResolvedValue({
        id,
        memberships: orgIds.map((orgId) => ({ orgId })),
      });
    const readOnly = { allowed: true, readOnly: true };

    it("rejects when the application is missing", async () => {
      mockPrisma.partnerApplication.findUnique.mockResolvedValue(null);
      expect(await authorizeCollabDoc("user1", "partnersow:app1:body")).toMatchObject(denied());
    });

    it("allows Core, even on a draft", async () => {
      mockPrisma.partnerApplication.findUnique.mockResolvedValue(sow({ sowState: "Draft" }));
      (isCore as any).mockResolvedValue(true);
      expect(await authorizeCollabDoc("user1", "partnersow:app1:body")).toEqual(allowed());
    });

    it("lets the applicant edit once the SOW is shared, with no org", async () => {
      mockPrisma.partnerApplication.findUnique.mockResolvedValue(sow({ applicantContact: { memberships: [] } }));
      asContact("cX", []);
      expect(await authorizeCollabDoc("user1", "partnersow:app1:body")).toEqual(allowed());
    });

    it("keeps an accepted SOW editable by the applicant", async () => {
      mockPrisma.partnerApplication.findUnique.mockResolvedValue(sow({ sowState: "Accepted" }));
      asContact("cX", []);
      expect(await authorizeCollabDoc("user1", "partnersow:app1:body")).toEqual(allowed());
    });

    it("denies every partner while the SOW is a draft, the applicant included", async () => {
      mockPrisma.partnerApplication.findUnique.mockResolvedValue(sow({ sowState: "Draft" }));
      asContact("cX", ["org1"]);
      expect(await authorizeCollabDoc("user1", "partnersow:app1:body")).toMatchObject(denied());
    });

    it("gives a teammate of the applicant read-only access on an unattached application", async () => {
      mockPrisma.partnerApplication.findUnique.mockResolvedValue(sow());
      asContact("cY", ["org1"]);
      expect(await authorizeCollabDoc("user1", "partnersow:app1:body")).toEqual(readOnly);
    });

    it("gives a member of the owning org read-only access", async () => {
      mockPrisma.partnerApplication.findUnique.mockResolvedValue(
        sow({ partnerOrgId: "org2", applicantContact: { memberships: [] } }),
      );
      asContact("cY", ["org2"]);
      expect(await authorizeCollabDoc("user1", "partnersow:app1:body")).toEqual(readOnly);
    });

    it("rejects a partner from another org", async () => {
      mockPrisma.partnerApplication.findUnique.mockResolvedValue(sow({ partnerOrgId: "org1" }));
      asContact("cY", ["org3"]);
      expect(await authorizeCollabDoc("user1", "partnersow:app1:body")).toMatchObject(denied());
    });

    it("rejects non-partner non-Core users", async () => {
      mockPrisma.partnerApplication.findUnique.mockResolvedValue(sow());
      mockPrisma.partnerContact.findUnique.mockResolvedValue(null);
      expect(await authorizeCollabDoc("user1", "partnersow:app1:body")).toMatchObject(denied());
    });
  });

  describe("education offering pages (doc:{pageId}:body, EducationOffering)", () => {
    const eduPage = (over: Record<string, unknown> = {}) => ({
      archivedAt: null,
      workspaceType: "EducationOffering",
      workspaceId: "off1",
      partnerVisible: false,
      studentEditable: false,
      ...over,
    });

    it("allows an assigned instructor", async () => {
      mockPrisma.page.findUnique.mockResolvedValue(eduPage());
      // getPageAccess owns the instructor gate post-merge.
      vi.mocked(getPageAccess).mockResolvedValue({
        canView: true,
        canEdit: true,
        canComment: true,
      });
      expect(await authorizeCollabDoc("user1", "doc:p1:body")).toMatchObject(allowed());
    });

    it("rejects a student on a non-collaborative material page", async () => {
      mockPrisma.page.findUnique.mockResolvedValue(eduPage());
      mockPrisma.educationApplication.findFirst.mockResolvedValue({ id: "app1" });
      expect(await authorizeCollabDoc("user1", "doc:p1:body")).toMatchObject(denied());
      // Never even checks enrollment — the page isn't studentEditable.
      expect(mockPrisma.educationApplication.findFirst).not.toHaveBeenCalled();
    });

    it("allows an enrolled student on a studentEditable page of a live offering", async () => {
      mockPrisma.page.findUnique.mockResolvedValue(eduPage({ studentEditable: true }));
      mockPrisma.educationOffering.findUnique.mockResolvedValue({
        status: "Published",
        closedOutAt: null,
      });
      mockPrisma.educationApplication.findFirst.mockResolvedValue({ id: "app1" });
      // Enrolled students get a writable room even though getPageAccess denies
      // them — that carve-out lives in collabAuth.
      expect(await authorizeCollabDoc("user1", "doc:p1:body")).toMatchObject(allowed());
    });

    it("rejects a non-enrolled user on a studentEditable page", async () => {
      mockPrisma.page.findUnique.mockResolvedValue(eduPage({ studentEditable: true }));
      mockPrisma.educationOffering.findUnique.mockResolvedValue({
        status: "Published",
        closedOutAt: null,
      });
      mockPrisma.educationApplication.findFirst.mockResolvedValue(null);
      expect(await authorizeCollabDoc("user1", "doc:p1:body")).toMatchObject(denied());
    });

    it("gives an enrolled student read-only access once the offering is closed out", async () => {
      mockPrisma.page.findUnique.mockResolvedValue(eduPage({ studentEditable: true }));
      mockPrisma.educationOffering.findUnique.mockResolvedValue({
        status: "Published",
        closedOutAt: new Date(),
      });
      mockPrisma.educationApplication.findFirst.mockResolvedValue({ id: "app1" });
      expect(await authorizeCollabDoc("user1", "doc:p1:body")).toEqual({ allowed: true, readOnly: true });
    });

    it("gives an enrolled student read-only access once the offering is archived", async () => {
      mockPrisma.page.findUnique.mockResolvedValue(eduPage({ studentEditable: true }));
      mockPrisma.educationOffering.findUnique.mockResolvedValue({
        status: "Archived",
        closedOutAt: null,
      });
      mockPrisma.educationApplication.findFirst.mockResolvedValue({ id: "app1" });
      expect(await authorizeCollabDoc("user1", "doc:p1:body")).toEqual({ allowed: true, readOnly: true });
    });

    it("still rejects a non-enrolled user after close-out", async () => {
      mockPrisma.page.findUnique.mockResolvedValue(eduPage({ studentEditable: true }));
      mockPrisma.educationOffering.findUnique.mockResolvedValue({
        status: "Published",
        closedOutAt: new Date(),
      });
      mockPrisma.educationApplication.findFirst.mockResolvedValue(null);
      expect(await authorizeCollabDoc("user1", "doc:p1:body")).toMatchObject(denied());
    });

    it("gives an enrolled student a read-only shared whiteboard once the offering is closed out", async () => {
      mockPrisma.page.findUnique.mockResolvedValue({ ...eduPage({ studentEditable: true }), kind: "Whiteboard" });
      mockPrisma.educationOffering.findUnique.mockResolvedValue({
        status: "Published",
        closedOutAt: new Date(),
      });
      mockPrisma.educationApplication.findFirst.mockResolvedValue({ id: "app1" });
      expect(await authorizeCollabDoc("user1", "whiteboard:p1:canvas")).toEqual({ allowed: true, readOnly: true });
    });
  });

  describe("education submission docs (edusubmission:{id}:content|feedback)", () => {
    const submission = (studentId: string) => ({
      studentId,
      assignment: { offeringId: "off1", session: null },
    });

    it("allows the owning student on their content doc", async () => {
      mockPrisma.educationSubmission.findUnique.mockResolvedValue(submission("user1"));
      mockPrisma.instructorAssignment.findFirst.mockResolvedValue(null);
      expect(await authorizeCollabDoc("user1", "edusubmission:s1:content")).toMatchObject(allowed());
    });

    it("allows the owning student on the room their submission is bound to", async () => {
      mockPrisma.educationSubmission.findUnique.mockResolvedValue(submission("user1"));
      mockPrisma.instructorAssignment.findFirst.mockResolvedValue(null);
      expect(await authorizeCollabDoc("user1", submissionDocRoom("s1"))).toMatchObject(allowed());
      expect(mockPrisma.educationSubmission.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "s1" } }));
    });

    it("makes the student's content doc read-only once the assignment is past due", async () => {
      mockPrisma.educationSubmission.findUnique.mockResolvedValue({
        studentId: "user1",
        assignment: { offeringId: "off1", dueAt: new Date(Date.now() - 60_000), session: null },
      });
      mockPrisma.instructorAssignment.findFirst.mockResolvedValue(null);
      expect(await authorizeCollabDoc("user1", "edusubmission:s1:content")).toEqual({ allowed: true, readOnly: true });
    });

    it("keeps the content doc writable before the due date and with no due date", async () => {
      mockPrisma.instructorAssignment.findFirst.mockResolvedValue(null);
      for (const dueAt of [new Date(Date.now() + 60_000), null]) {
        mockPrisma.educationSubmission.findUnique.mockResolvedValue({
          studentId: "user1",
          assignment: { offeringId: "off1", dueAt, session: null },
        });
        expect(await authorizeCollabDoc("user1", "edusubmission:s1:content")).toEqual({ allowed: true, readOnly: false });
      }
    });

    it("keeps an instructor's access to a past-due content doc", async () => {
      mockPrisma.educationSubmission.findUnique.mockResolvedValue({
        studentId: "student1",
        assignment: { offeringId: "off1", dueAt: new Date(Date.now() - 60_000), session: null },
      });
      mockPrisma.instructorAssignment.findFirst.mockResolvedValue({ id: "ia1" });
      expect(await authorizeCollabDoc("instr1", "edusubmission:s1:content")).toMatchObject({ allowed: true });
    });

    it("rejects a different student on someone else's content doc", async () => {
      mockPrisma.educationSubmission.findUnique.mockResolvedValue(submission("other"));
      mockPrisma.instructorAssignment.findFirst.mockResolvedValue(null);
      expect(await authorizeCollabDoc("user1", "edusubmission:s1:content")).toMatchObject(denied());
    });

    it("denies the student on the feedback doc but allows the instructor", async () => {
      mockPrisma.educationSubmission.findUnique.mockResolvedValue(submission("user1"));
      mockPrisma.instructorAssignment.findFirst.mockResolvedValue(null);
      expect(await authorizeCollabDoc("user1", "edusubmission:s1:feedback")).toMatchObject(denied());

      mockPrisma.instructorAssignment.findFirst.mockResolvedValue({ id: "ia1" });
      expect(await authorizeCollabDoc("instr1", "edusubmission:s1:feedback")).toMatchObject(allowed());
    });

    it("gives an instructor's member-only caller no instructor access to course docs", async () => {
      const db = mockPrisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
      db.educationAssignment = { findUnique: vi.fn().mockResolvedValue({ offeringId: "off1", session: null }) };
      mockPrisma.educationSubmission.findUnique.mockResolvedValue(submission("student1"));
      mockPrisma.educationOffering.findUnique.mockResolvedValue({ id: "off1" });
      mockPrisma.instructorAssignment.findFirst.mockResolvedValue({ id: "ia1" });
      const docs = ["edusubmission:s1:feedback", "edusubmission:s1:content", "eduoffering:off1:description", "eduassignment:a1:instructions"];
      for (const doc of docs) {
        expect(await authorizeCollabDoc("instr1", doc), doc).toMatchObject(allowed());
        expect(await runWithoutElevatedRoles(() => authorizeCollabDoc("instr1", doc)), doc).toMatchObject(denied());
      }
      mockPrisma.educationSubmission.findUnique.mockResolvedValue(submission("instr1"));
      expect(
        await runWithoutElevatedRoles(() => authorizeCollabDoc("instr1", "edusubmission:s1:content")),
      ).toMatchObject(allowed());
    });
  });

  describe("task description docs (task:{id}:description)", () => {
    it("rejects when the task is not found", async () => {
      mockPrisma.task.findUnique.mockResolvedValue(null);
      expect(await authorizeCollabDoc("user1", "task:t1:description")).toMatchObject(denied());
    });

    it("rejects a non-member non-Core user", async () => {
      mockPrisma.task.findUnique.mockResolvedValue({ projectId: "p1" });
      expect(await authorizeCollabDoc("user1", "task:t1:description")).toMatchObject(denied());
    });

    it("allows a member of the task's project", async () => {
      mockPrisma.task.findUnique.mockResolvedValue({ projectId: "p1" });
      (isProjectMember as any).mockResolvedValue(true);
      expect(await authorizeCollabDoc("user1", "task:t1:description")).toEqual(allowed());
      expect(isProjectMember).toHaveBeenCalledWith("user1", "p1");
    });
  });

  describe("epic description docs", () => {
    it("rejects when no epic has that descriptionDocId", async () => {
      mockPrisma.epic.findFirst.mockResolvedValue(null);
      expect(await authorizeCollabDoc("user1", "epic:abc:description")).toMatchObject(denied());
    });

    it("rejects non-leads even when the epic exists", async () => {
      mockPrisma.epic.findFirst.mockResolvedValue({ id: "e1" });
      expect(await authorizeCollabDoc("user1", "epic:abc:description")).toMatchObject(denied());
    });

    it("allows hiring leads when the epic exists", async () => {
      mockPrisma.epic.findFirst.mockResolvedValue({ id: "e1" });
      (isCore as any).mockResolvedValue(true);
      expect(await authorizeCollabDoc("user1", "epic:abc:description")).toEqual(allowed());
    });
  });
});
