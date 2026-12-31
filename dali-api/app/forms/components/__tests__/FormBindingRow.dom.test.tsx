// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { bindableForm } from "~/forms/lib/__tests__/bindable-form-fixture";
import { FormBindingRow } from "../FormBindingRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FORMS = [
  bindableForm({ id: "f1", name: "Intake" }),
  bindableForm({ id: "f2", name: "Survey", published: false }),
];

let container: HTMLDivElement;
let root: Root;
let posted: Record<string, string>[];
let respond: (data: Record<string, string>) => unknown;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  posted = [];
  respond = () => ({ ok: true });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(props: Partial<Parameters<typeof FormBindingRow>[0]> = {}) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () =>
        createElement(
          DialogProvider,
          null,
          createElement(FormBindingRow, {
            title: "Profile form",
            description: "Filled by new members.",
            binding: null,
            forms: FORMS,
            bindIntent: "bind",
            clearIntent: "clear",
            fields: { scope: "a" },
            removeDescription: "Responses are kept.",
            ...props,
          }),
        ),
      action: async ({ request }) => {
        const data = Object.fromEntries(await request.formData()) as Record<string, string>;
        posted.push(data);
        return respond(data);
      },
    },
  ]);
  act(() => root.render(createElement(Stub)));
}

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });

const button = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === text)!;

async function pick(label: string) {
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Profile form"]')!.click());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent === label)!;
  await act(async () => option.click());
}

describe("FormBindingRow", () => {
  it("shows where a form is used under its name and sends the hidden fields with the pick", async () => {
    render();
    await pick("SurveyUsed by Fall 2026 Hiring · Unpublished");
    await act(async () => button("Use form").click());
    expect(posted).toEqual([{ intent: "bind", scope: "a", formId: "f2" }]);
  });

  it("has no search box for a short list", () => {
    render();
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="Profile form"]')!.click());
    expect(document.querySelector('[placeholder="Search forms"]')).toBeNull();
  });

  it("searches a long list by name and sends the match", async () => {
    render({
      forms: [
        ...Array.from({ length: 9 }, (_, i) => bindableForm({ id: `n${i}`, name: `Challenge ${i}` })),
        bindableForm({ id: "m", name: "Mentor check-in", usedBy: ["26F Design mentor form"] }),
      ],
    });
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="Profile form"]')!.click());
    const search = document.querySelector<HTMLInputElement>('[placeholder="Search forms"]')!;
    const type = (text: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, text);
        search.dispatchEvent(new Event("input", { bubbles: true }));
      });
    const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    type("zzz");
    expect(options()).toHaveLength(0);
    expect(document.body.textContent).toContain("No forms match");
    type("mentor");
    expect(options().map((o) => o.textContent)).toEqual(["Mentor check-inUsed by 26F Design mentor form"]);
    await act(async () => options()[0].click());
    await act(async () => button("Use form").click());
    expect(posted).toEqual([{ intent: "bind", scope: "a", formId: "m" }]);
  });

  it("says when the bound form is unpublished", () => {
    render({ binding: { formId: "f2", published: false, hasVersion: true } });
    expect(document.body.textContent).toContain("This form is unpublished.");
  });

  it("asks before moving a form used elsewhere, then resends with the acknowledgement", async () => {
    respond = (data) => (data.allowMove ? { ok: true } : { error: "This form is already used by 27W Project Bids.", needsMove: true });
    render();
    await pick("IntakeUsed by Fall 2026 Hiring");
    await act(async () => button("Use form").click());
    await settle();
    expect(document.body.textContent).toContain("This form is already used by 27W Project Bids.");
    await act(async () => button("Move").click());
    await settle();
    expect(posted.map((p) => p.allowMove ?? null)).toEqual([null, "1"]);
    expect(posted[1]).toMatchObject({ intent: "bind", formId: "f1", scope: "a" });
  });

  it("asks before changing a bound form when the caller passes a warning, and sends only after yes", async () => {
    render({
      binding: { formId: "f1", published: true, hasVersion: true },
      changeConfirm: { title: "Change the form?", description: "58 members already responded." },
    });
    await pick("SurveyUsed by Fall 2026 Hiring · Unpublished");
    await act(async () => button("Change").click());
    await settle();
    expect(document.body.textContent).toContain("58 members already responded.");
    expect(posted).toEqual([]);
    await act(async () => button("Use this form").click());
    await settle();
    expect(posted).toEqual([{ intent: "bind", scope: "a", formId: "f2" }]);
  });

  it("keeps Open form, Change and Remove together, apart from the picker", () => {
    render({ binding: { formId: "f1", published: true, hasVersion: true } });
    const actions = button("Change").parentElement!;
    expect(actions.contains(button("Remove"))).toBe(true);
    expect(actions.querySelector('a[href="/forms/edit/f1"]')).not.toBeNull();
    expect(actions.querySelector('[aria-label="Profile form"]')).toBeNull();
  });

  it("has no Remove button when the caller gives no clear intent", () => {
    render({ binding: { formId: "f1", published: true, hasVersion: true }, clearIntent: undefined });
    expect(button("Change")).toBeTruthy();
    expect(button("Remove")).toBeUndefined();
  });

  it("shows a plain error for any other refusal", async () => {
    respond = () => ({ error: "That form no longer exists." });
    render();
    await pick("IntakeUsed by Fall 2026 Hiring");
    await act(async () => button("Use form").click());
    await settle();
    expect(document.body.textContent).toContain("That form no longer exists.");
    expect(button("Move it here")).toBeUndefined();
  });

  it("offers the create action only while nothing is bound", () => {
    render({ create: { intent: "make", label: "Create form" } });
    expect(button("Create form")).toBeDefined();
    act(() => root.unmount());
    root = createRoot(container);
    render({ binding: { formId: "f1", published: true, hasVersion: true }, create: { intent: "make", label: "Create form" } });
    expect(button("Create form")).toBeUndefined();
    expect(document.querySelector('a[href="/forms/edit/f1"]')?.textContent).toBe("Open form");
  });

  it("replaces the picker with the reason when locked", () => {
    render({ binding: { formId: "f1", published: true, hasVersion: true }, locked: "Locked while open." });
    expect(document.body.textContent).toContain("Locked while open.");
    expect(button("Change")).toBeUndefined();
    expect(button("Remove")).toBeUndefined();
  });
});
