// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { WarningCaseSection } from "../WarningCaseSection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const warning = {
  id: "w1",
  reason: "missed",
  notes: "Missed two mentor check-ins in a row; no heads-up.",
  occurredOn: "2026-11-03",
  termCode: "26S",
  status: "open",
  submittedBy: "Admin User",
  investigatorId: "",
  linkUrl: "",
  willAcceptReapp: "",
  stage: "pending",
  meeting1On: "",
  meeting1Notes: "",
  meeting2On: "",
  meeting2Notes: "",
} as never;

async function mount(w = warning, action?: (args: { request: Request }) => Promise<unknown>) {
  const Stub = createRoutesStub([
    { path: "/mentorship/warnings", action: action ?? (async () => ({ ok: true, message: "ok" })) },
    {
      path: "/",
      Component: () => createElement(ToastProvider, null, createElement(WarningCaseSection, { warnings: [w], people: [{ id: "u1", name: "Ada", photoUrl: null }] })),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
}

const buttons = () => [...document.body.querySelectorAll("button")];

describe("WarningCaseSection", () => {
  it("lays the warning out as on the admin Activity board", async () => {
    await mount();
    const text = container.textContent ?? "";
    expect(text).toContain("Warning");
    expect(text).toContain("Missed two mentor check-ins");
    expect(text).toContain("Nov 3, 2026 · 26S");
    expect(text).toContain("Submitted by Admin User");
    expect(text).toContain("Investigator");
    expect(text).toContain("Meeting 1");
    expect(text).toContain("Not scheduled");
  });

  it("offers the three color-coded outcomes behind the status pill, with no extra fields", async () => {
    await mount();
    const pill = buttons().find((b) => b.textContent?.includes("Pending"))!;
    await act(async () => pill.click());
    const options = [...document.body.querySelectorAll('[role="menuitemradio"]')];
    expect(options.map((o) => o.textContent)).toEqual(["Pending", "OK to reapply", "Dropped from lab"]);
    expect(options[0].getAttribute("aria-checked")).toBe("true");
    expect(document.body.textContent).not.toContain("Can reapply");
    expect(document.body.textContent).not.toContain("Mark resolved");
  });

  it("posts the picked outcome and shows it on the pill", async () => {
    const seen: string[] = [];
    await mount(warning, async ({ request }) => {
      const fd = await request.formData();
      seen.push(`${fd.get("intent")}:${fd.get("outcome")}`);
      return { ok: true, message: "ok" };
    });
    await act(async () => buttons().find((b) => b.textContent?.includes("Pending"))!.click());
    const ok = [...document.body.querySelectorAll('[role="menuitemradio"]')].find((o) => o.textContent === "OK to reapply") as HTMLButtonElement;
    await act(async () => ok.click());
    expect(seen).toEqual(["outcome:ok_to_reapp"]);
    expect(buttons().some((b) => b.textContent?.includes("OK to reapply"))).toBe(true);
  });

  it("shows a resolved warning's outcome on its pill", async () => {
    await mount({ ...(warning as object), status: "resolved", stage: "dropped" } as never);
    expect(buttons().some((b) => b.textContent?.includes("Dropped from lab"))).toBe(true);
  });
});
