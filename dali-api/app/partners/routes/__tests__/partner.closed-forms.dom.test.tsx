// @vitest-environment jsdom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useLoaderData: () => state.data,
  useActionData: () => undefined,
  useNavigation: () => ({ state: "idle" }),
  useSubmit: () => vi.fn(),
  useFetcher: () => ({ state: "idle", data: undefined, submit: vi.fn() }),
}));

import PartnerApply from "../partner.apply";
import PartnerSurvey from "../partner.survey.$projectPartnerId";

const page = (Page: unknown, data: Record<string, unknown>) => {
  state.data = data;
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Page as never)));
  return new DOMParser().parseFromString(html, "text/html");
};

describe("partner forms with nothing to fill in", () => {
  it.each([
    ["the application", PartnerApply, { applicationForm: null }, "Applications aren't open"],
    ["the survey", PartnerSurvey, { projectName: "Tuck", alreadySubmitted: false, surveyForm: null }, "No survey to fill out"],
  ])("%s says so and leads home", (_, Page, data, title) => {
    const doc = page(Page, data);
    expect(doc.body.textContent).toContain(title);
    expect(doc.querySelector("[data-empty-state-art]")).not.toBeNull();
    expect(doc.querySelector('a[href="/partner"]')?.textContent).toBe("Go to Home");
  });
});
