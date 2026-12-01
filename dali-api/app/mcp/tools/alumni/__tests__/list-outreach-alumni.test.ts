import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { task: { findMany: vi.fn() } } }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { McpForbiddenError, McpInvalidError } from "../../../errors";
import { audienceAllows, toolAnnotations } from "../../../tool-policy";
import { REGISTRY_TOOLS } from "../../../registry";
import { ALUMNI_TOOLS } from "..";
import { LIST_OUTREACH_ALUMNI_TOOL, runListOutreachAlumni } from "../list-outreach-alumni";

const findMany = prisma.task.findMany as unknown as ReturnType<typeof vi.fn>;
const ctx = { user: { id: "u1" }, scopes: ["mcp:read"], request: new Request("http://x") } as never;

const card = (over = {}) => ({
  id: "t1",
  status: "InProgress",
  archivedAt: null,
  lastContactedAt: new Date(Date.now() - 12 * 86_400_000),
  alum: { id: "a1", firstName: "Ada", lastName: "Lovelace", classYear: 2019, email: "ada@example.edu" },
  epic: { id: "e1", title: "Spring panel" },
  story: { id: "s1", title: "Panelist" },
  assignees: [{ user: { id: "u2", firstName: "Grace", lastName: "Hopper" } }],
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(isCore).mockResolvedValue(true);
  findMany.mockResolvedValue([card()]);
});

describe("list_outreach_alumni", () => {
  it("is a read tool behind the alumni-outreach flag, Core-only, and registered", () => {
    expect(LIST_OUTREACH_ALUMNI_TOOL.requiredScope).toBe("mcp:read");
    const tool = ALUMNI_TOOLS.find((t) => t.def.name === "list_outreach_alumni");
    expect(tool?.featureFlag).toBe("alumni-outreach");
    expect(REGISTRY_TOOLS).toContain(tool);
    expect(audienceAllows("list_outreach_alumni", { isCore: false } as never)).toBe(false);
    expect(audienceAllows("list_outreach_alumni", { isCore: true } as never)).toBe(true);
    expect(toolAnnotations(LIST_OUTREACH_ALUMNI_TOOL as never)).toEqual({ readOnlyHint: true });
  });

  it("refuses a caller who is not Core without querying", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    await expect(runListOutreachAlumni(ctx, {})).rejects.toBeInstanceOf(McpForbiddenError);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("returns the card with outreach labels, owner and days since email, and no addresses", async () => {
    const out = await runListOutreachAlumni(ctx, {});
    expect(out.cards).toEqual([
      {
        id: "t1",
        alum: { id: "a1", name: "Ada Lovelace", classYear: 2019 },
        initiative: { id: "e1", title: "Spring panel" },
        role: { id: "s1", title: "Panelist" },
        status: "Asked",
        owner: { id: "u2", name: "Grace Hopper" },
        archived: false,
        lastContactedAt: expect.any(String),
        daysSinceEmail: 12,
      },
    ]);
    expect(JSON.stringify(out)).not.toContain("@example.edu");
  });

  it("reads only the outreach board, unarchived by default", async () => {
    await runListOutreachAlumni(ctx, {});
    expect(findMany.mock.calls[0]![0].where).toEqual({
      project: { kind: "AlumniOutreach" },
      alumId: { not: null },
      archivedAt: null,
    });
  });

  it("maps each filter, and includes archived cards on request", async () => {
    await runListOutreachAlumni(ctx, {
      initiativeId: "e1",
      status: "replied",
      ownerId: "u2",
      alumId: "a1",
      includeArchived: true,
    });
    expect(findMany.mock.calls[0]![0].where).toEqual({
      project: { kind: "AlumniOutreach" },
      alumId: "a1",
      epicId: "e1",
      status: "InReview",
      assignees: { some: { userId: "u2" } },
    });
  });

  it("rejects a status that is not an outreach label, including backlog", async () => {
    await expect(runListOutreachAlumni(ctx, { status: "backlog" })).rejects.toBeInstanceOf(McpInvalidError);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("reports a card with no owner or email date as null", async () => {
    findMany.mockResolvedValue([card({ assignees: [], lastContactedAt: null, status: "Todo" })]);
    const out = await runListOutreachAlumni(ctx, {});
    expect(out.cards[0]).toMatchObject({ owner: null, lastContactedAt: null, daysSinceEmail: null, status: "Not asked" });
  });

  it("pages the results", async () => {
    findMany.mockResolvedValue([card({ id: "a" }), card({ id: "b" })]);
    const out = await runListOutreachAlumni(ctx, { limit: 1 });
    expect(out.cards.map((c) => c.id)).toEqual(["a"]);
    expect(out.page.hasMore).toBe(true);
  });
});
