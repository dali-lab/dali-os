import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ resolveGroupMembers: vi.fn() }));
vi.mock("~/lib/groups.server", () => ({ resolveGroupMembers: m.resolveGroupMembers }));

import { cardHolderIds } from "../card-holders.server";

beforeEach(() => vi.clearAllMocks());

describe("cardHolderIds", () => {
  it("lists the owner, the holders and each group's members once", async () => {
    m.resolveGroupMembers.mockImplementation(async (id: string) => (id === "g1" ? ["h1", "m1"] : ["m2", "owner"]));
    const ids = await cardHolderIds({ ownerId: "owner", holderIds: ["h1"], holderGroupIds: ["g1", "g2"] });
    expect(ids).toEqual(["owner", "h1", "m1", "m2"]);
  });
  it("is just the owner for a card with no holders", async () => {
    expect(await cardHolderIds({ ownerId: "owner", holderIds: [], holderGroupIds: [] })).toEqual(["owner"]);
    expect(m.resolveGroupMembers).not.toHaveBeenCalled();
  });
});
