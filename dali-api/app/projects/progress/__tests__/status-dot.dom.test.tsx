// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { StatusDot } from "../PropertyChip";

describe("StatusDot", () => {
  it("draws a status in the color of its meaning", () => {
    expect(renderToStaticMarkup(<StatusDot status="InReview" />)).toContain("bg-os-dot-waiting");
  });

  it("is grey when the status is not known", () => {
    expect(renderToStaticMarkup(<StatusDot status={null} />)).toContain("bg-os-dot-unset");
  });
});
