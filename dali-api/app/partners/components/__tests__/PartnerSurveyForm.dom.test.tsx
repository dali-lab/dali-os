// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("~/components/doc", () => ({
  DocEditor: ({ initialContent }: { initialContent: unknown }) =>
    createElement("div", null, `doc:${JSON.stringify(initialContent)}`),
}));

import { PartnerSurveyForm, type PartnerSurveyFormData } from "~/partners/components/PartnerSurveyForm";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const message = [{ type: "paragraph", content: [{ type: "text", text: "Thanks, partner", styles: {} }] }];
const survey: PartnerSurveyFormData = {
  name: "Project survey",
  questions: [{ key: "org", type: "text", required: true, data: { label: "Organization" } }],
  description: null,
  confirmationMessage: message,
  prefill: { org: "Analytical Co" },
  versionUpdatedAt: "2026-01-01T00:00:00.000Z",
};

let container: HTMLDivElement;
let root: Root;

function render(props: Partial<Parameters<typeof PartnerSurveyForm>[0]> = {}) {
  const onSubmit = vi.fn();
  act(() => {
    root.render(
      createElement(PartnerSurveyForm, { surveyForm: survey, submitting: false, done: false, onSubmit, ...props }),
    );
  });
  return onSubmit;
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("PartnerSurveyForm", () => {
  it("starts from the prefilled answers and submits them inline with the version fingerprint", async () => {
    const onSubmit = render();
    expect((container.querySelector("input") as HTMLInputElement).value).toBe("Analytical Co");
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(onSubmit).toHaveBeenCalledWith({
      formAnswers: JSON.stringify({ org: "Analytical Co" }),
      formVersionUpdatedAt: survey.versionUpdatedAt,
      inline: "1",
    });
  });

  it("shows the form's confirmation message once done", () => {
    render({ done: true });
    expect(container.textContent).toContain("Submitted");
    expect(container.textContent).toContain(JSON.stringify(message));
    expect(container.querySelector("form")).toBeNull();
  });

  it("falls back to the default line when the form has no confirmation message", () => {
    render({ done: true, surveyForm: { ...survey, confirmationMessage: null } });
    expect(container.textContent).toContain('Your response to "Project survey" has been recorded.');
  });

  it("shows a server error in the destructive style", () => {
    render({ serverError: "This survey was already submitted." });
    const alert = container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe("This survey was already submitted.");
    expect(alert.getAttribute("data-notice")).toBe("danger");
  });
});
