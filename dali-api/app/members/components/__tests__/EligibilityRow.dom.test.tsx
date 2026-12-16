// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { EligibilityRow } from "~/members/components/MemberProfileView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const eligibility = (level: string) =>
  ({ id: "e1", level, domain: { id: "d1", displayName: "Engineering" } }) as never;
const LEVELS = ["P1", "P2", "P3"] as const;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mount(level: string, canManage = true, extra: Record<string, unknown> = {}) {
  const action = vi.fn(async ({ request }: { request: Request }) => {
    const fd = await request.formData();
    return { intent: fd.get("intent"), level: fd.get("level") };
  });
  const seen: Array<{ intent: unknown; level: unknown }> = [];
  const record = async (args: { request: Request }) => {
    const out = await action(args);
    seen.push(out);
    return out;
  };
  const Stub = createRoutesStub([
    {
      path: "/",
      action: record,
      Component: () =>
        createElement(DialogProvider, null, createElement(EligibilityRow, { eligibility: eligibility(level), canManage, allowedLevels: LEVELS, ...extra })),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/"] }));
  });
  return seen;
}

const button = (label: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === label) as HTMLButtonElement | undefined;

describe("EligibilityRow", () => {
  it("hides the level controls on your own profile, even for Core", async () => {
    await mount("P2", true, { isSelf: true });
    expect(button("Promote")).toBeUndefined();
    expect(button("Demote")).toBeUndefined();
    expect(button("Remove")).toBeUndefined();
  });

  it("shows the level with promote, demote and remove buttons for Core", async () => {
    await mount("P2");
    expect(container.textContent).toContain("P2");
    expect(button("Promote")!.disabled).toBe(false);
    expect(button("Demote")!.disabled).toBe(false);
    expect(button("Remove")).toBeDefined();
  });

  it("disables demote at the lowest level and promote at the highest", async () => {
    await mount("P1");
    expect(button("Demote")!.disabled).toBe(true);
    act(() => root.unmount());
    container.remove();
    await mount("P3");
    expect(button("Promote")!.disabled).toBe(true);
  });

  it("promotes one level at a time", async () => {
    const seen = await mount("P2");
    await act(async () => button("Promote")!.click());
    expect(seen).toEqual([{ intent: "set-eligibility-level", level: "P3" }]);
  });

  it("shows only the level to viewers who cannot manage it", async () => {
    await mount("P2", false);
    expect(container.textContent).toContain("P2");
    expect(button("Promote")).toBeUndefined();
    expect(button("Remove")).toBeUndefined();
  });
});

describe("EligibilityRow level ladder", () => {
  it("shows the ladder without a separate Level N of 3 label", async () => {
    await mount("P2", false);
    expect(container.textContent).not.toContain("Level 2 of 3");
    expect(container.textContent).toContain("P2 Doer");
    expect(container.textContent).toContain("P1 Learner");
    expect(container.textContent).toContain("P3 Mentor");
  });
});

describe("EligibilityRow with a level-up request", () => {
  const request = {
    submittedAt: "2026-11-12T15:00:00.000Z",
    answers: [{ label: "Why are you ready to mentor?", value: "Paired with three Learners" }, { label: "Anything else?", value: "" }],
  };

  it("marks the next level as requested with a link to the response", async () => {
    await mount("P2", true, { request, memberName: "Mira Chen" });
    expect(container.textContent).toContain("P3 · requested");
    expect(button("View response")).toBeDefined();
    expect(container.textContent).not.toContain("P3 Mentor");
  });

  it("opens the response and promotes to the requested level", async () => {
    const seen = await mount("P2", true, { request, memberName: "Mira Chen" });
    await act(async () => button("View response")!.click());
    const text = document.body.textContent ?? "";
    expect(text).toContain("Level-up request");
    expect(text).toContain("Paired with three Learners");
    expect(text).toContain("No answer");
    const promote = [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Promote to P3")!;
    await act(async () => promote.click());
    expect(seen).toEqual([{ intent: "set-eligibility-level", level: "P3" }]);
  });

  it("shows the member their own response without the Core buttons", async () => {
    await mount("P2", false, { request, memberName: "Mira Chen" });
    await act(async () => button("View response")!.click());
    const labels = [...document.body.querySelectorAll("button")].map((b) => b.textContent?.trim());
    expect(document.body.textContent).toContain("Paired with three Learners");
    expect(labels).not.toContain("Promote to P3");
    expect(labels).not.toContain("Demote to P1");
  });

  it("shows no requested state without a request", async () => {
    await mount("P2", true);
    expect(container.textContent).not.toContain("requested");
  });
});
