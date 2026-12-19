import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/hiring/lib/domain-application-write.server", () => ({ updateDomainApplication: vi.fn() }));
vi.mock("~/hiring/lib/application-lock.server", () => ({ applicationLock: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { updateDomainApplication } from "~/hiring/lib/domain-application-write.server";
import { applicationLock } from "~/hiring/lib/application-lock.server";
import { syncApplicationToLatestForms } from "~/hiring/lib/latest-form-version.server";
import { answersForQuestions } from "~/hiring/lib/form-version-answers";

const db = prisma as any;
const q = (key: string) => ({ key, type: "text", required: false, data: { label: key } });
const cycle = { id: "c1", applicationFormId: "gen-form", closeDate: null };
const da = (over: Record<string, unknown> = {}) => ({
  id: "da1",
  domainId: "d1",
  selected: true,
  continuedFromId: null,
  answers: { keep: "a", drop: "b" },
  challengeFormVersionId: "ch-v1",
  challengeFormVersion: { formId: "ch-form" },
  ...over,
});
const sync = () => syncApplicationToLatestForms({ applicationId: "app1", cycle, actorId: "u1" });

beforeEach(() => {
  vi.clearAllMocks();
  db.application = {
    findUnique: vi.fn().mockResolvedValue({
      answers: { name: "Ada", removed: "x" },
      applicationFormVersionId: "gen-v1",
      domainApplications: [da()],
    }),
    update: vi.fn(),
  };
  db.formVersion = {
    findFirst: vi.fn(async ({ where }: any) =>
      where.formId === "gen-form"
        ? { id: "gen-v2", questions: [q("name"), q("new")] }
        : { id: "ch-v2", questions: [q("keep")] },
    ),
  };
  vi.mocked(applicationLock).mockResolvedValue({ closedDomainIds: new Set(), frozenDaIds: new Set(), generalFrozen: false });
});

describe("syncApplicationToLatestForms", () => {
  it("moves the general form and each challenge to its latest version, keeping answers to questions that remain", async () => {
    await sync();
    expect(db.application.update).toHaveBeenCalledWith({
      where: { id: "app1" },
      data: { applicationFormVersionId: "gen-v2", answers: { name: "Ada" } },
    });
    expect(updateDomainApplication).toHaveBeenCalledWith({
      id: "da1",
      data: { challengeFormVersionId: "ch-v2", answers: { keep: "a" } },
      change: "challenge_changed",
      cycleId: "c1",
      actorId: "u1",
      request: undefined,
    });
  });

  it("writes nothing when everything is already on the latest version", async () => {
    db.application.findUnique.mockResolvedValue({
      answers: {},
      applicationFormVersionId: "gen-v2",
      domainApplications: [da({ challengeFormVersionId: "ch-v2" })],
    });
    await sync();
    expect(db.application.update).not.toHaveBeenCalled();
    expect(updateDomainApplication).not.toHaveBeenCalled();
  });

  it("leaves answers under review and reused waitlisted answers on the version they were written against", async () => {
    db.application.findUnique.mockResolvedValue({
      answers: {},
      applicationFormVersionId: "gen-v1",
      domainApplications: [da(), da({ id: "da2", domainId: "d2", continuedFromId: "wl" })],
    });
    vi.mocked(applicationLock).mockResolvedValue({ closedDomainIds: new Set(["d1"]), frozenDaIds: new Set(["da1"]), generalFrozen: true });
    await sync();
    expect(db.application.update).not.toHaveBeenCalled();
    expect(updateDomainApplication).not.toHaveBeenCalled();
  });

  it("does nothing for a missing application", async () => {
    db.application.findUnique.mockResolvedValue(null);
    await sync();
    expect(applicationLock).not.toHaveBeenCalled();
  });
});

describe("answersForQuestions", () => {
  it("keeps only answers whose question still exists", () => {
    expect(answersForQuestions({ a: "1", b: "2" }, [q("a"), q("c")] as never)).toEqual({ a: "1" });
    expect(answersForQuestions(null, [q("a")] as never)).toEqual({});
  });
});
