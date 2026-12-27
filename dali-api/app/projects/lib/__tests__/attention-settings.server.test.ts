import { beforeEach, describe, expect, it, vi } from "vitest";

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("~/lib/db.server", () => ({ prisma: { scheduledJob: { findUnique } } }));

import { attentionSettings } from "../attention-settings.server";

describe("attentionSettings", () => {
  beforeEach(() => findUnique.mockReset());

  it("reads the task-sprints row", async () => {
    findUnique.mockResolvedValue({ settings: { inProgressQuietDays: 8, carrySprints: 2 } });
    await expect(attentionSettings()).resolves.toEqual({ inProgressQuietDays: 8, inReviewQuietDays: 5, carrySprints: 2 });
    expect(findUnique).toHaveBeenCalledWith({ where: { name: "task-sprints" }, select: { settings: true } });
  });

  it("uses the defaults when the job row does not exist yet", async () => {
    findUnique.mockResolvedValue(null);
    await expect(attentionSettings()).resolves.toEqual({ inProgressQuietDays: 10, inReviewQuietDays: 5, carrySprints: 3 });
  });
});
