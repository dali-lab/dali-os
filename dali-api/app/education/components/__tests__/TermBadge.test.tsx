import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));

import { TermBadge } from "../OfferingCard";

describe("TermBadge", () => {
  it("shows the term code", () => {
    expect(renderToStaticMarkup(<TermBadge code="25F" />)).toContain(">25F<");
  });

  it("renders nothing without a term", () => {
    expect(renderToStaticMarkup(<TermBadge code={null} />)).toBe("");
    expect(renderToStaticMarkup(<TermBadge code={undefined} />)).toBe("");
  });
});
