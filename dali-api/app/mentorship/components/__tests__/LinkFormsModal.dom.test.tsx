// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { bindableForm } from "~/forms/lib/__tests__/bindable-form-fixture";
import { LinkFormsModal } from "../TermFormStatus";
import { emptyDomainTermForms } from "../../lib/term-forms";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DOMAINS = [
  { id: "dev", label: "Development (DEV)" },
  { id: "des", label: "Design (DES)" },
];
const FORMS = [
  bindableForm({ id: "f-dev", name: "Dev mentee" }),
  bindableForm({ id: "f-des", name: "Design mentee", published: false }),
];

let container: HTMLDivElement;
let root: Root;
let posted: Record<string, string>[];
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  posted = [];
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(initialDomainId = "") {
  const dev = emptyDomainTermForms();
  dev.mentee.form = { id: FORMS[0].id, name: FORMS[0].name };
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () =>
        createElement(
          DialogProvider,
          null,
          createElement(LinkFormsModal, {
            open: true,
            onClose: () => {},
            termId: "t1",
            domains: DOMAINS,
            initialDomainId,
            termForms: { dev },
            forms: FORMS,
          }),
        ),
      action: async ({ request }) => {
        posted.push(Object.fromEntries(await request.formData()) as Record<string, string>);
        return null;
      },
    },
  ]);
  act(() => root.render(createElement(Stub)));
}

const tab = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((t) => t.textContent === name)!;
const trigger = (label: string) =>
  document.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;

describe("LinkFormsModal", () => {
  it("lists every domain as a tab and starts on the first", () => {
    render();
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    expect(tabs.map((t) => t.textContent)).toEqual(["Development (DEV)", "Design (DES)"]);
    expect(tab("Development (DEV)").getAttribute("aria-selected")).toBe("true");
    expect(trigger("Mentee form").textContent).toContain("Dev mentee");
  });

  it("starts on the filtered domain", () => {
    render("des");
    expect(tab("Design (DES)").getAttribute("aria-selected")).toBe("true");
  });

  it("shows the selected domain's own forms", () => {
    render();
    act(() => tab("Design (DES)").click());
    expect(tab("Design (DES)").getAttribute("aria-selected")).toBe("true");
    expect(trigger("Mentee form").textContent).toContain("Choose a form");
  });

  it("links a form to the selected domain", async () => {
    render();
    act(() => tab("Design (DES)").click());
    act(() => trigger("Mentee form").click());
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (o) => o.textContent === "Design menteeUsed by Fall 2026 Hiring · Unpublished",
    )!;
    await act(async () => option.click());
    const use = [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Use form")!;
    await act(async () => use.click());
    expect(posted).toEqual([
      { intent: "link-form", termId: "t1", domainId: "des", role: "mentee", formId: "f-des" },
    ]);
  });
});
