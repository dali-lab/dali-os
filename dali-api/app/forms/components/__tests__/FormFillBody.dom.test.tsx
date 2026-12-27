// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("~/components/doc", () => ({ DocEditor: () => null }));

import { FormFillBody, type FillDraft } from "~/forms/components/FormFillBody";
import { progressKey } from "~/forms/lib/form-progress";
import type { Question } from "~/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const V = "2026-10-01T00:00:00.000Z";
const q = (key: string, label: string, extra: Partial<Question> = {}, data: Record<string, unknown> = {}): Question =>
  ({ key, type: "text", required: false, data: { label, ...data }, ...extra }) as Question;
const pageBreak = (title: string) =>
  ({ key: `pb-${title}`, type: "pageBreak", required: false, data: { label: title } }) as unknown as Question;

let container: HTMLDivElement;
let root: Root;
const text = () => container.textContent ?? "";
const inputs = () => [...container.querySelectorAll("input")] as HTMLInputElement[];
const alertText = () => container.querySelector('[role="alert"]')?.textContent ?? null;

function render(props: Partial<Parameters<typeof FormFillBody>[0]> = {}) {
  const onSubmit = props.onSubmit ?? vi.fn();
  act(() => {
    root.render(
      createElement(FormFillBody, { questions: [q("name", "Your name")], onSubmit, ...props }),
    );
  });
  return onSubmit as ReturnType<typeof vi.fn>;
}

function type(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const click = (label: string) =>
  act(() => {
    [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!.click();
  });
const submit = () =>
  act(async () => {
    container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });

beforeEach(() => {
  localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("FormFillBody", () => {
  it("starts from the initial answers and hands the answers to onSubmit", async () => {
    const onSubmit = render({ initialAnswers: { name: "Ada" } });
    expect(inputs()[0].value).toBe("Ada");
    await submit();
    expect(onSubmit).toHaveBeenCalledWith({ name: "Ada" });
  });

  it("steps through pages with the page heading and the shared nav", () => {
    render({ questions: [q("a", "First"), pageBreak("Second page"), q("b", "Second")] });
    expect(text()).toContain("First");
    expect(text()).toContain("Step 1 of 2");
    expect(text()).not.toContain("Submit");
    click("Next");
    expect(text()).toContain("Second page");
    expect(text()).toContain("Second");
    expect(text()).toContain("Submit");
    click("Back");
    expect(text()).toContain("First");
  });

  it("blocks Next on a missing required answer on the page", () => {
    render({ questions: [q("a", "First", { required: true }), pageBreak("Next"), q("b", "Second")] });
    click("Next");
    expect(alertText()).toBe('"First" is required.');
    expect(text()).toContain("Step 1 of 2");
  });

  it("shows a conditional question only after the answer that calls for it, and drops it from the submit", async () => {
    const trigger = { key: "t", type: "radio", required: false, data: { label: "Trigger", options: ["yes", "no"] } } as Question;
    const dependent = q("d", "Dependent", {}, { showIf: { questionKey: "t", op: "is", value: "yes" } });
    const onSubmit = render({ questions: [trigger, dependent], initialAnswers: { d: "stale" } });
    expect(text()).not.toContain("Dependent");
    await submit();
    expect(onSubmit).toHaveBeenCalledWith({});
    act(() => {
      (container.querySelector('input[type="radio"][value="yes"]') as HTMLInputElement).click();
    });
    expect(text()).toContain("Dependent");
  });

  it("rejects a missing required answer without calling onSubmit, in the destructive style", async () => {
    const onSubmit = render({ questions: [q("name", "Your name", { required: true })] });
    await submit();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(alertText()).toBe('"Your name" is required.');
    expect(container.querySelector('[role="alert"]')!.getAttribute("data-notice")).toBe("danger");
    expect(container.innerHTML).not.toContain("os-red");
  });

  it("rejects a badly formatted email", async () => {
    const email = { key: "e", type: "email", required: false, data: { label: "Email" } } as unknown as Question;
    const onSubmit = render({ questions: [email], initialAnswers: { e: "not-an-email" } });
    await submit();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(alertText()).toBeTruthy();
  });

  it("shows the error text a submit handler returns and lets the filler retry", async () => {
    const onSubmit = vi.fn().mockResolvedValueOnce("Network error. Try again.").mockResolvedValueOnce(undefined);
    render({ onSubmit });
    await submit();
    expect(alertText()).toBe("Network error. Try again.");
    await submit();
    expect(alertText()).toBeNull();
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it("shows a server error and disables the button while submitting", () => {
    render({ serverError: "This form changed.", submitting: true, submitLabel: "Send" });
    expect(alertText()).toBe("This form changed.");
    const button = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.textContent).toBe("Send");
  });

  it("uses the given submit label when idle", () => {
    render({ submitLabel: "Submit application" });
    expect(container.querySelector('button[type="submit"]')!.textContent).toBe("Submit application");
  });

  describe("drafts", () => {
    const local: FillDraft = { kind: "local", token: "tok", versionId: "v1", versionUpdatedAt: V, userId: "u1" };
    const KEY = progressKey("tok", "v1", "u1");

    it("restores a local draft with the plain banner and starts over to the initial answers", () => {
      localStorage.setItem(KEY, JSON.stringify({ answers: { name: "Ada" }, pageIndex: 0, versionUpdatedAt: V, savedAt: Date.now() }));
      render({ draft: local, initialAnswers: { name: "Prefilled" } });
      expect(inputs()[0].value).toBe("Ada");
      expect(text()).toContain("Your answers from last time are filled in");
      expect(text()).not.toContain("We saved");
      click("Start over");
      expect(inputs()[0].value).toBe("Prefilled");
      expect(localStorage.getItem(KEY)).toBeNull();
    });

    it("clears the local draft after a successful submit", async () => {
      localStorage.setItem(KEY, JSON.stringify({ answers: { name: "Ada" }, pageIndex: 0, versionUpdatedAt: V, savedAt: Date.now() }));
      render({ draft: local });
      await submit();
      expect(localStorage.getItem(KEY)).toBeNull();
    });

    it("keeps nothing in the browser without a draft strategy", () => {
      vi.useFakeTimers();
      render();
      type(inputs()[0], "Ada");
      act(() => void vi.advanceTimersByTime(1000));
      vi.useRealTimers();
      expect(localStorage.getItem(KEY)).toBeNull();
    });

    it("reports changes to an external autosave, but not on first render", () => {
      const onChange = vi.fn();
      render({ draft: { kind: "external", onChange } });
      expect(onChange).not.toHaveBeenCalled();
      type(inputs()[0], "Ada");
      expect(onChange).toHaveBeenLastCalledWith({ name: "Ada" }, 0);
    });
  });
});
