import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/forms/lib/answer-rows.server", () => ({ buildAnswerLabelMaps: vi.fn() }));

import { buildAnswerLabelMaps } from "~/forms/lib/answer-rows.server";
import { applicationReferenceLabels } from "~/hiring/lib/application-reference-labels.server";

const refQ = { key: "project", type: "reference", required: false, data: { label: "Project", referenceSource: "projects:all" } };
const textQ = { key: "essay", type: "textarea", required: false, data: { label: "Essay" } };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(buildAnswerLabelMaps).mockImplementation(async (_q, sets) => {
    const id = (sets[0] as Record<string, string>).project;
    return new Map([["project", new Map([[id, `Name of ${id}`]])]]);
  });
});

describe("applicationReferenceLabels", () => {
  it("merges labels from the general, challenge and continued interest answers", async () => {
    const labels = await applicationReferenceLabels({
      answers: { project: "p1" },
      generalChallengeVersion: { questions: [refQ] },
      domainApplications: [
        {
          answers: { project: "p2" },
          challengeVersion: { questions: [refQ] },
          continuedInterest: { questions: [refQ], answers: { project: "p3" } },
        },
      ],
    });
    expect(labels).toEqual({ p1: "Name of p1", p2: "Name of p2", p3: "Name of p3" });
  });

  it("skips question sets with no reference question and tolerates missing parts", async () => {
    expect(
      await applicationReferenceLabels({
        answers: { essay: "x" },
        generalChallengeVersion: { questions: [textQ] },
        domainApplications: [{ answers: null, challengeVersion: null }],
      }),
    ).toEqual({});
    expect(buildAnswerLabelMaps).not.toHaveBeenCalled();
  });
});
