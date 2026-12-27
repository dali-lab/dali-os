// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderDom } from "~/test-utils/render";
import { DomainQuestionsCard, type DomainQuestionsCardProps } from "~/components/portal/apply/DomainQuestionsCard";
import { domainLock, domainLockNote, type DomainShape } from "~/hiring/lib/apply-sections";
import type { Question } from "~/types";

vi.mock("~/components/doc", () => ({ DocEditor: () => null }));

const q = (key: string, label: string): Question => ({ key, type: "text", required: true, data: { label } }) as Question;
const design: DomainShape = {
  id: "design",
  name: "Design",
  closed: true,
  closeDate: "2026-12-19T17:00:00Z",
  challenges: [{ challengeVersionId: "cv", challengeName: "Logo", description: null, questions: [q("logo", "Your logo")] }],
};

function render(over: Partial<DomainQuestionsCardProps>) {
  renderDom(
    createElement(DomainQuestionsCard, {
      domainId: "design",
      segment: { partId: "domain-design", first: true, questions: [q("logo", "Your logo")] } as never,
      domains: [design],
      hasChallenges: true,
      continuedFrom: {},
      continuedInterest: null,
      continuedAnswers: {},
      domainAnswers: { design: { logo: "My logo" } },
      pickedChallengeByDomain: { design: "cv" },
      lock: null,
      urlChecks: {},
      urlWarnings: {},
      wordCountErrors: {},
      reusing: false,
      stopReusing: vi.fn(),
      toggleDomain: vi.fn(),
      canRemove: true,
      handleChallengePick: vi.fn(),
      setDomainAnswer: vi.fn(),
      setContinuedAnswer: vi.fn(),
      checkUrlField: vi.fn(),
      ...over,
    }),
  );
  return {
    text: document.body.textContent ?? "",
    fields: document.querySelectorAll("input, textarea").length,
    buttons: document.querySelectorAll("button").length,
  };
}

describe("DomainQuestionsCard", () => {
  it("reads a closed, sent domain as under review", () => {
    const card = render({ lock: "inReview" });
    expect(card.text).toMatch(/This part is under review and can't be changed\./);
    expect(card.text).toContain("My logo");
    expect(card.fields).toBe(0);
  });

  it.each(["unsent", "withdrawn"] as const)("never says a domain that is %s is under review", (lock) => {
    const card = render({ lock });
    expect(card.text).not.toContain("under review");
    expect(card.text).toContain(domainLockNote(design, lock));
    expect(card.fields).toBe(0);
  });

  const reused = {
    segment: { partId: "domain-design", first: true, questions: [q("still", "Still interested?")] } as never,
    continuedFrom: { design: "Fall" },
    continuedInterest: { description: null, questions: [q("still", "Still interested?")] },
    continuedAnswers: { design: { still: "Very much" } },
  };

  it("lets an open reused application be answered or started over", () => {
    const card = render(reused);
    expect(card.text).toContain("Start a new application");
    expect(card.fields).toBe(1);
  });

  it("shows a closed reused application without a way to change it", () => {
    const card = render({ ...reused, lock: "inReview" });
    expect(card.text).not.toContain("Start a new application");
    expect(card.text).toContain("Very much");
    expect(card.fields).toBe(0);
    expect(card.buttons).toBe(0);
  });
});

describe("domainLock", () => {
  const sent = { submittedAt: "2026-12-01T00:00:00Z", closureReason: null };
  const picked = { selected: true, reopened: false };
  it.each([
    ["an open domain", { ...design, closed: false }, sent, picked, null],
    ["an open domain they withdrew from", { ...design, closed: false }, { ...sent, closureReason: "WithdrawnByApplicant" }, picked, "withdrawn"],
    ["a domain closed by an acceptance", design, { ...sent, closureReason: "AcceptedElsewhere" }, picked, "acceptedElsewhere"],
    ["a closed domain never picked", design, undefined, { ...picked, selected: false }, "closed"],
    ["a closed, unsent domain", design, { ...sent, submittedAt: null }, picked, "unsent"],
    ["a closed, sent domain", design, sent, picked, "inReview"],
    ["a closed, sent domain on a reopened application", design, sent, { ...picked, reopened: true }, "returning"],
  ] as const)("reads %s", (_, domain, row, application, lock) => {
    expect(domainLock(domain, row, application)).toBe(lock);
  });
});
