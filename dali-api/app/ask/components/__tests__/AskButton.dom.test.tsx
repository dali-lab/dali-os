// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";

vi.mock("../load-ask-panel", () => ({ loadAskPanel: vi.fn() }));
vi.mock("../use-ask", () => ({
  useOpenAsk: () => ({ isOpen: false, toggle: vi.fn() }),
  useAskShortcut: vi.fn(),
}));

import { AskButton } from "../AskButton";

describe("AskButton", () => {
  it("keeps its name for screen readers but shows only the icon on phones", () => {
    const { container } = renderDom(<AskButton />);
    const button = container.querySelector("button")!;
    expect(button.textContent).toBe("Ask");
    expect(button.querySelector("span")!.className).toBe("max-md:sr-only");
    expect(button.className).toContain("max-md:w-os-pagebar-btn");
    expect(button.className).toContain("touch:min-w-[40px]");
  });
});
