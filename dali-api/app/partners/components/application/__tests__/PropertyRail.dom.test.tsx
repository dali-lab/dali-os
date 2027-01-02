// @vitest-environment jsdom
import { act } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { renderDom } from "~/test-utils/render";

const post = vi.hoisted(() => vi.fn(async (): Promise<{ ok: boolean }> => ({ ok: true })));
vi.mock("../../../lib/partner-detail-fetch", () => ({ postPartnerApplicationIntent: post }));
vi.mock("../ContractPanel", () => ({ ContractPanel: () => null }));
vi.mock("../FinancePanel", () => ({ FinancePanel: () => null }));

import { PropertyRail } from "../PropertyRail";

const application = {
  id: "a1", stage: "New", applicant: { id: "c1", name: "Ada", email: "ada@example.com" }, partner: null, resultingProjectId: null, piUserId: "u1",
  source: "Website", nextStep: "Call back", nextStepDueAt: "2020-03-04T00:00:00.000Z", holdUntil: "2020-05-06T00:00:00.000Z",
  targetTerms: [{ id: "t1", code: "27W" }], summary: "", domains: [],
};
const mount = (canEdit: boolean) =>
  renderDom(
    <MemoryRouter><ToastProvider><DialogProvider>
      <PropertyRail application={application as never} canEdit={canEdit} sections="status" domainOptions={[]} contractDocuments={[]} contract={{} as never}
        termOptions={[{ id: "t1", code: "27W" }]} coreMembers={[{ userId: "u1", name: "Grace", photoUrl: null }, { userId: "u2", name: "Lin", photoUrl: null }]} onChanged={() => {}} />
    </DialogProvider></ToastProvider></MemoryRouter>,
  ).container;

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
afterEach(() => vi.unstubAllGlobals());

it("writes the day it was given, whatever the time zone, for someone who can only read", () => {
  const text = mount(false).textContent!;
  expect(text).toContain("Call back, due Mar 4, 2020");
  expect(text).toContain("May 6, 2020");
  expect(text).toContain("—");
});

it("shows the value itself as the control, and saves a pick", async () => {
  const el = mount(true);
  const pi = el.querySelector<HTMLElement>('button[aria-label^="PI"]')!;
  expect(pi.textContent).toContain("Grace");
  await act(async () => pi.click());
  await act(async () => [...document.querySelectorAll<HTMLElement>("[role=option]")].find((o) => o.textContent!.includes("Lin"))!.click());
  expect(post).toHaveBeenCalledWith("a1", "pi", { piUserId: "u2" });
});

it("keeps Resume now above the date field's tap area", () => {
  const resume = mount(true).querySelector<HTMLElement>('button[aria-label="Resume now"]')!;
  expect([...resume.classList]).toEqual(expect.arrayContaining(["relative", "z-10"]));
});

describe("picking target terms while the first pick is still saving", () => {
  const terms = [{ id: "t1", code: "27W" }, { id: "t2", code: "27S" }, { id: "t3", code: "27X" }];
  const rail = (saved: string[]) => (
    <MemoryRouter><ToastProvider><DialogProvider>
      <PropertyRail application={{ ...application, targetTerms: terms.filter((t) => saved.includes(t.id)) } as never} canEdit sections="status" domainOptions={[]}
        contractDocuments={[]} contract={{} as never} termOptions={terms} onChanged={() => {}} />
    </DialogProvider></ToastProvider></MemoryRouter>
  );
  const pick = (code: string) => act(async () => [...document.querySelectorAll<HTMLElement>("[role=option]")].find((o) => o.textContent!.includes(code))!.click());
  const checked = () => [...document.querySelectorAll('[role=option][aria-selected="true"]')].map((o) => o.textContent);
  const sent = () => post.mock.calls.map((call) => (call as unknown[])[2] as { targetTermId: string[] }).map((f) => f.targetTermId);
  let finish: ((r: { ok: boolean }) => void)[];

  beforeEach(() => {
    post.mockClear();
    finish = [];
    post.mockImplementation(() => new Promise((resolve) => finish.push(resolve)));
  });
  afterEach(() => void post.mockImplementation(async () => ({ ok: true })));

  async function pickTwo() {
    const view = renderDom(rail([]));
    await act(async () => view.container.querySelector<HTMLElement>('button[aria-label^="Target terms"]')!.click());
    await pick("27W");
    await pick("27S");
    return view;
  }

  it("saves both, one save after the other", async () => {
    await pickTwo();
    expect(checked()).toHaveLength(2);
    expect(sent()).toEqual([["t1"]]);
    await act(async () => finish[0]!({ ok: true }));
    expect(sent()).toEqual([["t1"], ["t1", "t2"]]);
  });

  it("keeps both checked when the first save's reload arrives late, then follows the server again", async () => {
    const view = await pickTwo();
    await act(async () => finish[0]!({ ok: true }));
    await act(async () => finish[1]!({ ok: true }));
    view.rerender(rail(["t1"]));
    expect(checked()).toHaveLength(2);
    view.rerender(rail(["t1", "t2"]));
    view.rerender(rail(["t3"]));
    expect(checked()).toEqual([expect.stringContaining("27X")]);
  });

  it("goes back to the saved terms when the save is refused", async () => {
    await pickTwo();
    await act(async () => finish[0]!({ ok: true }));
    await act(async () => finish[1]!({ ok: false }));
    expect(checked()).toEqual([]);
    expect(document.body.textContent).toContain("Couldn't save target terms.");
  });
});
