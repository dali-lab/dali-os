import { beforeEach, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    application: { findUnique: vi.fn() },
    domainApplication: { findFirst: vi.fn() },
    formVersion: { findUnique: vi.fn() },
    cycleReviewer: { findFirst: vi.fn() },
  },
}));
vi.mock("../cycle-access.server", () => ({ seesAllCycleDomains: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { openBlindAnswer } from "../blind-answer-link.server";
import { seesAllCycleDomains } from "../cycle-access.server";

const db = prisma as any;
const q = (key: string, type: string, label: string) => ({ key, type, required: false, data: { label } });
const questions = [
  q("work", "file", "Upload a work sample"),
  q("face", "file", "Upload a headshot"),
  q("site", "text", "A link to something you made"),
  q("in", "text", "LinkedIn"),
];
const answers = {
  work: "uploads/u1/ada-lovelace.pdf",
  face: "uploads/u1/ada.png",
  site: "https://example.com/made",
  in: "https://linkedin.com/in/ada",
};
const open = (questionKey: string, source = "general", priorId: string | null = null) =>
  openBlindAnswer({
    viewerId: "reviewer",
    current: { id: "app-1", userId: "u1", applicationCycleId: "cycle-1" },
    priorId,
    source,
    questionKey,
    index: 0,
  });

beforeEach(() => {
  vi.resetAllMocks();
  db.application.findUnique.mockResolvedValue({
    id: "app-1",
    userId: "u1",
    answers,
    applicationFormVersion: { questions },
    statusUpdates: [],
  });
  db.domainApplication.findFirst.mockResolvedValue({
    domainId: "design",
    answers,
    challengeFormVersion: { questions },
    continuedInterestFormVersionId: "fv-1",
    continuedInterestAnswers: answers,
  });
  db.formVersion.findUnique.mockResolvedValue({ questions });
  vi.mocked(seesAllCycleDomains).mockResolvedValue(true);
});

it("opens an upload under a neutral name, and a link", async () => {
  expect(await open("work")).toEqual({ kind: "file", key: answers.work, name: "File-1.pdf" });
  expect(await open("site")).toEqual({ kind: "link", url: answers.site });
});

it.each(["general", "domain~da-1", "continued~da-1"])("never opens an answer blind review hides, in %s", async (source) => {
  expect(await open("work", source)).not.toBeNull();
  expect(await open("face", source)).toBeNull();
  expect(await open("in", source)).toBeNull();
});

it("refuses a domain the reviewer doesn't read", async () => {
  vi.mocked(seesAllCycleDomains).mockResolvedValue(false);
  db.cycleReviewer.findFirst.mockResolvedValue(null);
  expect(await open("work", "domain~da-1")).toBeNull();
});

it("refuses the application under review as its own prior, and still opens an earlier one", async () => {
  vi.mocked(seesAllCycleDomains).mockResolvedValue(false);
  db.cycleReviewer.findFirst.mockResolvedValue(null);
  const sent = (id: string) => ({
    id,
    userId: "u1",
    answers,
    applicationFormVersion: { questions },
    statusUpdates: [{ newStatus: "Submitted", createdAt: new Date("2026-01-01") }],
  });
  db.application.findUnique.mockImplementation(async ({ where }: any) => sent(where.id));
  expect(await open("work", "domain~da-1", "app-1")).toBeNull();
  expect(await open("work", "domain~da-0", "app-0")).toMatchObject({ kind: "file" });
});
