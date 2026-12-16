import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/forms/lib/reference-sources", () => ({ resolveReferenceOptions: vi.fn() }));

import { validateAnswers } from "~/forms/lib/public-form";
import { resolveReferenceOptions } from "~/forms/lib/reference-sources";
import type { Question } from "~/types";

const bid: Question = {
  key: "bid1",
  type: "reference",
  required: true,
  data: { label: "First choice", referenceSource: "projects:need-my-roles-in-term", referenceTermId: "t27w" },
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(resolveReferenceOptions).mockResolvedValue([{ value: "arvr-project", label: "Holo" }]);
});

describe("a bid limited to projects that need the member's roles", () => {
  it("accepts a project that needs one of the member's roles, resolved for that member and term", async () => {
    expect(await validateAnswers([bid], { bid1: "arvr-project" }, "u1")).toBeNull();
    expect(resolveReferenceOptions).toHaveBeenCalledWith("projects:need-my-roles-in-term", { userId: "u1", termId: "t27w" });
  });

  it("rejects a project outside the member's roles, even if the client offered it", async () => {
    const claimed = {
      ...bid,
      data: { ...bid.data, referenceOptions: [{ value: "fullstack-project", label: "Web app" }] },
    };
    const res = await validateAnswers([claimed], { bid1: "fullstack-project" }, "u1");
    expect(res).toMatchObject({ status: 400 });
  });

  it("keeps a stored pick that no longer qualifies when editing other answers", async () => {
    expect(
      await validateAnswers([bid], { bid1: "fullstack-project" }, "u1", { bid1: "fullstack-project" }),
    ).toBeNull();
  });
});
