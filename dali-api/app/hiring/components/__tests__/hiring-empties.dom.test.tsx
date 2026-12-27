// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { renderDom } from "~/test-utils/render";
import { ConfidentialityGate } from "../ConfidentialityGate";
import { ReviewsView } from "../my-work/ReviewsView";
import { delibColumnLabel } from "~/hiring/lib/cycle-timeline";

vi.mock("react-router", async (original) => ({
  ...(await original<typeof import("react-router")>()),
  useRevalidator: () => ({ revalidate: vi.fn() }),
}));

describe("hiring first-use and gate messages", () => {
  it("shows a drawing when a reviewer has nothing to review", () => {
    const { container } = renderDom(<ReviewsView reviews={[]} showCycle={false} emailEngagement={{}} />);
    expect(container.querySelector(".os-empty-art")).not.toBeNull();
    expect(container.textContent).toContain("No applications to review yet");
  });

  it("asks for a signature in a notice that comes back to the page", () => {
    const { container } = renderDom(
      <MemoryRouter>
        <ConfidentialityGate cycleId="c1" reason="unsigned" next="/hiring?view=reviews" />
      </MemoryRouter>,
    );
    const link = container.querySelector("[data-notice] a")!;
    expect(link.getAttribute("href")).toBe("/hiring/cycles/c1/confidentiality?next=%2Fhiring%3Fview%3Dreviews");
  });

  it("offers nothing to sign when the cycle has no agreement", () => {
    const { container } = renderDom(
      <MemoryRouter>
        <ConfidentialityGate cycleId="c1" reason="no_agreement" cycleName="26F" />
      </MemoryRouter>,
    );
    expect(container.querySelector('[data-notice="warning"]')!.textContent).toContain("26F is hidden");
    expect(container.querySelector("a")).toBeNull();
  });

  it("words the undecided column in sentence case", () => {
    expect(delibColumnLabel("No Decision")).toBe("No decision");
    expect(delibColumnLabel("Waitlist")).toBe("Waitlist");
  });
});
