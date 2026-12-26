import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";

vi.mock("~/lib/os-shell", () => ({ useOsShellRoot: () => {} }));

import PrivacyPolicy from "../privacy";
import TermsOfService from "../terms";

const PROPER = ["DALI", "OS", "Google", "Calendar", "Gmail"];

it.each([
  ["Terms of service", TermsOfService],
  ["Privacy policy", PrivacyPolicy],
] as const)("writes every heading on %s in sentence case", (title, Page) => {
  const html = renderToStaticMarkup(<MemoryRouter><Page /></MemoryRouter>);
  const headings = [...html.matchAll(/<h([1-3])[^>]*>(.*?)<\/h\1>/g)].map((m) => m[2].split(/<[^>]+>/).join("").replace(/^\d+\.\s*/, ""));
  expect(headings[0]).toBe(title);
  expect(headings.length).toBeGreaterThan(3);
  for (const heading of headings) {
    const capitals = heading.split(/\s+/).slice(1).map((w) => w.replace(/[^A-Za-z]/g, "")).filter((w) => /^[A-Z]/.test(w) && !PROPER.includes(w));
    expect(capitals, heading).toEqual([]);
  }
});
