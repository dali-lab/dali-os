import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));

import { notify } from "~/lib/notify.server";
import { remindMemberCe } from "../ce-credits.server";

describe("remindMemberCe", () => {
  it("sends the CE credit reminder to one member, linked to their credit", async () => {
    await remindMemberCe({ userId: "u1", termId: "t1", termCode: "26S", actorId: "core1" });
    expect(notify).toHaveBeenCalledWith({
      eventType: "education.ce_reminder",
      createdByUserId: "core1",
      message: { vars: { itemTitle: "26S" } },
      recipients: [{ userId: "u1", link: "/education/ce-credit?term=t1" }],
    });
  });
});
