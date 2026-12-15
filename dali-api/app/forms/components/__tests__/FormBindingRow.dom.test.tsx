// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { FormBindingRow } from "../FormBindingRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FORMS = [
  { id: "f1", name: "Intake", published: true },
  { id: "f2", name: "Survey", published: false },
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
  it("labels unpublished forms one way and sends the hidden fields with the pick", async () => {
    render();
    await pick("Survey (unpublished)");
    await act(async () => button("Use form").click());
    expect(posted).toEqual([{ intent: "bind", scope: "a", formId: "f2" }]);
  });

  it("asks before moving a form used elsewhere, then resends with the acknowledgement", async () => {
    respond = (data) => (data.allowMove ? { ok: true } : { error: "This form is already used by 27W Project Bids.", needsMove: true });
    render();
    await pick("Intake");
    await act(async () => button("Use form").click());
    await settle();
    expect(document.body.textContent).toContain("This form is already used by 27W Project Bids.");
    await act(async () => button("Move it here").click());
    await settle();
    expect(posted.map((p) => p.allowMove ?? null)).toEqual([null, "1"]);
    expect(posted[1]).toMatchObject({ intent: "bind", formId: "f1", scope: "a" });
  });

  it("asks before changing a bound form when the caller passes a warning, and sends only after yes", async () => {
    render({
      binding: { formId: "f1", published: true, hasVersion: true },
      changeConfirm: { title: "Change the form?", description: "58 members already responded." },
    });
    await pick("Survey (unpublished)");
    await act(async () => button("Change").click());
    await settle();
    expect(document.body.textContent).toContain("58 members already responded.");
    expect(posted).toEqual([]);
    await act(async () => button("Use this form").click());
    await settle();
    expect(posted).toEqual([{ intent: "bind", scope: "a", formId: "f2" }]);
  });

  it("has no Remove button when the caller gives no clear intent", () => {
    render({ binding: { formId: "f1", published: true, hasVersion: true }, clearIntent: undefined });
    expect(button("Change")).toBeTruthy();
    expect(button("Remove")).toBeUndefined();
  });

  it("shows a plain error for any other refusal", async () => {
    respond = () => ({ error: "That form no longer exists." });
    render();
    await pick("Intake");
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
