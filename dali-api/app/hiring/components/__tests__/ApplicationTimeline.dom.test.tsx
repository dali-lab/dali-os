// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoutesStub } from "react-router";
import { renderDom } from "~/test-utils/render";

vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn() }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: vi.fn() }) }));

import { ApplicationTimeline, DecisionCard } from "~/hiring/components/ApplicationTimeline";

const card = (draft: { id: string; type: string } | null) => {
  const Stub = createRoutesStub([
    { path: "/", Component: () => createElement(DecisionCard, { domainApplicationId: "da1", draft }) },
  ]);
  return renderDom(createElement(Stub)).container;
};
const buttons = (el: HTMLElement) => [...el.querySelectorAll("button")].map((b) => b.textContent);

describe("ApplicationTimeline", () => {
  it("says what stage a decision is at, who made it and why", () => {
    const { container } = renderDom(
      createElement(ApplicationTimeline, {
        entries: [
          { id: "s", at: "2026-09-12T12:00:00Z", label: "Application submitted", badge: "Application", tone: "active", leadsOnly: false },
          { id: "d", at: "2026-09-21T12:00:00Z", label: "Invited to interview", badge: "Draft", tone: "queued", by: "Mira Chen", detail: "Strong in both reviews", leadsOnly: true },
        ],
      }),
    );
    const rows = [...container.querySelectorAll("li")].map((li) => li.textContent);
    expect(rows[0]).toBe("Application submittedSep 12");
    expect(rows[1]).toBe("Invited to interviewDraft, Mira Chen. Strong in both reviewsSep 21");
  });

  it("says so when nothing has happened", () => {
    expect(renderDom(createElement(ApplicationTimeline, { entries: [] })).container.textContent).toContain("Nothing has happened yet.");
  });
});

describe("DecisionCard", () => {
  it("offers only the move when no draft is waiting", () => {
    expect(buttons(card(null))).not.toContain("Finalize");
  });

  it("names the waiting draft and offers to finalize it", () => {
    const el = card({ id: "d1", type: "Accepted" });
    expect(el.textContent).toContain("Accepted is saved as a draft.");
    expect(buttons(el)).toContain("Finalize");
  });
});
