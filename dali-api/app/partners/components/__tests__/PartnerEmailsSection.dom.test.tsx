// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PartnerEmailsSection } from "../PartnerEmailsSection";

vi.setSystemTime(new Date("2026-12-20T16:00:00Z"));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const EMAILS = [
  { id: "new", subject: "Newest note", body: "Line one\nLine two", sentAt: "2026-11-10T15:00:00Z", fromName: "Ada Lovelace" },
  { id: "old", subject: "Older note", body: "Old body", sentAt: "2026-11-02T15:00:00Z", fromName: null },
];

async function mount(emails = EMAILS, replyTo: string | null = "ada@dali.example") {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(PartnerEmailsSection, { emails, replyTo })));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("PartnerEmailsSection", () => {
  it("renders nothing without emails", async () => {
    await mount([]);
    expect(container.textContent).toBe("");
  });

  it("expands the newest email and collapses older ones", async () => {
    await mount();
    expect(container.textContent).toContain("Line one");
    expect(container.textContent).not.toContain("Old body");
    expect(container.textContent).toContain("Ada Lovelace · Nov 10");
  });

  it("expands an older email on click", async () => {
    await mount();
    const toggle = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Older note"))!;
    await act(async () => toggle.click());
    expect(container.textContent).toContain("Old body");
  });

  it("keeps line breaks in the body", async () => {
    await mount();
    expect(container.querySelector("p")!.className).toContain("whitespace-pre-wrap");
  });

  it("offers a reply link to the DALI contact with a Re: subject", async () => {
    await mount();
    const a = container.querySelector<HTMLAnchorElement>("a")!;
    expect(a.textContent).toBe("Reply by email");
    expect(a.getAttribute("href")).toBe("mailto:ada@dali.example?subject=Re%3A%20Newest%20note");
  });

  it("omits the reply link without a contact", async () => {
    await mount(EMAILS, null);
    expect(container.querySelector("a")).toBeNull();
  });
});
