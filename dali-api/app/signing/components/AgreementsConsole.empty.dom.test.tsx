// @vitest-environment jsdom
import { act, createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { createRoutesStub } from "react-router";
import { renderDom } from "~/test-utils/render";

vi.mock("~/signing/routes/core.agreements", () => ({}));
vi.mock("~/signing/components/IssueTermAgreementsButton", () => ({ IssueTermAgreementsButton: () => null }));
vi.mock("~/components/TermPicker", () => ({ TermPicker: () => null }));

import { AgreementsConsole } from "./AgreementsConsole";

async function mount(data: Record<string, unknown>) {
  const Stub = createRoutesStub([{ path: "/", Component: AgreementsConsole as never, loader: () => data }]);
  const r = renderDom(createElement(Stub, { initialEntries: ["/"] }));
  await act(async () => {
    await new Promise((res) => setTimeout(res, 0));
  });
  return r.container;
}

const base = { agreements: [], activity: [], termId: "t1", termCode: "26W", terms: [], selected: "t1", needsCore: null };

describe("AgreementsConsole empty states", () => {
  it("pictures nothing in force, no signatures and no agreements with the seal art", async () => {
    const el = await mount(base);
    expect(el.querySelectorAll('[data-empty-state-art="page-seal"]')).toHaveLength(3);
    expect(el.textContent).toContain("Nothing in force for 26W yet");
    expect(el.textContent).toContain("Agreements published in the Drive and put in force for this term show up here.");
    expect(el.textContent).toContain("No signatures yet");
    expect(el.textContent).toContain("No agreements yet");
  });
});

describe("AgreementsConsole rows", () => {
  it("lists each agreement as a full row, not squeezed into a button", async () => {
    const agreement = {
      id: "a1", name: "Lab agreement", audience: "Members", cadence: "PerTerm", gateScope: "App",
      draftPending: false, needsActivation: false, bindings: [],
    };
    const el = await mount({ ...base, agreements: [agreement] });
    const row = el.querySelector<HTMLAnchorElement>('a[href="/documents/agreement/a1"]')!;
    expect(row.textContent).toContain("Lab agreement");
    expect(row.className.split(" ")).toEqual(expect.arrayContaining(["os-row", "group"]));
    expect(row.className).not.toMatch(/(^| )h-/);
  });
});
