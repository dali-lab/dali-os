import { beforeEach, describe, expect, it, vi } from "vitest";
import type { JourneyContent } from "~/journeys/lib/types";

const state = vi.hoisted(() => ({ draft: null as unknown as JourneyContent }));
const server = vi.hoisted(() => ({
  resolveJourneyViewer: vi.fn(),
  editDraft: vi.fn(),
}));
const studioServer = vi.hoisted(() => ({ listReviewIds: vi.fn(), loadReviewEntries: vi.fn(), reviewSubmission: vi.fn() }));

vi.mock("~/journeys/lib/journeys.server", () => server);
vi.mock("~/journeys/lib/studio.server", () => studioServer);
vi.mock("~/lib/db.server", () => ({ prisma: { onboardingJourney: { findUnique: vi.fn(async () => ({ domain: { code: "UIUX" } })) } } }));
vi.mock("~/collab/blocknote-server", () => ({
  markdownToBlocks: vi.fn(async (md: string) => [{ type: "heading", content: [{ type: "text", text: md, styles: {} }], children: [] }]),
  blocksToMarkdown: vi.fn(async () => "### Why\nBecause"),
}));

import { GET_JOURNEY_REVIEW, LIST_JOURNEY_REVIEWS, REVIEW_JOURNEY_SUBMISSION, SET_JOURNEY_STUDIO_LAB } from "../manage-studio";
import { mod } from "~/journeys/lib/__tests__/fixtures";
import { createLab } from "~/journeys/lib/journey-edit";

const request = new Request("http://x");
const ctx = { user: { id: "me" }, scopes: ["mcp:write"], request } as never;

beforeEach(() => {
  vi.clearAllMocks();
  state.draft = { title: "J", description: "", modules: [mod("a"), mod("b", [], { lab: createLab() })] };
  server.resolveJourneyViewer.mockResolvedValue({ id: "me", isCore: false, isInstructor: false, leadDomainIds: [] });
  server.editDraft.mockImplementation(async (_v, id, edit) => {
    state.draft = JSON.parse(JSON.stringify(await edit(state.draft)));
    return { ok: true, draft: { id, ...state.draft }, version: "v2" };
  });
});

describe("set_journey_studio_lab", () => {
  it("sets a whiteboard lab, filling in ids", async () => {
    await SET_JOURNEY_STUDIO_LAB.run(ctx, {
      journeyId: "j",
      moduleId: "a",
      lab: {
        kind: "canvas",
        title: "Critique",
        criteria: [{ label: "Pin 2 problems", mode: "auto", rule: { kind: "hotspots", min: 2 } }, { label: "Mentor", mode: "mentor" }],
        canvas: { items: [{ type: "sticky", x: 0, y: 0, text: "Start" }], hotspots: [{ label: "A", x: 0, y: 0, width: 10, height: 10 }, { label: "B", x: 20, y: 0, width: 10, height: 10 }] },
      },
    });
    const studio = state.draft.modules[0].studio!;
    expect(studio.criteria.map((c) => c.id.startsWith("crit-"))).toEqual([true, true]);
    expect(studio.canvas?.hotspots).toHaveLength(2);
    expect(studio.canvas?.items[0].id).toMatch(/^item-/);
  });

  it("turns a Markdown template into the document lab's starting document", async () => {
    await SET_JOURNEY_STUDIO_LAB.run(ctx, { journeyId: "j", moduleId: "a", lab: { kind: "document", title: "Ticket", criteria: [{ label: "x", mode: "self" }], documentTemplateMarkdown: "### Why" } });
    expect(JSON.stringify(state.draft.modules[0].studio?.document?.template)).toContain("### Why");
  });

  it("rejects bad rules and a module that already has a code lab", async () => {
    await expect(
      SET_JOURNEY_STUDIO_LAB.run(ctx, { journeyId: "j", moduleId: "a", lab: { kind: "canvas", title: "x", criteria: [{ label: "x", mode: "auto", rule: { kind: "nope" } }] } }),
    ).rejects.toThrow(/couldn't be read/);
    await expect(
      SET_JOURNEY_STUDIO_LAB.run(ctx, { journeyId: "j", moduleId: "b", lab: { kind: "canvas", title: "x", criteria: [] } }),
    ).rejects.toThrow(/code lab/);
  });

  it("removes the lab", async () => {
    await SET_JOURNEY_STUDIO_LAB.run(ctx, { journeyId: "j", moduleId: "a", lab: { kind: "canvas", title: "x", criteria: [] } });
    await SET_JOURNEY_STUDIO_LAB.run(ctx, { journeyId: "j", moduleId: "a", remove: true });
    expect(state.draft.modules[0].studio).toBeUndefined();
  });
});

describe("journey review tools", () => {
  const studio = {
    kind: "canvas" as const,
    title: "Critique",
    brief: "",
    criteria: [{ id: "m", label: "Mentor", mode: "mentor" as const }],
    canvas: { items: [], hotspots: [{ id: "h", label: "Title", x: 0, y: 0, width: 50, height: 50 }] },
  };
  const entry = (status: string) => ({
    submission: {
      id: `sub-${status}`,
      status,
      work: { items: [{ id: "p", type: "pin", x: 10, y: 10, text: "Contrast" }, { id: "s", type: "sticky", x: 0, y: 0, fromStarter: true }] },
      selfChecks: {},
      mentorChecks: {},
      mentorNote: null,
      reviewerName: null,
      submittedAt: null,
      reviewedAt: null,
    },
    studio,
    learner: { id: "l", name: "Theo", photoUrl: null },
    moduleTitle: "Critique",
    journeyTitle: "Design",
    labHref: "/x",
  });

  const entries = [entry("submitted"), entry("approved")];
  beforeEach(() => {
    studioServer.listReviewIds.mockImplementation(async (_v, status) =>
      entries.filter((e) => (e.submission.status === "submitted") === (status === "waiting")).map((e) => e.submission.id),
    );
    studioServer.loadReviewEntries.mockImplementation(async (_v, ids: string[]) =>
      ids.flatMap((id) => entries.filter((e) => e.submission.id === id)),
    );
  });

  it("lists waiting work by default, and reviewed work on request", async () => {
    const waiting = (await LIST_JOURNEY_REVIEWS.run(ctx, {})) as { submissions: { submissionId: string }[] };
    expect(waiting.submissions.map((s) => s.submissionId)).toEqual(["sub-submitted"]);
    const done = (await LIST_JOURNEY_REVIEWS.run(ctx, { status: "reviewed" })) as { submissions: { submissionId: string }[] };
    expect(done.submissions.map((s) => s.submissionId)).toEqual(["sub-approved"]);
    expect(studioServer.listReviewIds).toHaveBeenCalledWith(expect.anything(), "reviewed");
  });

  it("pages the list with the cursor and loads only the page's entries", async () => {
    const ids = ["a", "b", "c"];
    studioServer.listReviewIds.mockResolvedValue(ids);
    studioServer.loadReviewEntries.mockImplementation(async (_v, page: string[]) =>
      page.map((id) => ({ ...entry("submitted"), submission: { ...entry("submitted").submission, id } })),
    );
    const first = (await LIST_JOURNEY_REVIEWS.run(ctx, { limit: 2 })) as any;
    expect(studioServer.loadReviewEntries).toHaveBeenLastCalledWith(expect.anything(), ["a", "b"]);
    expect(first.page).toMatchObject({ hasMore: true, total: 3 });
    const second = (await LIST_JOURNEY_REVIEWS.run(ctx, { limit: 2, cursor: first.page.nextCursor })) as any;
    expect(second.submissions.map((s: any) => s.submissionId)).toEqual(["c"]);
    expect(second.page).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it("gets a submission by id even when it is not on the first page of the list", async () => {
    const out = (await GET_JOURNEY_REVIEW.run(ctx, { submissionId: "sub-approved" })) as Record<string, unknown>;
    expect(studioServer.loadReviewEntries).toHaveBeenCalledWith(expect.anything(), ["sub-approved"]);
    expect(studioServer.listReviewIds).not.toHaveBeenCalled();
    expect(out.submissionId).toBe("sub-approved");
  });

  it("reports a missing submission", async () => {
    studioServer.loadReviewEntries.mockResolvedValue([]);
    await expect(GET_JOURNEY_REVIEW.run(ctx, { submissionId: "nope" })).rejects.toThrow(/not found/);
  });

  it("describes the learner's own board items and found problem areas", async () => {
    const out = (await GET_JOURNEY_REVIEW.run(ctx, { submissionId: "sub-submitted" })) as Record<string, unknown>;
    expect(out.work).toEqual([{ type: "pin", color: undefined, text: "Contrast", x: 10, y: 10 }]);
    expect(out.hotspots).toEqual([{ label: "Title", found: true }]);
  });

  it("passes a review through to the server", async () => {
    studioServer.reviewSubmission.mockResolvedValue({ ok: true });
    await REVIEW_JOURNEY_SUBMISSION.run(ctx, { submissionId: "sub-submitted", decision: "approved", mentorChecks: { m: true } });
    expect(studioServer.reviewSubmission).toHaveBeenCalledWith(expect.anything(), "sub-submitted", { mentorChecks: { m: true }, note: "", decision: "approved" }, request);
  });

  it("reads with mcp:read and reviews with mcp:write", () => {
    expect(LIST_JOURNEY_REVIEWS.def.requiredScope).toBe("mcp:read");
    expect(GET_JOURNEY_REVIEW.def.requiredScope).toBe("mcp:read");
    expect(REVIEW_JOURNEY_SUBMISSION.def.requiredScope).toBe("mcp:write");
    expect(REVIEW_JOURNEY_SUBMISSION.def.inputSchema.required).toEqual(["submissionId", "decision"]);
  });

  it("maps a refused review to an MCP error", async () => {
    studioServer.reviewSubmission.mockResolvedValue({ ok: false, status: 400, error: "Tick every review item to approve." });
    await expect(REVIEW_JOURNEY_SUBMISSION.run(ctx, { submissionId: "x", decision: "approved" })).rejects.toThrow(/Tick every/);
  });
});
