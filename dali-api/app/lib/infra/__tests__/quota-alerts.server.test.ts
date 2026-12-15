import { beforeEach, describe, expect, it, vi } from "vitest";
import { fleet, neonProject } from "./fleet-fixture";

const { notify, loadFleet, recipients } = vi.hoisted(() => ({ notify: vi.fn(), loadFleet: vi.fn(), recipients: vi.fn() }));
vi.mock("~/lib/notify.server", () => ({ notify }));
vi.mock("~/partners/lib/partner-notify.server", () => ({ partnerNotifyRecipients: recipients }));
vi.mock("../dashboard.server", () => ({ loadFleet }));

import { notifyQuotaThresholds, quotaDedupKey, quotaMessage } from "../quota-alerts.server";

const now = new Date("2026-12-04T12:00:00Z");

const project = (usedHours: number) =>
  fleet({
    projectId: "p1",
    name: "Custom Tours and More",
    neonOrgId: "org",
    neonProjectIds: ["np-1"],
    neon: {
      orgId: "org",
      projects: [
        neonProject({
          name: "Tours",
          quota: { activeTimeSeconds: null, computeTimeSeconds: 1000 * 3600, writtenDataBytes: null, dataTransferBytes: null, logicalSizeBytes: null },
        }),
      ],
    },
    neonMonthUsage: { "np-1": { computeSeconds: usedHours * 3600, transferBytes: 0 } },
  });

beforeEach(() => {
  vi.resetAllMocks();
  recipients.mockResolvedValue(["u1", "u2"]);
  notify.mockResolvedValue({ inApp: 2, emailed: 0, slackDmed: 0 });
});

describe("notifyQuotaThresholds", () => {
  it("tells every Core member once a database passes 75 percent", async () => {
    loadFleet.mockResolvedValue({ projects: [project(760)] });
    expect(await notifyQuotaThresholds(now)).toBe(1);
    expect(notify).toHaveBeenCalledTimes(1);
    const args = notify.mock.calls[0][0];
    expect(args.eventType).toBe("infra.quota_threshold");
    expect(args.recipients).toEqual([{ userId: "u1" }, { userId: "u2" }]);
    expect(args.message.link).toBe("/projects/p1/infrastructure");
    expect(args.message.dedupKey).toBe("infra-quota:np-1:2026-12:75");
    expect(args.message.vars.itemTitle).toBe("The Tours database is at 75% of its compute limit");
  });

  it("sends the 90 percent alert under its own key", async () => {
    loadFleet.mockResolvedValue({ projects: [project(910)] });
    await notifyQuotaThresholds(now);
    expect(notify.mock.calls[0][0].message.dedupKey).toBe("infra-quota:np-1:2026-12:90");
  });

  it("keys each threshold to the billing month so it fires again next month", () => {
    const a = { neonProjectId: "np-1", threshold: 75 as const };
    expect(quotaDedupKey(a, now)).not.toBe(quotaDedupKey(a, new Date("2027-01-02T00:00:00Z")));
    expect(quotaDedupKey(a, now)).not.toBe(quotaDedupKey({ ...a, threshold: 90 }, now));
  });

  it("does nothing below 75 percent or without Core recipients", async () => {
    loadFleet.mockResolvedValue({ projects: [project(700)] });
    expect(await notifyQuotaThresholds(now)).toBe(0);
    loadFleet.mockResolvedValue({ projects: [project(800)] });
    recipients.mockResolvedValue([]);
    expect(await notifyQuotaThresholds(now)).toBe(0);
    expect(notify).not.toHaveBeenCalled();
  });

  it("counts only alerts that created a notification (a repeated key delivers none)", async () => {
    loadFleet.mockResolvedValue({ projects: [project(800)] });
    notify.mockResolvedValue({ inApp: 0, emailed: 0, slackDmed: 0 });
    expect(await notifyQuotaThresholds(now)).toBe(0);
  });
});

describe("quotaMessage", () => {
  it("says what was used and how to keep the database running", () => {
    const [alert] = [
      { projectId: "p1", projectName: "Tours Co", neonProjectId: "n", databaseName: "Tours", threshold: 90 as const, detail: { share: 0.92, kind: "compute" as const, used: 920, limit: 1000 } },
    ];
    expect(quotaMessage(alert).itemDetail).toBe("Tours Co has used 920 of 1,000 CU-hours this month. Raising the limit before it is reached keeps the database running.");
  });
});
