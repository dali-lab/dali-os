// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";
import { useIsMobile } from "~/hooks/useIsMobile";

function Probe() {
  return <span>{useIsMobile() ? "narrow" : "wide"}</span>;
}

afterEach(() => vi.unstubAllGlobals());

describe("useIsMobile", () => {
  it("reads the md breakpoint", () => {
    vi.stubGlobal("matchMedia", (media: string) => ({ matches: media === "(max-width: 767px)", media, addEventListener() {}, removeEventListener() {} }));
    expect(renderDom(<Probe />).container.textContent).toBe("narrow");
  });

  it("stays wide where matchMedia does not exist", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(renderDom(<Probe />).container.textContent).toBe("wide");
  });
});
