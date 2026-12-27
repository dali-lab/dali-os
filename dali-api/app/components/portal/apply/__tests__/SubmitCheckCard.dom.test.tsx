// @vitest-environment jsdom
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { click, getButton, renderDom } from "~/test-utils/render";
import { SubmitCheckCard } from "../SubmitCheckCard";
import type { ApplyIssue, SubmitPlan } from "~/hiring/lib/apply-check";

const plan: SubmitPlan = { sendIds: ["eng"], leftOut: ["Design"], label: "Submit Engineering", summary: "1 answer is missing.", blocked: null };
const issue: ApplyIssue = { key: "folio", part: "Design", partId: "domain-des", label: "Link to your portfolio", kind: "missing" };

describe("SubmitCheckCard", () => {
  it("lists what is missing with a way to each question, and sends what the button names", () => {
    const onGoTo = vi.fn();
    const onSubmit = vi.fn();
    renderDom(createElement(SubmitCheckCard, { plan, issues: [issue], onGoTo, onSubmit, pending: false }));
    expect(document.body.textContent).toContain("Design: Link to your portfolio");
    click(document.querySelector('[aria-label="Go to question: Link to your portfolio"]') as HTMLElement);
    expect(onGoTo).toHaveBeenCalledWith(issue);
    click(getButton(document.body, "Submit Engineering"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("holds the button while nothing can be sent", () => {
    const onSubmit = vi.fn();
    renderDom(
      createElement(SubmitCheckCard, {
        plan: { ...plan, sendIds: [], label: "Submit application", blocked: "Finish the answers listed here first" },
        issues: [{ ...issue, kind: "too-long" }],
        onGoTo: vi.fn(),
        onSubmit,
        pending: false,
      }),
    );
    expect(document.body.textContent).toContain("(over the word limit)");
    click(getButton(document.body, "Submit application"));
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
