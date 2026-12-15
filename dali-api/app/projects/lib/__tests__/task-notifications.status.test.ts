import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/projects/lib/project-team.server", () => ({
  resolveProjectTeam: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { resolveProjectTeam } from "~/projects/lib/project-team.server";
import { notifyTaskStatusChanged } from "~/projects/lib/task-notifications.server";

const mockPrisma = prisma as unknown as {
  task: { findUnique: ReturnType<typeof vi.fn> };
};
const mockNotify = notify as unknown as ReturnType<typeof vi.fn>;
const mockMembers = resolveProjectTeam as unknown as ReturnType<
  typeof vi.fn
>;

beforeEach(() => {
  vi.clearAllMocks();
  mockMembers.mockResolvedValue({ memberIds: new Set(["u1", "u2"]) });
});

describe("notifyTaskStatusChanged", () => {
  it("notifies assignees except the actor, with the human status label", async () => {
    mockPrisma.task.findUnique.mockResolvedValue({
      id: "t1",
      title: "Ship it",
      projectId: "p1",
      assignees: [{ userId: "u1" }, { userId: "u2" }],
      project: { name: "DALI OS" },
    });

    await notifyTaskStatusChanged("t1", "u1", "InProgress");

    expect(mockNotify).toHaveBeenCalledTimes(1);
    const call = mockNotify.mock.calls[0][0];
    expect(call.eventType).toBe("task.status_changed");
    expect(call.createdByUserId).toBe("u1");
    expect(call.message.vars).toEqual({
      itemTitle: "Ship it",
      contextName: "DALI OS",
      statusLabel: "In progress",
    });
    expect(call.message.link).toBe("/projects/p1?side=task:t1");
    expect(call.recipients).toEqual([{ userId: "u2" }]);
  });

  it("no-ops when the actor is the only assignee", async () => {
    mockPrisma.task.findUnique.mockResolvedValue({
      id: "t1",
      title: "Ship it",
      projectId: "p1",
      assignees: [{ userId: "u1" }],
      project: { name: "DALI OS" },
    });

    await notifyTaskStatusChanged("t1", "u1", "Done");

    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("no-ops when the task is gone", async () => {
    mockPrisma.task.findUnique.mockResolvedValue(null);

    await notifyTaskStatusChanged("t1", "u1", "Done");

    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("falls back to the raw status when the label is unknown", async () => {
    mockPrisma.task.findUnique.mockResolvedValue({
      id: "t1",
      title: "Ship it",
      projectId: "p1",
      assignees: [{ userId: "u2" }],
      project: { name: "DALI OS" },
    });

    await notifyTaskStatusChanged("t1", "u1", "SomethingNew");

    // An unmapped status passes through as its own label rather than being
    // dropped, so the template still has something to name.
    expect(mockNotify.mock.calls[0][0].message.vars.statusLabel).toBe("SomethingNew");
  });
});

describe("notifications for an alumni outreach card", () => {
  const card = {
    id: "t1",
    title: "Ada Lovelace · Venue scout",
    projectId: "a1",
    assignees: [{ userId: "u1" }, { userId: "u2" }],
    project: { name: "Alumni outreach", kind: "AlumniOutreach" },
  };

  it("links to the Alumni page and uses the outreach status word", async () => {
    mockPrisma.task.findUnique.mockResolvedValue(card);
    await notifyTaskStatusChanged("t1", "u1", "InReview");
    const call = mockNotify.mock.calls[0][0];
    expect(call.message.link).toBe("/core/alumni?side=task:t1");
    expect(call.message.vars.statusLabel).toBe("Replied");
  });
});
